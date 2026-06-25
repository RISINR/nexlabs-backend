const crypto = require('crypto');
const { buildInterviewQuestionPool } = require('./interviewQuestionPool');
const { countWords, countFillerWords, calculateWpm, pacingScoreFromWpm } = require('../utils/audioHelpers');
const { HR_RUBRIC_TEXT } = require('../data/interviewPrompts');

const {
    AI_TIMEOUT_MS,
    AI_MAX_OUTPUT_TOKENS,
    modelName,
    getModel,
    resetModel,
    withTimeout,
    extractJsonFromResponse,
    generateCachedContent
} = require('./interview/geminiClient');

const {
    SCORE_DIMENSIONS,
    RUBRIC_VERSION,
    SCORE_WEIGHTS,
    QUESTION_MODES,
    asArrayOfStrings,
    normalizeQuestionMode,
    evaluationModeFor,
    expectedSignalsFor,
    buildQuestionProfile,
    modeRubricText
} = require('./interview/interviewProfileRules');

const {
    clampScore,
    normalizeRubricScore,
    hasCompleteScores,
    buildActionableImprovementPlan,
    scoreProfileFromScores,
    effectiveScoreWeights,
    weightedOverall,
    coreMetricForProfile,
    assessmentDimensionScore,
    assessmentWeightedScore,
    computeCoreMetricStatus,
    cap,
    applyQuestionCriticalScoring,
    applyConservativeScoring,
    extractEvidenceQuotes,
    buildScoringEvidence,
    sanitizeUserFacingInterviewCopy,
    hasAny,
    keywordTokens,
    hasQuestionKeywordOverlap,
    answerSignals,
    deterministicProfileFor,
    modeSpecificAssessment,
    stabilizeScoringProfile,
    scoreBand,
    buildRubricExplain,
    detectEdgeCases,
    edgeCaseOverride,
    applyEdgeCaseAdjustments,
    buildProbeScoreImpact,
    buildProbeState,
    dedupeByMeaning
} = require('./interview/interviewScoringEngine');

function normalizeScoringStyle(value) {
    return value === 'standard' ? 'standard' : 'conservative';
}

function conservativeScoringPromptText(scoringStyle) {
    if (normalizeScoringStyle(scoringStyle) !== 'conservative') {
        return `SCORING STYLE
- Use the standard rubric anchors exactly as written.`;
    }
    return `SCORING STYLE: CONSERVATIVE
- Start from the rubric anchors, then require observable evidence before awarding high scores.
- Do not assign 80+ unless the answer includes concrete evidence, sufficient detail, and role-relevant depth.
- Generic positive claims, short answers, missing results, or answers that avoid the core competency must stay in the basic/partial range.
- Communication quality can improve the communication score, but it must not compensate for missing technical correctness, missing STAR result, or missing ownership.
- Prefer a lower score with a clear explanation when the evidence is ambiguous.`;
}

function applyScoringStyle(result, { scoringStyle, edgeCaseFlags, profile, modeAssessment, transcript }) {
    if (normalizeScoringStyle(scoringStyle) !== 'conservative') {
        return result;
    }
    return applyConservativeScoring(result, edgeCaseFlags, profile, modeAssessment, transcript);
}

function buildAnswerPrompt({ question, transcript, durationMs, jobTitle, resumeContext, language, profile, isAudio, scoringStyle = 'conservative' }) {
    const responseLanguage = language === 'en' ? 'English' : 'Thai';
    const transcriptLanguage = language === 'en' ? 'English' : 'Thai';
    const resumeContextBlock = resumeContext
        ? `\nRESUME CONTEXT\nUse this to check whether behavioral answers align with the candidate's actual background. Do not invent resume facts.\n${String(resumeContext).slice(0, 3000)}\n`
        : '';
    const answerLine = isAudio
        ? ''
        : `ANSWER (transcript): ${transcript}\n`;
    const transcriptInstruction = isAudio
        ? `- Transcribe the candidate verbatim in ${transcriptLanguage}; do not translate the transcript.`
        : '- The transcript is already provided; echo it verbatim.';

    return `You are an AI interview coach. Analyse the candidate answer and respond in JSON ONLY (no preamble, no markdown fences).

CONTEXT
Job role: ${jobTitle || 'candidate'}
Question mode: ${profile.questionMode}
Evaluation mode: ${profile.evaluationMode}
${modeRubricText(profile)}
${resumeContextBlock}

LANGUAGE
${transcriptInstruction}
- Write feedback, evidence, strengths, suggestions, and probe fields in ${responseLanguage}.

QUESTION: ${question}
${answerLine}DURATION: ${durationMs ? Math.round(durationMs / 1000) : '?'} seconds

${HR_RUBRIC_TEXT}

${conservativeScoringPromptText(scoringStyle)}

CANONICAL SCORE PROFILE
- quality: 40% (correctness, relevance, depth, STAR impact where applicable)
- communication: 30% (clarity and concision, NOT speed)
- personality: 20% (growth mindset, ownership, culture fit)
- strategicQuestioning: 10% (only if the candidate asks a useful closing question; otherwise 0)

MODE-SPECIFIC SCORING
- Technical: concept correctness, depth, trade-off reasoning, role relevance.
- Behavioral/Experience: STAR completeness, action ownership, measurable impact, relevance.
- Growth Mindset: ownership, learning reflection, constructive action, resilience/no blame.
- Company Understanding: motivation clarity, role understanding, value contribution, expectation alignment.
- Score the question against its mode-specific dimensions first, then map back to the canonical score profile.

OUTPUT JSON keys:
{
  "transcript": "verbatim transcript",
  "scores": { "substance": <0-100>, "structure": <0-100>, "communication": <0-100>, "selfAwareness": <0-100> },
  "scoringProfile": { "quality": <0-100>, "communication": <0-100>, "personality": <0-100>, "strategicQuestioning": <0-100> },
  "evidence": { "substance": "...", "structure": "...", "communication": "...", "selfAwareness": "..." },
  "overallScore": <0-100 weighted score>,
  "feedback": "2-3 sentence coaching note",
  "strengths": ["...", "..."],
  "suggestions": ["...", "..."],
  "edgeCaseFlags": [],
  "probe": {
    "shouldProbe": <boolean>,
    "missing": "'specific_example' | 'concrete_result' | 'structure' | 'depth' | null",
    "question": "ONE follow-up question <=80 chars, OR empty",
    "reason": "Brief explanation",
    "turnBackReason": "Why the interview should return to the main flow when no more probing is needed"
  }
}

IMPORTANT:
- Speed of speech is NOT a scoring factor. WPM is diagnostics only.
- Ask a probe only for short, generic, no-example, no-measurable-result, or opened-but-unexplained answers.
- Do not keep probing after the missing detail has been addressed.`;
}

function makeQuestionId() {
    return crypto.randomBytes(4).toString('hex');
}

function buildAiDebug(prompt, rawResponse) {
    return {
        promptId: 'interview.analyze-answer',
        model: modelName || 'gemini-2.5-flash',
        prompt: prompt || '',
        rawResponse: rawResponse || '',
        capturedAt: new Date()
    };
}



// ─── 1. selectQuestionsForSession (DB query) ───────────────────────────────

/**
 * Build a session's question plan:
 *   - 1 structured intro (easy)
 *   - up to 2 structured medium/hard (general soft skills)
 *   - remaining slots filled with unstructured for the role
 *
 * @param {Object} params
 * @param {string} params.jobTitle
 * @param {number} [params.count=5]
 * @returns {Promise<Array>} array of question objects shaped for InterviewSession.questions
 */
async function selectQuestionsForSession(params = {}) {
    const jobTitle = String(params.jobTitle || '').trim();
    if (!jobTitle) throw new Error('jobTitle is required');

    const level = params.difficulty || params.level || 'intermediate';
    const { items } = await buildInterviewQuestionPool({
        jobTitle,
        count: params.count,
        level,
        tiers: params.tiers,
        language: params.language || 'th',
    });

    return items.map((item) => ({
        id: item.id,
        questionRefId: item.questionRefId,
        question: item.question,
        guidelines: item.guidelines || [],
        category: item.category,
        focusArea: item.focusArea,
        difficultyTier: item.difficultyTier,
        questionMode: item.questionMode,
        evaluationMode: item.evaluationMode,
        expectedSignals: item.expectedSignals || [],
        strategicQuestionEligible: Boolean(item.strategicQuestionEligible),
    }));
}

// ─── 2. analyzeAudioAnswer ─────────────────────────────────────────────────

/**
 * Send the audio file directly to Gemini — it transcribes + evaluates in one call.
 *
 * @param {Object} params
 * @param {Buffer} params.audioBuffer — raw audio bytes
 * @param {string} params.mimeType — e.g. 'audio/webm', 'audio/wav'
 * @param {number} params.durationMs — recording length
 * @param {string} params.question — question text
 * @param {string} [params.jobTitle]
 * @param {boolean} [params.isStructured]
 * @returns {Promise<Object>}
 */
/**
 * v2 (HR-anchored) scoring rubric — embedded in the AI prompt as explicit
 * 1-5 anchor scales. The 1-5 is later mapped to 0-100 (linear) so existing
 * frontend score bars keep working.
 *
 * Sources cited in-prompt so Gemini grounds its evaluation in known HR
 * literature rather than ad-hoc opinion:
 *   - SHRM Job Knowledge competency
 *   - Behavioral Anchored Rating Scales (BARS) — Smith & Kendall, 1963
 *   - Lominger / Korn Ferry "Verbal Communication"
 *   - Korn Ferry "Self Insight" + Growth Mindset (Dweck)
 */


async function analyzeAudioAnswer(params = {}) {
    const {
        audioBuffer,
        mimeType,
        durationMs,
        question,
        jobTitle = '',
        difficulty = 'intermediate',
        isStructured = true,
        resumeContext = '',
        language = 'th',
        questionMode,
        evaluationMode,
        expectedSignals = [],
        strategicQuestionEligible = false,
        probeCount = 0,
        focusArea = '',
        scoringStyle = 'conservative',
    } = params;
    const normalizedScoringStyle = normalizeScoringStyle(scoringStyle);

    if (!audioBuffer || !Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
        return failedAnswer('ไฟล์เสียงว่างเปล่า');
    }
    if (!question) {
        return failedAnswer('ไม่พบคำถามที่จะวิเคราะห์');
    }

    const profile = buildQuestionProfile({
        question,
        questionMode,
        evaluationMode,
        expectedSignals,
        strategicQuestionEligible,
        focusArea,
        isStructured,
        difficulty,
    });
    let systemPrompt = buildAnswerPrompt({
        question,
        durationMs,
        jobTitle,
        resumeContext,
        language,
        profile,
        isAudio: true,
        scoringStyle: normalizedScoringStyle,
    });

    const roleContext = isStructured
        ? 'This is a structured / soft-skill question — substance + structure should weigh heaviest.'
        : `This is an unstructured / hard-skill question for the role "${jobTitle || 'candidate'}" — substance should reflect technical depth plus clear context, responsibility, action, and result where relevant.`;
    const responseLanguage = language === 'en' ? 'English' : 'Thai';
    const transcriptLanguage = language === 'en' ? 'English' : 'Thai';
    const resumeContextBlock = resumeContext
        ? `\nRESUME CONTEXT\nUse this only to check whether the answer aligns with the candidate's actual background. Do not penalize missing resume details unless the answer contradicts them.\n${String(resumeContext).slice(0, 3000)}\n`
        : '';


    try {
        const model = getModel();
        const text = await generateCachedContent(model, {
            contents: [
                {
                    role: 'user',
                    parts: [
                        { text: systemPrompt },
                        {
                            inlineData: {
                                mimeType: mimeType || 'audio/webm',
                                data: audioBuffer.toString('base64')
                            }
                        }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0.3,
                maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                responseMimeType: 'application/json'
            }
        }, AI_TIMEOUT_MS, 'AI audio analysis timeout');
        let parsed = extractJsonFromResponse(text);

        const transcript = String(parsed.transcript || '').trim();
        if (!transcript) {
            return failedAnswer('AI did not return a transcript', new Error(String(parsed.raw || text || '').slice(0, 500)));
        }
        if (!hasCompleteScores(parsed)) {
            parsed = buildHeuristicScoringJson({ transcript, profile, language });
        }
        const wordCount = countWords(transcript);
        const fillerWordsCount = countFillerWords(transcript);
        const computedWpm = calculateWpm(wordCount, durationMs);

        // ── HR-anchored scores ────────────────────────────────────────────
        const scores = {
            substance:     normalizeRubricScore(parsed?.scores?.substance),
            structure:     normalizeRubricScore(parsed?.scores?.structure),
            communication: normalizeRubricScore(parsed?.scores?.communication),
            selfAwareness: normalizeRubricScore(parsed?.scores?.selfAwareness)
        };

        let scoringProfile = scoreProfileFromScores(scores, parsed);
        let overallScore = weightedOverall(scoringProfile, profile);
        const edgeCaseRaw = edgeCaseOverride(transcript, profile);
        if (edgeCaseRaw.overallScore === 0 && (edgeCaseRaw.flags || []).some((f) => ['gibberish', 'empty_answer'].includes(f))) {
            const diagnostics = { wpm: computedWpm, fillerWordsCount, durationMs: durationMs || 0, pacingTip: pacingTipFromWpm(computedWpm) };
            const evidence = { substance: '', structure: '', communication: '', selfAwareness: '' };
            const modeAssessment = modeSpecificAssessment(profile, transcript, edgeCaseRaw.flags);
            const capsApplied = [cap('invalid_or_empty_answer', 'The answer is empty or nonsensical.', 0)];
            const coreMetricStatus = computeCoreMetricStatus(profile, edgeCaseRaw.scoringProfile, modeAssessment, edgeCaseRaw.flags);
            const scoringEvidence = buildScoringEvidence({ profile, scoringProfile: edgeCaseRaw.scoringProfile, modeAssessment, flags: edgeCaseRaw.flags, transcript, capsApplied });
            const styledEdge = applyScoringStyle({
                scores: edgeCaseRaw.scores,
                scoringProfile: edgeCaseRaw.scoringProfile,
                overallScore: 0,
                capsApplied,
                coreMetricStatus,
            }, { scoringStyle: normalizedScoringStyle, edgeCaseFlags: edgeCaseRaw.flags, profile, modeAssessment, transcript });
            const rubricExplain = buildRubricExplain({ profile, scoringProfile: styledEdge.scoringProfile, evidence, edgeCaseFlags: edgeCaseRaw.flags, language, capsApplied: styledEdge.capsApplied || capsApplied, coreMetricStatus: styledEdge.coreMetricStatus || coreMetricStatus });
            return {
                transcript,
                wordCount,
                wpm: computedWpm,
                fillerWordsCount,
                rubricVersion: RUBRIC_VERSION,
                scoringStyle: normalizedScoringStyle,
                scores: styledEdge.scores,
                scoringProfile: styledEdge.scoringProfile,
                scoreWeights: effectiveScoreWeights(profile),
                modeSpecificAssessment: modeAssessment,
                rubricExplain,
                scoringEvidence,
                capsApplied: styledEdge.capsApplied || capsApplied,
                coreMetricStatus: styledEdge.coreMetricStatus || coreMetricStatus,
                edgeCaseFlags: edgeCaseRaw.flags,
                evidence,
                overallScore: styledEdge.overallScore || 0,
                diagnostics,
                feedback: sanitizeUserFacingInterviewCopy(edgeCaseRaw.feedback, language),
                userFacingFeedback: sanitizeUserFacingInterviewCopy(edgeCaseRaw.feedback, language),
                developerRubricDebug: { rubricExplain, modeAssessment, scoringEvidence },
                strengths: [],
                suggestions: [language === 'en' ? 'Answer with a clear, relevant example before moving on.' : 'ตอบด้วยตัวอย่างที่ชัดและเกี่ยวข้องก่อนข้ามไปข้อถัดไป'],
                probe: edgeCaseRaw.probe,
                nextAction: edgeCaseRaw.nextAction,
                aiDebug: buildAiDebug(systemPrompt, text),
                status: 'scored'
            };
        }

        // ── Probe field — sanity-check Gemini's output ───────────────────
        const edgeCaseFlags = Array.from(new Set([
            ...asArrayOfStrings(parsed.edgeCaseFlags, 8),
            ...(edgeCaseRaw.flags || []),
        ]));
        const modeAssessment = modeSpecificAssessment(profile, transcript, edgeCaseFlags);
        scoringProfile = stabilizeScoringProfile(scoringProfile, scores, profile, transcript, edgeCaseFlags, modeAssessment);
        const adjusted = applyEdgeCaseAdjustments({
            transcript,
            scores,
            scoringProfile,
            overallScore,
        }, edgeCaseFlags, profile, modeAssessment);
        const styled = applyScoringStyle(adjusted, { scoringStyle: normalizedScoringStyle, edgeCaseFlags, profile, modeAssessment, transcript });
        overallScore = styled.overallScore;
        const probeState = buildProbeState(parsed?.probe || {}, profile, edgeCaseFlags, probeCount, language);

        // ── Evidence per-dimension (HR rubric anchors) ───────────────────
        const evidence = {
            substance:     String(parsed?.evidence?.substance || '').trim(),
            structure:     String(parsed?.evidence?.structure || '').trim(),
            communication: String(parsed?.evidence?.communication || '').trim(),
            selfAwareness: String(parsed?.evidence?.selfAwareness || '').trim()
        };
        const scoringEvidence = buildScoringEvidence({
            profile,
            scoringProfile: styled.scoringProfile,
            modeAssessment,
            flags: edgeCaseFlags,
            transcript,
            capsApplied: styled.capsApplied || [],
        });
        const rubricExplain = buildRubricExplain({
            profile,
            scoringProfile: styled.scoringProfile,
            evidence,
            edgeCaseFlags,
            language,
            capsApplied: styled.capsApplied || [],
            coreMetricStatus: styled.coreMetricStatus,
        });
        const feedback = sanitizeUserFacingInterviewCopy(
            String(parsed.feedback || '').trim() || 'AI could not summarize feedback.',
            language,
        );

        // ── Diagnostic signals (NOT score factors) ───────────────────────
        const diagnostics = {
            wpm: computedWpm,
            fillerWordsCount,
            durationMs: durationMs || 0,
            // tip text the UI can display directly without recomputing
            pacingTip: pacingTipFromWpm(computedWpm)
        };

        return {
            transcript,
            wordCount,
            // Legacy top-level fields kept for the existing frontend code that
            // still reads them; the canonical source is `diagnostics`.
            wpm: computedWpm,
            fillerWordsCount,
            rubricVersion: RUBRIC_VERSION,
            scoringStyle: normalizedScoringStyle,
            scores: styled.scores,
            scoringProfile: styled.scoringProfile,
            scoreWeights: effectiveScoreWeights(profile),
            modeSpecificAssessment: modeAssessment,
            rubricExplain,
            scoringEvidence,
            capsApplied: styled.capsApplied || [],
            coreMetricStatus: styled.coreMetricStatus,
            edgeCaseFlags,
            evidence,
            overallScore,
            diagnostics,
            feedback: String(parsed.feedback || '').trim() || (language === 'en' ? 'AI could not summarize feedback.' : 'AI ไม่สามารถสรุป feedback ได้'),
            feedback,
            userFacingFeedback: feedback,
            developerRubricDebug: { rubricExplain, modeAssessment, scoringEvidence },
            strengths: sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.strengths, 5), language),
            suggestions: sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.suggestions, 5), language),
            probe: probeState.probe,
            nextAction: probeState.nextAction,
            aiDebug: buildAiDebug(systemPrompt, text),
            status: 'scored'
        };
    } catch (error) {
        // Verbose log so admins can see what actually went wrong with Gemini.
        console.error('[interviewAI] analyzeAudioAnswer failed:', {
            message: error.message,
            statusText: error.statusText,
            errorDetails: error.errorDetails,
            stack: (error.stack || '').split('\n').slice(0, 4).join(' | ')
        });
        return failedAnswer(`AI ขัดข้อง: ${error.message}`, error);
    }
}

/**
 * Returns a coaching tip about pacing — NOT a score adjustment.
 * Empty string if WPM is in the ideal band (110-160).
 */
function pacingTipFromWpm(wpm) {
    if (!wpm || wpm <= 0) return '';
    if (wpm >= 110 && wpm <= 160) return '';
    if (wpm < 90)  return `พูดช้ามาก (${wpm} WPM) — ลองเพิ่มความเร็วเป็น ~110–160 WPM`;
    if (wpm < 110) return `พูดช้ากว่าค่ามาตรฐานเล็กน้อย (${wpm} WPM) — เป้าหมาย ~110–160 WPM`;
    if (wpm > 200) return `พูดเร็วมาก (${wpm} WPM) — ผู้ฟังอาจตามไม่ทัน, ลองชะลอลงเหลือ ~110–160 WPM`;
    return `พูดเร็วกว่าค่ามาตรฐานเล็กน้อย (${wpm} WPM) — เป้าหมาย ~110–160 WPM`;
}

function failedAnswer(reason, errorObj = null) {
    // Build a hint for the user/admin based on what we know about Gemini errors.
    let hint = 'ลองอัดเสียงใหม่ในที่เงียบ และพูดให้ชัดเจน';
    const msg = String(reason || '').toLowerCase();
    if (msg.includes('api key') || msg.includes('api_key') || msg.includes('api key invalid') || msg.includes('expired')) {
        hint = 'GEMINI_API_KEY หมดอายุ/ไม่ถูกต้อง — ตรวจ .env แล้ว restart server (Backend)';
    } else if (msg.includes('quota') || msg.includes('rate') || msg.includes('429')) {
        hint = 'Gemini quota เต็ม — รอสักครู่หรือเปลี่ยน billing tier';
    } else if (msg.includes('permission') || msg.includes('403')) {
        hint = 'API key ไม่มีสิทธิ์ใช้โมเดลนี้ — ตรวจ console.cloud.google.com';
    } else if (msg.includes('timeout')) {
        hint = 'Gemini ตอบช้า — ลองอัดเสียงสั้นลง (≤ 1 นาที)';
    } else if (msg.includes('model') && msg.includes('not found')) {
        hint = 'GEMINI_MODEL ใน .env ไม่ถูกต้อง — ลอง gemini-2.5-flash';
    }

    return {
        transcript: '',
        wordCount: 0,
        wpm: 0,
        fillerWordsCount: 0,
        rubricVersion: RUBRIC_VERSION,
        scores: { substance: 0, structure: 0, communication: 0, selfAwareness: 0 },
        scoringProfile: { quality: 0, communication: 0, personality: 0, strategicQuestioning: 0 },
        scoreWeights: SCORE_WEIGHTS,
        edgeCaseFlags: [],
        evidence: { substance: '', structure: '', communication: '', selfAwareness: '' },
        overallScore: 0,
        diagnostics: { wpm: 0, fillerWordsCount: 0, durationMs: 0, pacingTip: '' },
        feedback: reason,
        errorDetail: errorObj ? (errorObj.message || String(errorObj)) : reason,
        strengths: [],
        suggestions: [hint],
        probe: { shouldProbe: false, question: '', missing: null, reason: '', turnBackReason: '' },
        nextAction: 'turn_back',
        status: 'failed'
    };
}

// ─── 3. generateFinalReport ────────────────────────────────────────────────

function buildHeuristicScoringJson({ transcript = '', profile = {}, language = 'th' } = {}) {
    const flags = detectEdgeCases(transcript, profile);
    const modeAssessment = modeSpecificAssessment(profile, transcript, flags);
    const text = String(transcript || '').toLowerCase();
    const wordCount = countWords(transcript);
    const hasConcreteDetail = /\d|%|users?|ลูกค้า|ผู้ใช้|latency|error|reliable|performance|metric|impact|ผลลัพธ์|ลด|เพิ่ม|เร็ว|ช้า/i.test(transcript);
    const hasOwnership = /ผม|ฉัน|รับผิดชอบ|ลงมือ|ปรับ|แก้|เรียนรู้|own|owned|learn|improve|changed|fixed|led/i.test(transcript);
    const hasTradeoff = /trade-?off|เลือก|เพราะ|ข้อดี|ข้อเสีย|แลก|balance|latency|consistency|maintainability|performance/i.test(transcript);
    const offTopic = flags.includes('off_topic') || flags.includes('gibberish') || wordCount < 4;

    const modeScore = Number(modeAssessment?.weightedScore || 0);
    let quality = offTopic ? 0 : Math.max(30, modeScore || 55);
    if (hasConcreteDetail) quality += 10;
    if (profile.questionMode === 'technical' && hasTradeoff) quality += 10;
    if (wordCount >= 70) quality += 6;
    if (wordCount < 20) quality -= 18;

    let communication = offTopic ? 0 : 55;
    if (wordCount >= 45) communication += 12;
    if (wordCount >= 90) communication += 8;
    if (text.split(/[.!?。]|ครับ|ค่ะ/).filter(Boolean).length >= 2) communication += 6;
    if (wordCount > 180) communication -= 8;

    let selfAwareness = offTopic ? 0 : 45;
    if (hasOwnership) selfAwareness += 18;
    if (/เรียนรู้|ปรับ|ครั้งหน้า|ป้องกัน|learn|improve|next time|prevent/i.test(transcript)) selfAwareness += 15;
    if (/โทษ|เบื่อ|ไม่ใช่หน้าที่|blame|boring|not my job/i.test(transcript)) selfAwareness -= 25;

    const scores = {
        substance: clampScore(Math.round(quality)),
        structure: clampScore(Math.round((quality + communication) / 2)),
        communication: clampScore(Math.round(communication)),
        selfAwareness: clampScore(Math.round(selfAwareness)),
    };

    const feedback = language === 'en'
        ? 'Scoring used deterministic fallback because the AI scoring JSON was invalid. The answer was evaluated from relevance, evidence, communication, and growth signals.'
        : 'ระบบใช้การให้คะแนนสำรองแบบ deterministic เพราะ AI ส่ง JSON คะแนนไม่สมบูรณ์ โดยประเมินจากความตรงคำถาม หลักฐานในคำตอบ การสื่อสาร และสัญญาณการเรียนรู้';

    return {
        scores,
        evidence: {
            substance: hasConcreteDetail ? 'มีรายละเอียดหรือผลลัพธ์ที่จับต้องได้ในคำตอบ' : 'ยังต้องเพิ่มรายละเอียดและผลลัพธ์ที่ชัดเจน',
            structure: wordCount >= 45 ? 'คำตอบมีลำดับและความยาวเพียงพอให้ประเมิน' : 'คำตอบสั้นหรือยังไม่เห็นลำดับครบ',
            communication: communication >= 70 ? 'สื่อสารเข้าใจง่ายและตรงประเด็น' : 'ยังควรกระชับและเรียงประเด็นให้ชัดขึ้น',
            selfAwareness: hasOwnership ? 'มีสัญญาณ ownership หรือการเรียนรู้' : 'ยังควรเติมบทเรียนหรือสิ่งที่จะปรับครั้งหน้า',
        },
        feedback,
        strengths: hasConcreteDetail ? ['มีรายละเอียดที่ช่วยให้ประเมินได้'] : [],
        suggestions: [
            language === 'en'
                ? 'Add one concrete example, the action you took, and a measurable result.'
                : 'เพิ่มตัวอย่างจริง สิ่งที่คุณลงมือทำ และผลลัพธ์ที่เห็นหรือวัดได้',
        ],
        edgeCaseFlags: flags,
        probe: {
            shouldProbe: !offTopic && scores.substance < 70,
            question: language === 'en'
                ? 'Could you add one concrete example and the result you achieved?'
                : 'ช่วยเพิ่มตัวอย่างจริงและผลลัพธ์ที่เกิดขึ้นจากสิ่งที่คุณทำได้ไหม',
            missing: hasConcreteDetail ? 'depth' : 'concrete_result',
            reason: language === 'en' ? 'The answer needs more evidence.' : 'คำตอบยังต้องมีหลักฐานเพิ่มเติม',
        },
    };
}

async function generateFinalReport(params = {}) {
    const session = params.session || {};
    const answers = Array.isArray(params.answers) ? params.answers : [];

    const questionsTotal = (session.questions || []).length || answers.length;
    const questionsAnswered = answers.length;

    if (!answers.length) {
        if (session.language === 'en') {
            return {
                overallScore: 0,
                categoryScores: { substance: 0, structure: 0, communication: 0, selfAwareness: 0 },
                strengths: [],
                weaknesses: ['No scored answers were found in this session'],
                improvementPlan: ['Start a new interview session and answer each question with a clear example'],
                summary: 'No scored answers were found in this session',
                questionsAnswered,
                questionsTotal
            };
        }
        return {
            overallScore: 0,
            categoryScores: { substance: 0, structure: 0, communication: 0, selfAwareness: 0 },
            strengths: [],
            weaknesses: ['ยังไม่มีคำตอบในเซสชันนี้'],
            improvementPlan: ['เริ่มสัมภาษณ์ใหม่และตอบทุกคำถามด้วยเสียง'],
            summary: 'ไม่พบคำตอบในเซสชันนี้',
            questionsAnswered,
            questionsTotal
        };
    }

    // Aggregate scores across answers — HR-anchored v2 dimensions
    const sum = answers.reduce((acc, a) => {
        const s = a.scores || {};
        return {
            substance:     acc.substance     + (s.substance     || 0),
            structure:     acc.structure     + (s.structure     || 0),
            communication: acc.communication + (s.communication || 0),
            selfAwareness: acc.selfAwareness + (s.selfAwareness || 0),
            overall:       acc.overall       + (a.overallScore  || 0)
        };
    }, { substance: 0, structure: 0, communication: 0, selfAwareness: 0, overall: 0 });

    const n = answers.length;
    const avgCategoryScores = {
        substance:     Math.round(sum.substance     / n),
        structure:     Math.round(sum.structure     / n),
        communication: Math.round(sum.communication / n),
        selfAwareness: Math.round(sum.selfAwareness / n)
    };
    const avgOverall = Math.round(sum.overall / n);

    // Compose AI summary using transcripts + per-answer feedback
    const transcript = answers.slice(0, 8).map((a, i) => {
        const sc = a.scores || {};
        return `[Q${i + 1}] ${String(a.questionText || '').slice(0, 200)}
[A${i + 1} score=${a.overallScore} | substance=${sc.substance || 0} structure=${sc.structure || 0} communication=${sc.communication || 0} selfAwareness=${sc.selfAwareness || 0}]
${String(a.transcript || '').slice(0, 350)}`;
    }).join('\n\n');

    let prompt = `คุณคือโค้ชสัมภาษณ์อาวุโส สรุปผลรวมของเซสชันสัมภาษณ์เป็นภาษาไทย ตอบ JSON เท่านั้น

ตำแหน่งเป้าหมาย: ${session.jobTitle || 'N/A'}
จำนวนคำถาม: ${questionsTotal} | ตอบไปแล้ว: ${questionsAnswered}
คะแนนรวมเฉลี่ย: ${avgOverall}/100

ค่าเฉลี่ยรายด้าน (HR rubric):
  • SUBSTANCE     = ${avgCategoryScores.substance}/100  (SHRM Job Knowledge + STAR completeness)
  • STRUCTURE     = ${avgCategoryScores.structure}/100  (BARS for structured interviews)
  • COMMUNICATION = ${avgCategoryScores.communication}/100  (Lominger #59 Verbal Communication)
  • SELF-AWARENESS= ${avgCategoryScores.selfAwareness}/100  (Korn Ferry Self Insight + Growth Mindset)

Transcript ของแต่ละคำตอบ:
${transcript}

วิเคราะห์ว่าจุดแข็ง/จุดอ่อนของผู้สัมภาษณ์อยู่ที่มิติไหนเป็นพิเศษ (อ้างชื่อมิติได้ตรงๆ), แล้วแยก "จุดที่ต้องแก้" กับ "แผนพัฒนา" ให้ขาด:
- weaknesses = ชี้เป้าว่าขาดอะไร / ควรแก้เรื่องใด ห้ามเขียนเป็นกิจกรรมฝึกยาว ๆ
- improvementPlan = ขั้นตอนที่ทำตามได้จริง ห้ามซ้ำประโยคกับ weaknesses
- ถ้าแนะนำ STAR Method ต้องอธิบายสั้น ๆ ว่า STAR คือ Situation, Task, Action, Result และควรปิดด้วยผลลัพธ์ที่วัดได้

ส่งกลับ:
{
  "strengths": ["3-5 จุดเด่นเชิงรูปธรรม — ระบุมิติที่เด่น"],
  "weaknesses": ["3-5 จุดที่ต้องพัฒนา — ระบุมิติที่อ่อน"],
  "improvementPlan": ["3-5 ขั้น actionable ที่ทำตามได้จริง และไม่ซ้ำกับ weaknesses"],
  "summary": "สรุป 2-3 ประโยค"
}`;

    if (session.language === 'en') {
        prompt = `You are a senior interview coach. Summarize this interview session in English. Return JSON only.

Target role: ${session.jobTitle || 'N/A'}
Questions: ${questionsTotal} | Answered: ${questionsAnswered}
Average overall score: ${avgOverall}/100

Average HR rubric scores:
- SUBSTANCE = ${avgCategoryScores.substance}/100 (job knowledge + STAR completeness)
- STRUCTURE = ${avgCategoryScores.structure}/100 (structured answer flow)
- COMMUNICATION = ${avgCategoryScores.communication}/100 (clarity and concision)
- SELF-AWARENESS = ${avgCategoryScores.selfAwareness}/100 (ownership and growth mindset)

Answer transcript excerpts:
${transcript}

Analyze the candidate's concrete strengths, weaknesses, and improvement plan. Name the relevant scoring dimension when useful. Do not mention protected identity traits.
Keep weaknesses and improvementPlan distinct:
- weaknesses = what is missing or needs fixing; do not write long practice tasks here.
- improvementPlan = actionable practice steps; do not repeat the same wording as weaknesses.
- If you recommend answer structure, call it a four-part structure: context, responsibility, action, and result. Do not use the term STAR in user-facing output.

Return:
{
  "strengths": ["3-5 concrete strengths"],
  "weaknesses": ["3-5 concrete areas to improve"],
  "improvementPlan": ["3-5 actionable practice steps distinct from weaknesses"],
  "summary": "2-3 sentence summary"
}`;
    }

    try {
        const model = getModel();
        const text = await generateCachedContent(model, {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 800 }
        }, AI_TIMEOUT_MS, 'final report timeout');
        let parsed = extractJsonFromResponse(text);

        const weaknesses = dedupeByMeaning(sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.weaknesses, 6), session.language), 6);
        const aiPlan = dedupeByMeaning(sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.improvementPlan, 6), session.language), 6);
        const improvementPlan = aiPlan.length
            ? dedupeByMeaning(aiPlan.filter((step) => !weaknesses.some((w) => step.toLowerCase() === w.toLowerCase())), 6)
            : buildActionableImprovementPlan({ weaknesses, categoryScores: avgCategoryScores, language: session.language });

        return {
            overallScore: avgOverall,
            categoryScores: avgCategoryScores,
            strengths: dedupeByMeaning(sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.strengths, 6), session.language), 6),
            weaknesses,
            improvementPlan: improvementPlan.length
                ? improvementPlan
                : buildActionableImprovementPlan({ weaknesses, categoryScores: avgCategoryScores, language: session.language }),
            summary: sanitizeUserFacingInterviewCopy(String(parsed.summary || '').trim(), session.language)
                || `ตอบ ${questionsAnswered}/${questionsTotal} ข้อ คะแนนเฉลี่ย ${avgOverall}/100`,
            questionsAnswered,
            questionsTotal
        };
    } catch (error) {
        console.error('generateFinalReport failed:', error.message);
        if (session.language === 'en') {
            return {
                overallScore: avgOverall,
                categoryScores: avgCategoryScores,
                strengths: [],
                weaknesses: ['AI could not generate a detailed report yet'],
                improvementPlan: ['Review each answer feedback and repeat the session with more specific examples'],
                summary: `Answered ${questionsAnswered}/${questionsTotal} questions with an average score of ${avgOverall}/100`,
                questionsAnswered,
                questionsTotal
            };
        }
        return {
            overallScore: avgOverall,
            categoryScores: avgCategoryScores,
            strengths: [],
            weaknesses: ['AI ยังไม่สามารถสรุป report โดยละเอียดได้'],
            improvementPlan: ['ลอง session ใหม่ หรือดู feedback ของแต่ละคำถามเพื่อพัฒนา'],
            summary: `ตอบ ${questionsAnswered}/${questionsTotal} ข้อ คะแนนเฉลี่ย ${avgOverall}/100`,
            questionsAnswered,
            questionsTotal
        };
    }
}

/**
 * Quickly verify that the configured GEMINI_API_KEY actually works by issuing
 * a tiny prompt. Returns { ok: true } or { ok: false, error: string }.
 * Does NOT throw — used by admin "Test Key" button in the dashboard.
 */
async function pingGemini() {
    try {
        if (!process.env.GEMINI_API_KEY) {
            return { ok: false, error: 'GEMINI_API_KEY is not set' };
        }
        const model = getModel();
        const result = await withTimeout(
            model.generateContent({
                contents: [{ role: 'user', parts: [{ text: 'reply with the single word: pong' }] }],
                generationConfig: { temperature: 0, maxOutputTokens: 256 }
            }),
            10_000,
            'Gemini ping timeout'
        );
        const response = await result.response;
        const text = (response.text() || '').trim();
        if (!text) {
            return { ok: false, error: 'Gemini returned an empty response' };
        }
        return { ok: true, model: modelName, sample: text.slice(0, 40) };
    } catch (e) {
        return { ok: false, error: e.message || String(e) };
    }
}

/**
 * analyzeTextAnswer — admin/dev-only sibling of analyzeAudioAnswer.
 *
 * Used by the /admin/auto-answer endpoint so developers can click through the
 * whole interview flow (probes, scoring, summary aggregation) without recording
 * audio for every question. The scoring path is IDENTICAL to the real one —
 * we just skip Gemini's audio transcription step and use the supplied transcript
 * directly as the answer.
 *
 * This is intentionally a separate function (not a flag on analyzeAudioAnswer)
 * so the audio path stays clean and the auto-answer path can't accidentally
 * leak into production scoring.
 */
async function analyzeTextAnswer(params = {}) {
    const {
        transcript,
        durationMs,
        question,
        jobTitle = '',
        difficulty = 'intermediate',
        isStructured = true,
        resumeContext = '',
        language = 'th',
        questionMode,
        evaluationMode,
        expectedSignals = [],
        strategicQuestionEligible = false,
        probeCount = 0,
        focusArea = '',
        scoringStyle = 'conservative',
    } = params;
    const normalizedScoringStyle = normalizeScoringStyle(scoringStyle);

    if (!transcript || typeof transcript !== 'string' || !transcript.trim()) {
        return failedAnswer('ไม่มี transcript ที่จะวิเคราะห์');
    }
    if (!question) {
        return failedAnswer('ไม่พบคำถามที่จะวิเคราะห์');
    }

    const profile = buildQuestionProfile({
        question,
        questionMode,
        evaluationMode,
        expectedSignals,
        strategicQuestionEligible,
        focusArea,
        isStructured,
        difficulty,
    });
    const earlyEdge = edgeCaseOverride(transcript, profile);
    if (earlyEdge.overallScore === 0 && (earlyEdge.flags || []).some((f) => ['gibberish', 'empty_answer'].includes(f))) {
        const modeAssessment = modeSpecificAssessment(profile, transcript, earlyEdge.flags);
        const capsApplied = [cap('invalid_or_empty_answer', 'The answer is empty or nonsensical.', 0)];
        const coreMetricStatus = computeCoreMetricStatus(profile, earlyEdge.scoringProfile, modeAssessment, earlyEdge.flags);
        const scoringEvidence = buildScoringEvidence({ profile, scoringProfile: earlyEdge.scoringProfile, modeAssessment, flags: earlyEdge.flags, transcript, capsApplied });
        const styledEdge = applyScoringStyle({
            scores: earlyEdge.scores,
            scoringProfile: earlyEdge.scoringProfile,
            overallScore: 0,
            capsApplied,
            coreMetricStatus,
        }, { scoringStyle: normalizedScoringStyle, edgeCaseFlags: earlyEdge.flags, profile, modeAssessment, transcript });
        const rubricExplain = buildRubricExplain({ profile, scoringProfile: styledEdge.scoringProfile, evidence: { substance: '', structure: '', communication: '', selfAwareness: '' }, edgeCaseFlags: earlyEdge.flags, language, capsApplied: styledEdge.capsApplied || capsApplied, coreMetricStatus: styledEdge.coreMetricStatus || coreMetricStatus });
        return {
            transcript: String(transcript).trim(),
            wordCount: countWords(transcript),
            wpm: calculateWpm(countWords(transcript), durationMs),
            fillerWordsCount: countFillerWords(transcript),
            rubricVersion: RUBRIC_VERSION,
            scoringStyle: normalizedScoringStyle,
            scores: styledEdge.scores,
            scoringProfile: styledEdge.scoringProfile,
            scoreWeights: effectiveScoreWeights(profile),
            modeSpecificAssessment: modeAssessment,
            edgeCaseFlags: earlyEdge.flags,
            rubricExplain,
            scoringEvidence,
            capsApplied: styledEdge.capsApplied || capsApplied,
            coreMetricStatus: styledEdge.coreMetricStatus || coreMetricStatus,
            evidence: { substance: '', structure: '', communication: '', selfAwareness: '' },
            overallScore: styledEdge.overallScore || 0,
            diagnostics: { wpm: calculateWpm(countWords(transcript), durationMs), fillerWordsCount: countFillerWords(transcript), durationMs: durationMs || 0, pacingTip: '' },
            feedback: sanitizeUserFacingInterviewCopy(earlyEdge.feedback, language),
            userFacingFeedback: sanitizeUserFacingInterviewCopy(earlyEdge.feedback, language),
            developerRubricDebug: { rubricExplain, modeAssessment, scoringEvidence },
            strengths: [],
            suggestions: [language === 'en' ? 'Answer with a clear, relevant example before moving on.' : 'ตอบด้วยตัวอย่างที่ชัดและเกี่ยวข้องก่อนข้ามไปข้อถัดไป'],
            probe: earlyEdge.probe,
            nextAction: earlyEdge.nextAction,
            status: 'scored',
            source: 'admin-auto-answer',
        };
    }
    let systemPrompt = buildAnswerPrompt({
        question,
        transcript,
        durationMs,
        jobTitle,
        resumeContext,
        language,
        profile,
        isAudio: false,
        scoringStyle: normalizedScoringStyle,
    });

    const roleContext = isStructured
        ? 'This is a structured / soft-skill question — substance + structure should weigh heaviest.'
        : `This is an unstructured / hard-skill question for the role "${jobTitle || 'candidate'}" — substance should reflect technical depth plus clear context, responsibility, action, and result where relevant.`;
    const responseLanguage = language === 'en' ? 'English' : 'Thai';
    const resumeContextBlock = resumeContext
        ? `\nRESUME CONTEXT\nUse this only to check whether the answer aligns with the candidate's actual background. Do not penalize missing resume details unless the answer contradicts them.\n${String(resumeContext).slice(0, 3000)}\n`
        : '';

    // SAME rubric as the audio path so dev-mode scores match what real users see.
    if (false) systemPrompt = `You are an AI interview coach. Analyse the candidate's interview answer (already transcribed) and respond in JSON ONLY (no preamble, no markdown fences).

CONTEXT
${roleContext}
${resumeContextBlock}

LANGUAGE
- The transcript is already provided; echo it verbatim.
- Write feedback, evidence, strengths, suggestions, and probe fields in ${responseLanguage}.

QUESTION: ${question}
ANSWER (transcript): ${transcript}
DURATION: ${durationMs ? Math.round(durationMs / 1000) : '?'} seconds

${HR_RUBRIC_TEXT}

OUTPUT — JSON object with EXACTLY these keys:
{
  "transcript": "echo back the candidate's transcript verbatim",
  "scores": {
    "substance":     <0-100>,
    "structure":     <0-100>,
    "communication": <0-100>,
    "selfAwareness": <0-100>
  },
  "evidence": {
    "substance":     "1-line Thai justification",
    "structure":     "1-line Thai justification — STAR coverage",
    "communication": "1-line Thai justification",
    "selfAwareness": "1-line Thai justification"
  },
  "overallScore": <0-100 average>,
  "feedback":   "2-3 sentence Thai coaching note",
  "strengths":  ["...", "..."],
  "suggestions":["...", "..."],
  "probe": {
    "shouldProbe": <boolean>,
    "missing":     "'specific_example' | 'concrete_result' | 'structure' | 'depth' | null",
    "question":    "ONE Thai follow-up question ≤80 chars, OR empty",
    "reason":      "Brief Thai explanation"
  }
}`;

    try {
        const model = getModel();
        const text = await generateCachedContent(model, {
            contents: [{ role: 'user', parts: [{ text: systemPrompt }] }],
            generationConfig: { temperature: 0.3, maxOutputTokens: AI_MAX_OUTPUT_TOKENS, responseMimeType: 'application/json' },
        }, AI_TIMEOUT_MS, 'AI text analysis timeout');
        const parsed = extractJsonFromResponse(text);

        // Reuse the same post-processing as analyzeAudioAnswer so output shape
        // is byte-for-byte identical to the real path.
        // For admin/dev auto-answer the transcript is already trusted input.
        // Do not let the model rewrite or hallucinate a different answer.
        const transcriptOut = String(transcript).trim();
        if (!hasCompleteScores(parsed)) {
            parsed = buildHeuristicScoringJson({ transcript: transcriptOut, profile, language });
        }
        const wordCount = countWords(transcriptOut);
        const fillerWordsCount = countFillerWords(transcriptOut);
        const computedWpm = calculateWpm(wordCount, durationMs);

        const scores = {
            substance:     normalizeRubricScore(parsed?.scores?.substance),
            structure:     normalizeRubricScore(parsed?.scores?.structure),
            communication: normalizeRubricScore(parsed?.scores?.communication),
            selfAwareness: normalizeRubricScore(parsed?.scores?.selfAwareness),
        };

        let scoringProfile = scoreProfileFromScores(scores, parsed);
        const edgeCaseRaw = edgeCaseOverride(transcriptOut, profile);
        const edgeCaseFlags = Array.from(new Set([
            ...asArrayOfStrings(parsed.edgeCaseFlags, 8),
            ...(edgeCaseRaw.flags || []),
        ]));
        const modeAssessment = modeSpecificAssessment(profile, transcriptOut, edgeCaseFlags);
        scoringProfile = stabilizeScoringProfile(scoringProfile, scores, profile, transcriptOut, edgeCaseFlags, modeAssessment);
        const adjusted = applyEdgeCaseAdjustments({
            transcript: transcriptOut,
            scores,
            scoringProfile,
            overallScore: weightedOverall(scoringProfile, profile),
        }, edgeCaseFlags, profile, modeAssessment);
        const styled = applyScoringStyle(adjusted, { scoringStyle: normalizedScoringStyle, edgeCaseFlags, profile, modeAssessment, transcript: transcriptOut });
        const overallScore = styled.overallScore;
        const probeState = buildProbeState(parsed?.probe || {}, profile, edgeCaseFlags, probeCount, language);

        const evidence = {
            substance:     String(parsed?.evidence?.substance || '').trim(),
            structure:     String(parsed?.evidence?.structure || '').trim(),
            communication: String(parsed?.evidence?.communication || '').trim(),
            selfAwareness: String(parsed?.evidence?.selfAwareness || '').trim(),
        };
        const scoringEvidence = buildScoringEvidence({
            profile,
            scoringProfile: styled.scoringProfile,
            modeAssessment,
            flags: edgeCaseFlags,
            transcript: transcriptOut,
            capsApplied: styled.capsApplied || [],
        });
        const rubricExplain = buildRubricExplain({
            profile,
            scoringProfile: styled.scoringProfile,
            evidence,
            edgeCaseFlags,
            language,
            capsApplied: styled.capsApplied || [],
            coreMetricStatus: styled.coreMetricStatus,
        });
        const feedback = sanitizeUserFacingInterviewCopy(
            String(parsed.feedback || '').trim() || 'AI could not summarize feedback.',
            language,
        );

        const diagnostics = {
            wpm: computedWpm,
            fillerWordsCount,
            durationMs: durationMs || 0,
            pacingTip: pacingTipFromWpm(computedWpm),
        };

        return {
            transcript: transcriptOut,
            wordCount,
            wpm: computedWpm,
            fillerWordsCount,
            rubricVersion: RUBRIC_VERSION,
            scoringStyle: normalizedScoringStyle,
            scores: styled.scores,
            scoringProfile: styled.scoringProfile,
            scoreWeights: effectiveScoreWeights(profile),
            modeSpecificAssessment: modeAssessment,
            rubricExplain,
            scoringEvidence,
            capsApplied: styled.capsApplied || [],
            coreMetricStatus: styled.coreMetricStatus,
            edgeCaseFlags,
            evidence,
            overallScore,
            diagnostics,
            feedback: String(parsed.feedback || '').trim() || (language === 'en' ? 'AI could not summarize feedback.' : 'AI ไม่สามารถสรุป feedback ได้'),
            feedback,
            userFacingFeedback: feedback,
            developerRubricDebug: { rubricExplain, modeAssessment, scoringEvidence },
            strengths: sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.strengths, 5), language),
            suggestions: sanitizeUserFacingInterviewCopy(asArrayOfStrings(parsed.suggestions, 5), language),
            probe: probeState.probe,
            nextAction: probeState.nextAction,
            aiDebug: buildAiDebug(systemPrompt, text),
            status: 'scored',
            // Marker so admin can see this came from auto-answer (not normal audio)
            source: 'admin-auto-answer',
        };
    } catch (error) {
        console.error('[interviewAI] analyzeTextAnswer failed:', {
            message: error.message,
            stack: (error.stack || '').split('\n').slice(0, 4).join(' | '),
        });
        return failedAnswer(`AI ขัดข้อง: ${error.message}`, error);
    }
}

async function generateAutoAnswerTranscript(params = {}) {
    const {
        question,
        jobTitle = '',
        language = 'th',
        quality = 'average',
        questionMode,
        evaluationMode,
        expectedSignals = [],
        resumeContext = '',
        focusArea = '',
    } = params;

    if (!question || typeof question !== 'string' || !question.trim()) {
        throw new Error('question is required');
    }

    const safeQuality = ['strong', 'average', 'weak'].includes(quality) ? quality : 'average';
    const fallbackTranscript = buildFallbackAutoAnswerTranscript({
        question,
        jobTitle,
        language,
        quality: safeQuality,
        questionMode,
        expectedSignals,
    });
    const responseLanguage = language === 'en' ? 'English' : 'Thai';
    const qualityGuide = {
        strong: language === 'en'
            ? 'Create a strong answer: directly answers the question, uses concrete details, uses a four-part structure when relevant (context, responsibility, action, result), includes measurable impact, shows trade-offs/depth for technical questions, and shows ownership/learning.'
            : 'สร้างคำตอบระดับดี: ตอบตรงคำถาม มีรายละเอียดจริง ใช้ STAR เมื่อเหมาะสม มีผลลัพธ์ที่วัดได้ ถ้าเป็น technical ให้มี depth/trade-off และแสดง ownership/learning',
        average: language === 'en'
            ? 'Create an average answer: mostly relevant and understandable, but somewhat generic, with limited metrics or shallow depth.'
            : 'สร้างคำตอบระดับกลาง: เกี่ยวข้องกับคำถามและพอฟังรู้เรื่อง แต่ยังค่อนข้างกว้าง metric น้อย หรือ depth ยังไม่มาก',
        weak: language === 'en'
            ? 'Create a weak answer: vague, short, low evidence, minimal structure, but still plausible and not gibberish.'
            : 'สร้างคำตอบระดับอ่อน: กว้าง สั้น หลักฐานน้อย โครงสร้างไม่ชัด แต่ยังเป็นคำตอบที่เป็นไปได้ ไม่ใช่ข้อความมั่ว',
    };

    const prompt = `You generate synthetic interview answers for internal admin testing.

Return ONLY a JSON object with this shape:
{ "transcript": "..." }

LANGUAGE
- Write the transcript in ${responseLanguage}.
- Do not explain the rubric. Do not include markdown.
- If an experience structure is useful, use context, responsibility, action, and result. Do not mention STAR in the generated transcript.

TARGET QUALITY
${qualityGuide[safeQuality]}

QUESTION CONTEXT
Job title: ${jobTitle || 'candidate'}
Question mode: ${questionMode || 'behavioral_experience'}
Evaluation mode: ${evaluationMode || ''}
Focus area: ${focusArea || ''}
Expected signals: ${(Array.isArray(expectedSignals) ? expectedSignals : []).slice(0, 8).join(', ') || 'none'}

QUESTION
${String(question).slice(0, 900)}

RESUME CONTEXT
Use this only as inspiration. Never invent a named company/project unless it appears here.
${String(resumeContext || '').slice(0, 2500)}

LENGTH
- strong: 90-150 words
- average: 55-100 words
- weak: 25-60 words`;

    try {
        const model = getModel();
        const text = await generateCachedContent(model, {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: safeQuality === 'weak' ? 0.55 : 0.35, maxOutputTokens: 900, responseMimeType: 'application/json' },
        }, AI_TIMEOUT_MS, 'AI auto-answer generation timeout');
        const parsed = extractJsonFromResponse(text);
        const transcript = String(parsed?.transcript || '').trim();
        if (!transcript) {
            throw new Error('AI auto-answer returned empty transcript');
        }
        return transcript.slice(0, 4000);
    } catch (error) {
        console.warn('[interviewAI] generateAutoAnswerTranscript fallback:', error.message);
        return fallbackTranscript;
    }
}

function buildFallbackAutoAnswerTranscript(params = {}) {
    const {
        question = '',
        jobTitle = '',
        language = 'th',
        quality = 'average',
        questionMode = 'behavioral_experience',
        expectedSignals = [],
    } = params;

    const signalText = Array.isArray(expectedSignals) && expectedSignals.length
        ? expectedSignals.slice(0, 3).join(', ')
        : (questionMode === 'technical' ? 'core concept, trade-off, role relevance' : 'example, action, result');
    const q = String(question || '').toLowerCase();
    const asksIntro = /introduce|tell me about yourself|background|education|แนะนำตัว|ภูมิหลัง|การศึกษา/u.test(q);
    const companyMatch = String(question || '').match(/\b(?:at|@)\s+([A-Z][A-Za-z0-9 .&-]{2,40})|\b(LINE MAN Wongnai|Agoda|SCB Tech X|KBTG|Grab|Lazada|Shopee|Bitkub)\b/i);
    const companyName = (companyMatch?.[1] || companyMatch?.[2] || '').trim();

    if (language === 'en') {
        if (quality === 'strong') {
            if (asksIntro) {
                return `My background is in frontend development, with experience building user-facing web applications and improving product workflows. I studied the fundamentals of software development, then strengthened them through hands-on projects where I worked with React, TypeScript, API integration, and UI performance. What attracts me to this ${jobTitle || 'role'}${companyName ? ` at ${companyName}` : ''} is the chance to combine technical execution with real user impact. I can contribute by turning product requirements into reliable interfaces, communicating clearly with designers and backend engineers, and measuring whether the experience actually improves for users.`;
            }
            if (questionMode === 'technical') {
                return `I would answer this by first clarifying the requirement and then choosing an approach that balances correctness, performance, and maintainability. For a ${jobTitle || 'frontend'} role, I would explain the core concept, name the trade-offs, and validate the result with measurable signals such as latency, error rate, user impact, or delivery time. In a real project I would start with the simplest reliable design, add tests and monitoring, and only optimize further when data shows a bottleneck. That keeps the solution practical instead of just theoretical.`;
            }
            if (questionMode === 'company_understanding') {
                return `I am interested in this role because it connects the work I want to do with measurable product and business impact. I would prepare by understanding the company's users, success metrics, and the team's current priorities. In the first few months, I would try to learn the domain quickly, contribute to a visible problem, and ask clear questions about expectations so my work supports both the team and the company goals.`;
            }
            if (questionMode === 'growth_mindset') {
                return `A good example is a project where I underestimated the complexity at first. I took ownership by telling the team early, breaking the work into smaller risks, and asking for feedback from a senior teammate. The result was that we still delivered the important scope on time, and I changed my process afterward by adding checkpoints and clearer assumptions before committing to a timeline.`;
            }
            return `In one project, the situation was that we had to improve a user-facing workflow under time pressure. My task was to identify the main issue and deliver a reliable solution. I reviewed the data, discussed options with the team, implemented the highest-impact change first, and tested it before release. The result was a smoother experience and fewer issues after launch. The main lesson was to define the success metric early and keep communication clear throughout the work.`;
        }
        if (quality === 'weak') {
            if (asksIntro) {
                return `My background is related to frontend development and I have studied some web technologies. I am interested in this role because it seems like a good opportunity to work on real products and learn more, but I do not have a very specific achievement or company reason to explain yet.`;
            }
            return `I have done something related before. I would probably try to understand the question and then search or ask someone if I am not sure. I think I can learn it while working, but I do not have a very specific example or metric to share right now.`;
        }
        if (asksIntro) {
            return `My background is in frontend development and web application projects. I have worked with common frontend tools and I am interested in this ${jobTitle || 'role'} because it matches the skills I want to use and improve. I can explain my experience and motivation, although I may still need to give stronger metrics and clearer examples of impact.`;
        }
        return `I would approach this by looking at the requirements and using my past project experience where possible. I would try to give a relevant example, explain what I did, and connect it to ${signalText}. The answer would be mostly practical, although I may not have enough detail on metrics or deeper trade-offs yet.`;
    }

    if (quality === 'strong') {
        if (asksIntro) {
            return `ผมมีพื้นฐานด้าน Frontend Development และการพัฒนาเว็บแอปที่เน้นประสบการณ์ผู้ใช้ครับ ระหว่างเรียนและทำโปรเจกต์ ผมได้ฝึกใช้ React, TypeScript, การเชื่อมต่อ API และการปรับ performance ของหน้าเว็บ สิ่งที่ทำให้ผมสนใจตำแหน่ง ${jobTitle || 'นี้'}${companyName ? ` ที่ ${companyName}` : ''} คือโอกาสในการนำทักษะเทคนิคไปสร้าง impact กับผู้ใช้จริง ผมคิดว่าผมช่วยทีมได้ด้วยการแปลง requirement เป็น UI ที่ใช้งานได้ดี สื่อสารกับ designer และ backend ได้ชัดเจน และวัดผลว่าสิ่งที่ทำช่วยให้ประสบการณ์ผู้ใช้ดีขึ้นอย่างไร`;
        }
        if (questionMode === 'technical') {
            return `ผมจะเริ่มจากแยก requirement ให้ชัดก่อนครับ แล้วอธิบาย concept หลัก วิธีที่เลือก trade-off และวิธีวัดผล ถ้าเป็นงาน ${jobTitle || 'ตำแหน่งนี้'} ผมจะดูทั้งความถูกต้อง performance maintainability และผลกระทบต่อผู้ใช้ ตัวอย่างเช่นถ้าระบบช้า ผมจะตรวจ bottleneck ก่อน แล้วค่อยเลือกว่าจะใช้ caching, index, pagination หรือปรับ architecture โดยวัดจาก latency, error rate และ feedback หลัง release เพื่อให้คำตอบไม่ใช่แค่ทฤษฎีแต่ใช้ได้จริง`;
        }
        if (questionMode === 'company_understanding') {
            return `ผมสนใจตำแหน่งนี้เพราะงานเชื่อมกับสิ่งที่ผมอยากทำ คือการแก้ปัญหาให้เกิด impact ที่วัดได้ ผมจะเตรียมตัวโดยศึกษาผู้ใช้ เป้าหมายธุรกิจ และ priority ของทีม ถ้าได้เข้ามา ผมอยากเข้าใจ context ให้เร็ว ถาม expectation ให้ชัด และเลือกช่วยปัญหาที่เห็นผลได้ในช่วงแรก เพื่อให้ผลงานสอดคล้องกับทั้งทีมและเป้าหมายบริษัท`;
        }
        if (questionMode === 'growth_mindset') {
            return `ตัวอย่างหนึ่งคือผมเคยประเมินความซับซ้อนของงานต่ำไป ทำให้ช่วงท้ายต้องเร่งมากขึ้น ผมรับผิดชอบด้วยการแจ้งความเสี่ยงให้ทีมทราบเร็วขึ้น แยกงานเป็นส่วนเล็ก ๆ และขอ feedback จากคนที่มีประสบการณ์กว่า ผลคือเรายังส่ง scope สำคัญได้ทัน และหลังจากนั้นผมปรับวิธีทำงานโดยตั้ง checkpoint และระบุ assumption ให้ชัดก่อน commit timeline`;
        }
        return `ในโปรเจกต์หนึ่ง สถานการณ์คือทีมต้องปรับ workflow ที่กระทบผู้ใช้ภายใต้เวลาจำกัด หน้าที่ของผมคือหาปัญหาหลักและส่ง solution ที่เชื่อถือได้ ผมเริ่มจากดูข้อมูล คุยกับทีมเพื่อเลือกทางที่ impact สูงสุด จากนั้น implement และทดสอบก่อนปล่อย ผลคือประสบการณ์ผู้ใช้ลื่นขึ้นและ issue หลัง release ลดลง บทเรียนสำคัญคือควรกำหนด metric ตั้งแต่ต้นและสื่อสารความคืบหน้าให้ชัด`;
    }
    if (quality === 'weak') {
        if (asksIntro) {
            return `ผมมีพื้นฐานเกี่ยวกับ frontend อยู่บ้างครับ เคยเรียนและลองทำเว็บมาบางโปรเจกต์ สนใจตำแหน่งนี้เพราะอยากได้ประสบการณ์จริงและอยากเรียนรู้เพิ่ม แต่ตอนนี้ยังไม่ได้มีตัวอย่างผลงานหรือเหตุผลเกี่ยวกับบริษัทที่ชัดมากครับ`;
        }
        return `ผมเคยทำเรื่องที่ใกล้เคียงอยู่บ้างครับ ถ้าเจอคำถามนี้ก็คงพยายามทำความเข้าใจก่อน แล้วถ้าไม่มั่นใจก็อาจค้นข้อมูลหรือถามคนในทีม ผมคิดว่าน่าจะเรียนรู้ระหว่างทำงานได้ แต่ตอนนี้ยังไม่มีตัวอย่างหรือ metric ที่ชัดมากครับ`;
    }
    if (asksIntro) {
        return `ผมมีพื้นฐานด้าน frontend และเคยทำโปรเจกต์เว็บแอปมาบ้างครับ ผมสนใจตำแหน่ง ${jobTitle || 'นี้'} เพราะตรงกับทักษะที่อยากใช้และพัฒนาต่อ ผมสามารถเล่าประสบการณ์ การศึกษา และแรงจูงใจได้ แต่คำตอบยังควรเพิ่มตัวอย่างผลงานและผลลัพธ์ที่วัดได้ให้ชัดเจนขึ้น`;
    }
    return `ผมจะเริ่มจากดูว่าโจทย์ต้องการอะไร แล้วเชื่อมกับประสบการณ์ที่เคยทำให้ใกล้ที่สุดครับ ผมจะพยายามอธิบายว่าผมทำอะไร ใช้วิธีไหน และเกี่ยวข้องกับ ${signalText} อย่างไร คำตอบอาจยังไม่ได้ลงลึกเรื่องตัวเลขหรือ trade-off มากนัก แต่จะพยายามให้เห็นแนวคิดและขั้นตอนการทำงานที่ชัดเจน`;
}

// ============================================================================
// Legacy Standalone Endpoints (from old geminiAI.js)
// ============================================================================

async function _legacyRunPrompt(prompt) {
    const model = getModel();
    const result = await withTimeout(
        model.generateContent({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, topP: 0.9, maxOutputTokens: 420 }
        }),
        AI_TIMEOUT_MS,
        'AI request timeout'
    );
    const response = await withTimeout(result.response, AI_TIMEOUT_MS, 'AI response timeout');
    return response.text();
}

async function generateInterviewQuestions(jobTitle, industry, level) {
    try {
        const prompt = `สร้างคำถามสัมภาษณ์สำหรับตำแหน่ง:
- ตำแหน่ง: ${jobTitle}
- อุตสาහกรรม: ${industry}
- ระดับ: ${level}

โปรดให้คำถามในรูปแบบ JSON:
{
  "technicalQuestions": [
    {
      "question": "คำถาม",
      "difficulty": "easy/medium/hard",
      "expectedPoints": ["จุดสำคัญที่ควรกล่าวถึง"]
    }
  ],
  "behavioralQuestions": [
    {
      "question": "คำถาม",
      "tips": ["เคล็ดลับในการตอบ"]
    }
  ],
  "commonMistakes": ["ความผิดพลาดทั่วไป"]
}`;

        const text = await _legacyRunPrompt(prompt);
        return extractJsonFromResponse(text);
    } catch (error) {
        console.error('Error generating interview questions:', error);
        throw new Error('ไม่สามารถสร้างคำถามสัมภาษณ์ได้');
    }
}

async function rateInterviewAnswer(question, answer) {
    try {
        const prompt = `โปรดให้คะแนนการตอบคำถามสัมภาษณ์นี้:

คำถาม: ${question}
คำตอบ: ${answer}

ให้การประเมินในรูปแบบ JSON:
{
  "score": 1-10,
  "strengths": ["จุดแข็ง"],
  "improvements": ["ควรปรับปรุง"],
  "suggestedAnswer": "คำตอบที่ดีขึ้น",
  "feedback": "ข้อเสนอแนะทั่วไป"
}`;

        const text = await _legacyRunPrompt(prompt);
        return extractJsonFromResponse(text);
    } catch (error) {
        console.error('Error rating answer:', error);
        throw new Error('ไม่สามารถให้คะแนนคำตอบได้');
    }
}

module.exports = {
    // Legacy generic
    generateInterviewQuestions,
    rateInterviewAnswer,

    // Core Orchestrator API
    selectQuestionsForSession,
    analyzeAudioAnswer,
    analyzeTextAnswer,
    generateAutoAnswerTranscript,
    generateFinalReport,
    pingGemini,
    resetModel,
    _internal: {
        countWords,
        countFillerWords,
        calculateWpm,
        pacingScoreFromWpm,
        clampScore,
        extractJsonFromResponse,
        buildQuestionProfile,
        detectEdgeCases,
        edgeCaseOverride,
        buildProbeState,
        buildFallbackAutoAnswerTranscript,
        weightedOverall,
        applyEdgeCaseAdjustments,
        applyQuestionCriticalScoring,
        applyConservativeScoring,
        normalizeScoringStyle,
        modeSpecificAssessment,
        buildScoringEvidence,
        sanitizeUserFacingInterviewCopy
    }
};
