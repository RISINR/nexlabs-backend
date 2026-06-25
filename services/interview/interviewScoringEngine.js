const { countWords } = require('../../utils/audioHelpers');
const { SCORE_WEIGHTS, evaluationModeFor, SCORE_DIMENSIONS } = require('./interviewProfileRules');

function clampScore(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeRubricScore(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    if (n > 0 && n <= 5) return clampScore(n * 20);
    return clampScore(n);
}

function hasCompleteScores(parsed, dimensions = SCORE_DIMENSIONS) {
    return dimensions.every((key) => {
        const value = parsed?.scores?.[key];
        return value !== undefined && Number.isFinite(Number(value));
    });
}

function dedupeByMeaning(items, max = 6) {
    const seen = new Set();
    const out = [];
    for (const item of items || []) {
        const text = String(item || '').trim();
        if (!text) continue;
        const key = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(text);
        if (out.length >= max) break;
    }
    return out;
}

function buildActionableImprovementPlan({ weaknesses = [], categoryScores = {}, language = 'th' }) {
    const joined = weaknesses.join(' ').toLowerCase();
    const isEn = language === 'en';
    const steps = [];

    if ((categoryScores.structure || 0) < 70 || /star|situation|task|action|result|example|ตัวอย่าง|ผลลัพธ์/.test(joined)) {
        steps.push(isEn
            ? 'Practice a four-part answer: context, responsibility, action, and result. End with measurable impact such as time saved, quality improved, users served, or risk reduced.'
            : 'ฝึกตอบแบบ STAR: Situation สถานการณ์, Task หน้าที่, Action สิ่งที่ลงมือทำ, Result ผลลัพธ์ที่วัดได้ เช่น เวลา คุณภาพ จำนวนผู้ใช้ หรือลดความเสี่ยง');
    }
    if ((categoryScores.substance || 0) < 70 || /technical|concept|keyword|depth|ความรู้|ไม่ตรงคำถาม|รายละเอียด/.test(joined)) {
        steps.push(isEn
            ? 'Review role knowledge: list 8-10 core keywords for the role, then practice explaining the concept, trade-off, and one real use case in 60-90 seconds.'
            : 'ทบทวนความรู้หลักของตำแหน่ง: จด keyword สำคัญ 8-10 คำ แล้วฝึกอธิบาย concept, trade-off และตัวอย่างใช้งานจริงใน 60-90 วินาที');
    }
    if ((categoryScores.communication || 0) < 70 || /communication|clarity|concise|กระชับ|ชัดเจน|วกวน|ลำดับ/.test(joined)) {
        steps.push(isEn
            ? 'Use a 3-part answer flow: direct answer first, 2-3 supporting details, then a short result or lesson learned.'
            : 'ใช้โครงสร้างคำตอบ 3 ช่วง: ตอบประเด็นหลักก่อน, ขยายด้วยรายละเอียด 2-3 จุด, แล้วปิดด้วยผลลัพธ์หรือบทเรียนสั้น ๆ');
    }
    if ((categoryScores.selfAwareness || 0) < 70 || /ownership|mindset|learning|blame|เรียนรู้|รับผิดชอบ|โทษ/.test(joined)) {
        steps.push(isEn
            ? 'Add ownership and growth mindset: state your responsibility, what you learned, and what you would change next time.'
            : 'เติม ownership และ growth mindset: ระบุว่าคุณรับผิดชอบส่วนไหน เรียนรู้อะไร และครั้งหน้าจะปรับวิธีทำงานอย่างไร');
    }
    if (!steps.length) {
        steps.push(isEn
            ? 'Pick the lowest-scoring answer and re-record it with one concrete example, measurable outcome, and a lesson learned.'
            : 'เลือกรอบที่คะแนนต่ำที่สุด 1 ข้อ แล้วตอบใหม่โดยเพิ่มตัวอย่างจริง ผลลัพธ์ที่วัดได้ และบทเรียนที่นำไปใช้ต่อ');
    }

    return dedupeByMeaning(steps, 5);
}

function scoreProfileFromScores(scores = {}, parsed = {}) {
    const parsedProfile = parsed.scoringProfile || {};
    const quality = normalizeRubricScore(parsedProfile.quality ?? scores.substance);
    const communication = normalizeRubricScore(parsedProfile.communication ?? scores.communication);
    const personality = normalizeRubricScore(parsedProfile.personality ?? scores.selfAwareness);
    const strategicQuestioning = normalizeRubricScore(parsedProfile.strategicQuestioning ?? 0);
    return { quality, communication, personality, strategicQuestioning };
}

function effectiveScoreWeights(profile = {}) {
    if (!Object.prototype.hasOwnProperty.call(profile, 'strategicQuestionEligible')) return { ...SCORE_WEIGHTS };
    if (profile.strategicQuestionEligible) {
        return { quality: 25, communication: 25, personality: 10, strategicQuestioning: 40 };
    }
    if (profile.questionMode === 'technical' || profile.questionMode === 'company_understanding') {
        return { quality: 55, communication: 35, personality: 10, strategicQuestioning: 0 };
    }
    if (profile.questionMode === 'growth_mindset') {
        return { quality: 35, communication: 25, personality: 40, strategicQuestioning: 0 };
    }
    return { quality: 40, communication: 30, personality: 20, strategicQuestioning: 0 };
}

function weightedOverall(scoringProfile = {}, profile = {}) {
    const weights = effectiveScoreWeights(profile);
    const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
    return clampScore(
        ((scoringProfile.quality || 0) * weights.quality
        + (scoringProfile.communication || 0) * weights.communication
        + (scoringProfile.personality || 0) * weights.personality
        + (scoringProfile.strategicQuestioning || 0) * weights.strategicQuestioning) / totalWeight
    );
}

function coreMetricForProfile(profile = {}) {
    if (profile.strategicQuestionEligible) return { key: 'strategicQuestioning', label: 'Strategic candidate question', threshold: 40 };
    if (profile.questionMode === 'technical') return { key: 'quality', label: 'Technical correctness and depth', threshold: 40 };
    if (profile.questionMode === 'growth_mindset') return { key: 'growthBehavior', label: 'Ownership and learning behavior', threshold: 40 };
    if (profile.questionMode === 'company_understanding') return { key: 'motivationFit', label: 'Motivation and role understanding', threshold: 40 };
    return { key: 'experienceStructure', label: 'Experience structure and concrete result', threshold: 40 };
}

function assessmentDimensionScore(modeAssessment = {}, keys = []) {
    const dimensions = Array.isArray(modeAssessment.dimensions) ? modeAssessment.dimensions : [];
    const picked = dimensions
        .filter((d) => keys.includes(d?.key))
        .map((d) => Number(d?.score))
        .filter((n) => Number.isFinite(n));
    if (!picked.length) return 0;
    return clampScore(picked.reduce((sum, n) => sum + n, 0) / picked.length);
}

function assessmentWeightedScore(modeAssessment = {}) {
    const n = Number(modeAssessment?.weightedScore);
    return Number.isFinite(n) ? clampScore(n) : 0;
}

function computeCoreMetricStatus(profile = {}, scoringProfile = {}, modeAssessment = {}, flags = []) {
    const core = coreMetricForProfile(profile);
    let score = 0;
    let missing = [];

    if (core.key === 'quality') {
        score = clampScore(scoringProfile.quality || 0);
        missing = flags.filter((f) => ['unknown_core_skill', 'off_topic', 'no_answer_to_question'].includes(f));
    } else if (core.key === 'growthBehavior') {
        score = clampScore(scoringProfile.personality || assessmentDimensionScore(modeAssessment, ['ownership', 'learning_reflection']));
        missing = flags.includes('blame_or_complain') ? ['ownership_or_learning'] : [];
    } else if (core.key === 'motivationFit') {
        score = clampScore(scoringProfile.quality || assessmentDimensionScore(modeAssessment, ['motivation_clarity', 'role_understanding']));
        missing = flags.includes('generic_answer') ? ['specific_motivation'] : [];
    } else if (core.key === 'strategicQuestioning') {
        score = clampScore(scoringProfile.strategicQuestioning || 0);
        missing = score >= core.threshold ? [] : ['useful_candidate_question'];
    } else {
        const structureScore = assessmentDimensionScore(modeAssessment, ['star_completeness', 'measurable_impact', 'action_ownership', 'relevance']);
        score = clampScore(structureScore || scoringProfile.quality || 0);
        missing = flags.filter((f) => ['no_measurable_impact', 'generic_answer'].includes(f));
    }

    return { coreMetric: core.key, label: core.label, score, threshold: core.threshold, passed: score >= core.threshold && missing.length === 0, missing };
}

function cap(rule, reason, value) {
    return { rule, reason, cap: value };
}

function isAcademicResponse(transcript = '') {
    const regex = /project|class|course|university|professor|internship|study|learn|homework|assignment|exam|test|grade|lab|thesis|presentation|hackathon|bootcamp|personal project|side project|hobby|open source|open-source|freelance|portfolio|github|โปรเจกต์|วิชา|อาจารย์|มหาวิทยาลัย|มหาลัย|ฝึกงาน|ชมรม|กิจกรรม|เรียน|ข้อสอบ|คะแนน|การบ้าน|สอบ|แล็บ|พรีเซนต์|งานกลุ่ม|ฟรีแลนซ์|งานอดิเรก|เรียนเอง|ฝึกเอง/i;
    return regex.test(transcript);
}

function applyQuestionCriticalScoring(result, flags = [], profile = {}, modeAssessment = {}) {
    const adjusted = { ...result, scores: { ...(result.scores || {}) }, scoringProfile: { ...(result.scoringProfile || {}) } };
    const capsApplied = [];
    const quality = clampScore(adjusted.scoringProfile.quality || 0);
    const growth = clampScore(adjusted.scoringProfile.personality || 0);
    const isBeginner = profile.difficulty === 'beginner';
    const transcript = adjusted.transcript || '';
    const isAcademic = isAcademicResponse(transcript);

    if (flags.includes('gibberish') || flags.includes('empty_answer') || flags.includes('no_answer_to_question')) {
        capsApplied.push(cap('invalid_or_off_topic_answer', 'The answer cannot be evaluated against the question.', 0));
    } else if (profile.strategicQuestionEligible) {
        // no cap
    } else if (profile.questionMode === 'technical') {
        if (flags.includes('off_core_answer')) capsApplied.push(cap('technical_core_not_answered', 'The answer explicitly did not address the technical core of this question.', isBeginner ? 60 : 40));
        else if (quality < 25 || flags.includes('off_topic')) capsApplied.push(cap('technical_core_missing', 'Technical correctness is the core competency for this question and it was not demonstrated.', isBeginner ? 55 : 35));
        else if (quality < 40) capsApplied.push(cap('technical_core_below_minimum', 'Growth or communication cannot fully offset weak technical correctness in a technical question.', isBeginner ? 70 : 55));
    } else if (profile.questionMode === 'growth_mindset') {
        if (growth < 40 || flags.includes('blame_or_complain')) capsApplied.push(cap('growth_core_below_minimum', 'This question measures ownership and learning behavior; that signal was below the minimum.', isBeginner ? 75 : 60));
    } else if (profile.questionMode === 'behavioral_experience') {
        if (flags.includes('off_core_answer')) capsApplied.push(cap('behavioral_core_not_answered', 'The answer explicitly did not address the experience evidence this question asked for.', isBeginner ? 65 : 45));
        else if (flags.includes('generic_answer')) {
            if (!isBeginner) {
                capsApplied.push(cap('behavioral_no_real_example', 'The answer did not give a specific real example, so it cannot score as a strong experience answer.', 55));
            } else if (!isAcademic) {
                capsApplied.push(cap('behavioral_no_real_example', 'The answer did not give a specific real or academic example.', 75));
            }
        } else if (flags.includes('no_measurable_impact') || assessmentDimensionScore(modeAssessment, ['measurable_impact']) < 45) {
            if (!isBeginner) {
                capsApplied.push(cap('behavioral_missing_result', 'The answer has experience detail but lacks a concrete or measurable result.', 70));
            } else if (!isAcademic) {
                capsApplied.push(cap('behavioral_missing_result', 'The answer has experience detail but lacks a concrete or academic result.', 80));
            }
        }
    } else if (profile.questionMode === 'company_understanding') {
        if (flags.includes('off_core_answer')) capsApplied.push(cap('motivation_core_not_answered', 'The answer explicitly did not address role fit, company understanding, or motivation.', isBeginner ? 65 : 45));
        else if (flags.includes('generic_answer') || quality < 40) {
            if (!isBeginner) {
                capsApplied.push(cap('motivation_too_generic', 'The motivation or role understanding was too generic for a company-understanding question.', 55));
            } else if (!isAcademic) {
                capsApplied.push(cap('motivation_too_generic', 'The motivation or role understanding was too generic for a company-understanding question.', 75));
            }
        }
    }

    const rawOverall = weightedOverall(adjusted.scoringProfile, profile);
    const finalCap = capsApplied.length ? Math.min(...capsApplied.map((c) => c.cap)) : 100;
    adjusted.overallScore = clampScore(Math.min(rawOverall, finalCap));
    adjusted.capsApplied = capsApplied;
    adjusted.coreMetricStatus = computeCoreMetricStatus(profile, adjusted.scoringProfile, modeAssessment, flags);
    return adjusted;
}

function applyConservativeScoring(result, flags = [], profile = {}, modeAssessment = {}, transcript = '') {
    const adjusted = { ...result, scores: { ...(result.scores || {}) }, scoringProfile: { ...(result.scoringProfile || {}) } };
    const capsApplied = [...(adjusted.capsApplied || [])];
    const signals = answerSignals(transcript);
    const missing = Object.entries(modeAssessment?.detectedSignals || {})
        .filter(([, value]) => value === false)
        .map(([key]) => key);
    const hasConcreteEvidence = Boolean(signals.hasAction && (signals.hasConcreteOutcome || signals.hasNumber || signals.hasTradeoff));
    const hasStrongEvidence = Boolean(hasConcreteEvidence && signals.words >= 45);
    const corePassed = adjusted.coreMetricStatus?.passed !== false;
    const isBeginner = profile.difficulty === 'beginner';
    const isAcademic = isAcademicResponse(transcript);

    if (flags.includes('generic_answer')) {
        if (!isBeginner) {
            capsApplied.push(cap('conservative_generic_answer', 'Conservative scoring caps generic answers until they include specific evidence.', 62));
        } else if (!isAcademic) {
            capsApplied.push(cap('conservative_generic_answer', 'Conservative scoring caps generic answers until they include specific academic/real evidence.', 75));
        }
    }
    if (flags.includes('too_short')) {
        capsApplied.push(cap('conservative_short_answer', 'Conservative scoring caps short answers because there is not enough evidence to verify the competency.', isBeginner ? 70 : 55));
    }
    if (!corePassed) {
        capsApplied.push(cap('conservative_core_metric_not_met', 'Conservative scoring requires the question core metric to pass before the answer can score highly.', isBeginner ? 70 : 60));
    }
    if (profile.questionMode === 'behavioral_experience' && !signals.hasConcreteOutcome) {
        if (!isBeginner) {
            capsApplied.push(cap('conservative_behavioral_no_result', 'Behavioral answers need a concrete or measurable result before they can be considered strong.', 68));
        } else if (!isAcademic) {
            capsApplied.push(cap('conservative_behavioral_no_result', 'Behavioral answers need a concrete or academic result before they can be considered strong.', 80));
        }
    }
    if (profile.questionMode === 'technical' && !signals.hasTradeoff && missing.length >= 2) {
        capsApplied.push(cap('conservative_technical_shallow_depth', 'Technical answers need concept depth or trade-off reasoning before they can be considered strong.', isBeginner ? 82 : 72));
    }
    if ((adjusted.overallScore || 0) >= 80 && !hasStrongEvidence) {
        if (!isBeginner) {
            capsApplied.push(cap('conservative_no_80_without_evidence', 'Scores of 80+ require concrete evidence, sufficient detail, and role-relevant depth.', 78));
        } else if (!isAcademic && signals.words < 30) {
            capsApplied.push(cap('conservative_no_80_without_evidence', 'Scores of 80+ require academic/real evidence and sufficient detail.', 80));
        }
    }

    const finalCap = capsApplied.length ? Math.min(...capsApplied.map((c) => c.cap)) : 100;
    adjusted.overallScore = clampScore(Math.min(adjusted.overallScore || weightedOverall(adjusted.scoringProfile, profile), finalCap));
    adjusted.capsApplied = capsApplied;
    adjusted.coreMetricStatus = computeCoreMetricStatus(profile, adjusted.scoringProfile, modeAssessment, flags);
    return adjusted;
}

function extractEvidenceQuotes(transcript = '') {
    const text = String(transcript || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];
    const parts = text.split(/(?<=[.!?])\s+|[\n\r]+/u).map((part) => part.trim()).filter(Boolean);
    return (parts.length ? parts : [text]).slice(0, 3).map((part) => part.slice(0, 180));
}

function buildScoringEvidence({ profile = {}, scoringProfile = {}, modeAssessment = {}, flags = [], transcript = '', capsApplied = [] } = {}) {
    const detected = modeAssessment.detectedSignals || {};
    const observedSignals = Object.entries(detected).filter(([, value]) => Boolean(value)).map(([key]) => key);
    const missingSignals = Object.entries(detected).filter(([, value]) => value === false).map(([key]) => key);
    return {
        questionMode: profile.questionMode || 'behavioral_experience',
        coreMetric: coreMetricForProfile(profile).key,
        appliedWeights: effectiveScoreWeights(profile),
        capsApplied,
        observedSignals,
        missingSignals,
        evidenceQuotes: extractEvidenceQuotes(transcript),
        rubricBasis: [
            'Structured interview: job-related competency, same rating standards, documented scoring rationale.',
            'Mode-specific core competency: the question cannot be carried by a non-core strength alone.',
            'Coaching-first output: scores guide practice and are not a hiring decision.',
        ],
    };
}

function sanitizeUserFacingInterviewCopy(value, language = 'th') {
    if (Array.isArray(value)) return value.map((item) => sanitizeUserFacingInterviewCopy(item, language)).filter(Boolean);
    const replacement = language === 'en' ? 'four-part answer structure' : 'โครงสร้าง 4 ส่วน';
    return String(value || '')
        .replace(/\bSTAR\s*(Method|Model)?\b/gi, replacement)
        .replace(/\bprobing\b/gi, language === 'en' ? 'asking for more detail' : 'ขอรายละเอียดเพิ่ม')
        .replace(/\bprobe\b/gi, language === 'en' ? 'detail request' : 'ขอรายละเอียดเพิ่ม')
        .replace(/ถามจี้/g, 'ขอรายละเอียดเพิ่ม')
        .trim();
}

function hasAny(text, patterns = []) {
    return patterns.some((pattern) => pattern.test(text));
}

function keywordTokens(text = '') {
    const stop = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'what', 'how', 'why', 'you', 'your', 'are', 'is', 'to', 'of', 'in', 'on', 'a', 'an', 'role', 'question', 'answer', 'core', 'concepts', 'keywords', 'correctness', 'trade', 'offs']);
    return Array.from(new Set(String(text || '').toLowerCase().match(/[a-z0-9+#.-]{3,}/g) || [])).filter((t) => !stop.has(t));
}

function hasQuestionKeywordOverlap(transcript = '', profile = {}) {
    const sourceTokens = keywordTokens([profile.questionText || '', ...(Array.isArray(profile.expectedSignals) ? profile.expectedSignals : [])].join(' '));
    if (sourceTokens.length < 2) return true;
    const answer = String(transcript || '').toLowerCase();
    return sourceTokens.some((token) => answer.includes(token));
}

function answerSignals(transcript = '') {
    const text = String(transcript || '').trim();
    const lower = text.toLowerCase();
    const words = countWords(text);
    return {
        words,
        hasNumber: /[0-9%]/.test(text),
        hasOwnership: hasAny(lower, [/\bi\b.*\b(owned|led|handled|decided|changed|improved|learned|asked|raised|took)\b/i, /ผม|ฉัน|ดิฉัน|ข้าพเจ้า/u, /รับผิดชอบ|แจ้ง|จัดลำดับ|เสนอ|ปรับ|แก้|เรียนรู้|ขอ feedback|สะท้อน/u]),
        hasLearning: hasAny(lower, [/learn|learned|reflection|feedback|improve|growth|next time/i, /เรียนรู้|บทเรียน|feedback|ฟีดแบ็ก|ปรับปรุง|พัฒนา|ครั้งถัด|หลังจากนั้น/u]),
        hasAction: hasAny(lower, [/analy[sz]ed|proposed|built|implemented|tested|prioriti[sz]ed|planned|reduced|increased/i, /วิเคราะห์|เสนอ|ทำ|ทดสอบ|จัดลำดับ|แก้|ลด|เพิ่ม|เริ่ม|แยก|วางแผน/u]),
        hasConcreteOutcome: hasAny(lower, [/result|outcome|impact|delivered|launched|reduced|increased|improved|on time|fewer|more/i, /ผลคือ|ทำให้|เพิ่ม|ลด|ส่งงานตรงเวลา|ตรงเวลา|ดีขึ้น|มากขึ้น|น้อยลง|สำเร็จ|วัดผล/u]),
        hasProblemContext: hasAny(lower, [/problem|challenge|mistake|risk|deadline|timeline|pressure|drop-off/i, /ปัญหา|ผิด|พลาด|เสี่ยง|timeline|ไทม์ไลน์|deadline|เร่ง|กดดัน/u]),
        hasTradeoff: hasAny(lower, [/trade-?off|latency|scale|cache|index|retry|failure|edge case|monitor/i, /ข้อแลกเปลี่ยน|รองรับ|สเกล|แคช|ฐานข้อมูล|ความเสี่ยง|กรณีผิดพลาด/u]),
        hasMotivation: hasAny(lower, [/interested|role|company|business|customer|value|expectation|first three months/i, /สนใจ|ตำแหน่ง|บริษัท|ธุรกิจ|ลูกค้า|คุณค่า|คาดหวัง|สามเดือน/u]),
        hasStrategicQuestion: /[?？]/u.test(text) || hasAny(lower, [/\b(what|how|why|which|could you tell|success|priority|roadmap|goal|challenge|team)\b/i, /อย่างไร|อะไร|ทำไม|เป้าหมาย|ความสำเร็จ|ความท้าทาย|ทีม|แผน|ลำดับความสำคัญ|วัดผล/u]),
        blameOrComplain: hasAny(lower, [/blame|fault|boring|annoying|not my job|they failed/i, /โทษ|เบื่อ|ไม่ใช่งาน|น่ารำคาญ|เขาทำพลาด/u]),
    };
}

function deterministicProfileFor(profile = {}, transcript = '', edgeFlags = []) {
    const signals = answerSignals(transcript);
    const mode = profile.questionMode || 'behavioral_experience';
    const enoughDetail = signals.words >= 28;
    const strongDetail = signals.words >= 45;
    let quality = 35;
    let communication = signals.words >= 18 ? 55 : 35;
    let personality = 35;

    if (strongDetail) communication += 12;
    if (signals.hasAction) communication += 8;
    if (signals.hasConcreteOutcome) communication += 8;

    if (mode === 'growth_mindset') {
        quality = 35 + (signals.hasProblemContext ? 15 : 0) + (signals.hasOwnership ? 18 : 0) + (signals.hasAction ? 14 : 0) + (signals.hasConcreteOutcome ? 12 : 0) + (enoughDetail ? 6 : 0);
        personality = 35 + (signals.hasOwnership ? 20 : 0) + (signals.hasLearning ? 20 : 0) + (signals.hasAction ? 12 : 0) + (signals.hasConcreteOutcome ? 8 : 0);
    } else if (mode === 'technical') {
        quality = 30 + (signals.hasTradeoff ? 25 : 0) + (signals.hasAction ? 15 : 0) + (signals.hasConcreteOutcome || signals.hasNumber ? 10 : 0) + (strongDetail ? 10 : 0);
        personality = 25 + (signals.hasLearning ? 18 : 0) + (signals.hasOwnership ? 8 : 0);
    } else if (mode === 'company_understanding') {
        quality = 35 + (signals.hasMotivation ? 25 : 0) + (signals.hasAction ? 10 : 0) + (signals.hasConcreteOutcome ? 10 : 0) + (enoughDetail ? 8 : 0);
        personality = 30 + (signals.hasOwnership ? 8 : 0) + (signals.hasLearning ? 8 : 0) + (signals.hasMotivation ? 8 : 0);
    } else {
        quality = 30 + (signals.hasProblemContext ? 12 : 0) + (signals.hasOwnership ? 12 : 0) + (signals.hasAction ? 14 : 0) + (signals.hasConcreteOutcome ? 18 : 0) + (signals.hasNumber ? 8 : 0);
        personality = 38 + (signals.hasOwnership ? 14 : 0) + (signals.hasLearning ? 14 : 0);
    }

    if (profile.strategicQuestionEligible) {
        quality = 35 + (signals.hasStrategicQuestion ? 20 : 0) + (signals.hasMotivation ? 12 : 0) + (signals.hasAction ? 8 : 0);
        communication = 35 + (signals.words >= 16 ? 15 : 0) + (signals.hasStrategicQuestion ? 15 : 0);
        personality = 20 + (signals.hasStrategicQuestion ? 12 : 0) + (signals.hasLearning ? 8 : 0);
    }

    if (signals.blameOrComplain) personality -= 20;
    if (edgeFlags.includes('too_short')) { quality = Math.min(quality, 55); communication = Math.min(communication, 55); }
    if (edgeFlags.includes('generic_answer')) quality = Math.min(quality, 58);
    if (edgeFlags.includes('no_measurable_impact') && mode === 'behavioral_experience') quality = Math.min(quality, 62);

    return { quality: clampScore(quality), communication: clampScore(communication), personality: clampScore(personality), strategicQuestioning: 0 };
}

function modeSpecificAssessment(profile = {}, transcript = '', edgeFlags = []) {
    const signals = answerSignals(transcript);
    const mode = profile.questionMode || 'behavioral_experience';
    const score = (base, ...adds) => clampScore(base + adds.reduce((sum, v) => sum + v, 0));
    const penalty = edgeFlags.includes('too_short') ? -10 : 0;

    const blueprints = {
        technical: [
            { key: 'concept_correctness', label: 'Concept Correctness', weight: 35, score: score(35, signals.hasTradeoff ? 18 : 0, signals.hasAction ? 12 : 0, signals.words >= 35 ? 10 : 0, penalty), evidence: signals.hasTradeoff ? 'mentions trade-offs or system concerns' : 'needs clearer core concept evidence' },
            { key: 'depth', label: 'Depth', weight: 25, score: score(30, signals.hasTradeoff ? 20 : 0, signals.hasConcreteOutcome ? 10 : 0, signals.words >= 45 ? 12 : 0, penalty), evidence: signals.words >= 45 ? 'answer has enough detail to inspect reasoning' : 'answer is still shallow' },
            { key: 'tradeoff_reasoning', label: 'Trade-off Reasoning', weight: 20, score: score(25, signals.hasTradeoff ? 35 : 0, signals.hasAction ? 10 : 0), evidence: signals.hasTradeoff ? 'compares constraints/failure cases' : 'does not explain trade-offs' },
            { key: 'role_relevance', label: 'Role Relevance', weight: 20, score: score(40, signals.hasAction ? 18 : 0, signals.hasConcreteOutcome ? 12 : 0, signals.words >= 28 ? 8 : 0), evidence: signals.hasAction ? 'connects knowledge to an action' : 'needs job-specific application' },
        ],
        behavioral_experience: [
            { key: 'star_completeness', label: 'STAR Completeness', weight: 30, score: score(25, signals.hasProblemContext ? 15 : 0, signals.hasOwnership ? 12 : 0, signals.hasAction ? 15 : 0, signals.hasConcreteOutcome ? 15 : 0, penalty), evidence: 'checks situation, task/ownership, action, and result' },
            { key: 'action_ownership', label: 'Action Ownership', weight: 25, score: score(30, signals.hasOwnership ? 25 : 0, signals.hasAction ? 20 : 0, signals.blameOrComplain ? -20 : 0), evidence: signals.hasOwnership ? 'candidate owns their role' : 'role of candidate is unclear' },
            { key: 'measurable_impact', label: 'Measurable Impact', weight: 25, score: score(20, signals.hasConcreteOutcome ? 25 : 0, signals.hasNumber ? 25 : 0), evidence: signals.hasNumber ? 'has numeric impact' : signals.hasConcreteOutcome ? 'has concrete outcome but few numbers' : 'missing result/impact' },
            { key: 'relevance', label: 'Relevance', weight: 20, score: score(40, signals.hasAction ? 15 : 0, signals.words >= 28 ? 10 : 0, signals.hasLearning ? 8 : 0), evidence: 'checks whether the example answers the question directly' },
        ],
        growth_mindset: [
            { key: 'ownership', label: 'Ownership', weight: 30, score: score(30, signals.hasOwnership ? 35 : 0, signals.blameOrComplain ? -25 : 0), evidence: signals.hasOwnership ? 'takes responsibility instead of avoiding it' : 'ownership is not explicit' },
            { key: 'learning_reflection', label: 'Learning Reflection', weight: 30, score: score(25, signals.hasLearning ? 35 : 0, signals.hasConcreteOutcome ? 10 : 0), evidence: signals.hasLearning ? 'mentions feedback, learning, or next improvement' : 'needs clearer lesson learned' },
            { key: 'constructive_action', label: 'Constructive Action', weight: 25, score: score(30, signals.hasAction ? 30 : 0, signals.hasProblemContext ? 10 : 0, penalty), evidence: signals.hasAction ? 'turns the issue into a concrete response' : 'mostly describes the issue' },
            { key: 'resilience_no_blame', label: 'Resilience / No Blame', weight: 15, score: score(55, signals.blameOrComplain ? -35 : 0, signals.hasLearning ? 12 : 0), evidence: signals.blameOrComplain ? 'contains blame/complaint signal' : 'keeps a constructive tone' },
        ],
        company_understanding: [
            { key: 'motivation_clarity', label: 'Motivation Clarity', weight: 30, score: score(30, signals.hasMotivation ? 35 : 0, signals.words >= 28 ? 10 : 0), evidence: signals.hasMotivation ? 'explains why this role/company' : 'motivation is generic' },
            { key: 'role_understanding', label: 'Role Understanding', weight: 30, score: score(30, signals.hasAction ? 20 : 0, signals.hasMotivation ? 15 : 0), evidence: 'checks whether the answer understands the role expectations' },
            { key: 'value_contribution', label: 'Value Contribution', weight: 25, score: score(25, signals.hasConcreteOutcome ? 25 : 0, signals.hasAction ? 20 : 0), evidence: signals.hasConcreteOutcome ? 'names value or impact to create' : 'needs clearer value contribution' },
            { key: 'expectation_alignment', label: 'Expectation Alignment', weight: 15, score: score(35, signals.hasLearning ? 12 : 0, signals.hasMotivation ? 18 : 0), evidence: 'checks realistic expectation and fit' },
        ],
    };

    const dimensions = blueprints[mode] || blueprints.behavioral_experience;
    const weighted = clampScore(dimensions.reduce((sum, d) => sum + d.score * d.weight, 0) / dimensions.reduce((sum, d) => sum + d.weight, 0));
    return {
        mode,
        evaluationMode: profile.evaluationMode || evaluationModeFor(mode),
        dimensions,
        weightedScore: weighted,
        detectedSignals: {
            words: signals.words,
            hasOwnership: signals.hasOwnership,
            hasLearning: signals.hasLearning,
            hasAction: signals.hasAction,
            hasConcreteOutcome: signals.hasConcreteOutcome,
            hasNumber: signals.hasNumber,
            hasStrategicQuestion: signals.hasStrategicQuestion,
            blameOrComplain: signals.blameOrComplain,
        },
    };
}

function stabilizeScoringProfile(modelProfile = {}, scores = {}, profile = {}, transcript = '', edgeFlags = [], modeAssessment = {}) {
    const deterministic = deterministicProfileFor(profile, transcript, edgeFlags);
    const signals = answerSignals(transcript);
    const modeScore = assessmentWeightedScore(modeAssessment);
    const modelQuality = normalizeRubricScore(modelProfile.quality ?? scores.substance);
    const modelCommunication = normalizeRubricScore(modelProfile.communication ?? scores.communication);
    const modelPersonality = normalizeRubricScore(modelProfile.personality ?? scores.selfAwareness);
    const blended = {
        quality: clampScore((modelQuality * 0.35) + (deterministic.quality * 0.35) + (modeScore * 0.30)),
        communication: clampScore((modelCommunication * 0.55) + (deterministic.communication * 0.45)),
        personality: clampScore((modelPersonality * 0.42) + (deterministic.personality * 0.43) + (assessmentDimensionScore(modeAssessment, ['ownership', 'learning_reflection']) * 0.15)),
        strategicQuestioning: profile.strategicQuestionEligible ? clampScore((normalizeRubricScore(modelProfile.strategicQuestioning) * 0.45) + ((signals.hasStrategicQuestion ? 78 : 25) * 0.55)) : 0,
    };

    if (edgeFlags.includes('unknown_core_skill') || edgeFlags.includes('unknown_non_core') || edgeFlags.includes('off_core_answer')) {
        blended.quality = Math.min(blended.quality, edgeFlags.includes('unknown_core_skill') ? 25 : 45);
    }
    if (profile.questionMode === 'growth_mindset' && signals.hasOwnership && signals.hasLearning && signals.hasAction && !signals.blameOrComplain && !edgeFlags.includes('too_short')) {
        blended.quality = Math.max(blended.quality, 68); blended.communication = Math.max(blended.communication, 64); blended.personality = Math.max(blended.personality, signals.hasConcreteOutcome ? 78 : 70);
    }
    if (profile.questionMode === 'behavioral_experience' && signals.hasOwnership && signals.hasAction && signals.hasConcreteOutcome) {
        blended.quality = Math.max(blended.quality, signals.hasNumber ? 78 : 70);
    }
    if (profile.questionMode === 'technical' && signals.hasTradeoff && signals.hasAction) {
        blended.quality = Math.max(blended.quality, 72);
    }
    if (profile.questionMode === 'company_understanding' && signals.hasMotivation && signals.hasConcreteOutcome && signals.words >= 45 && !edgeFlags.includes('unknown_non_core')) {
        blended.quality = Math.max(blended.quality, signals.hasNumber ? 78 : 72);
    }

    return blended;
}

function scoreBand(score) {
    const n = clampScore(score);
    if (n >= 80) return 'strong'; if (n >= 60) return 'partial'; if (n >= 40) return 'basic'; if (n > 0) return 'weak'; return 'missing';
}

function buildRubricExplain({ profile = {}, scoringProfile = {}, evidence = {}, edgeCaseFlags = [], language = 'en', capsApplied = [], coreMetricStatus = null } = {}) {
    const capText = capsApplied.length ? ` Cap applied: ${capsApplied.map((c) => `${c.rule} <= ${c.cap}`).join('; ')}.` : ' No score cap applied because the core metric passed the minimum standard.';
    const coreText = coreMetricStatus?.label ? ` Core metric: ${coreMetricStatus.label} (${coreMetricStatus.score}/${coreMetricStatus.threshold}).` : '';
    if (language === 'th') {
        const flags = edgeCaseFlags.length ? ` Flags: ${edgeCaseFlags.join(', ')}.` : '';
        const mode = profile.questionMode || 'behavioral_experience';
        const qualityFocus = mode === 'technical' ? 'ความถูกต้องของ concept, keyword สายงาน, ความลึก และ trade-off' : mode === 'company_understanding' ? 'แรงจูงใจ ความเข้าใจ role/company และความคาดหวังที่ชัดเจน' : mode === 'growth_mindset' ? 'ownership การเรียนรู้ การรับ feedback และการแก้ปัญหาแบบไม่โทษคนอื่น' : 'STAR ความเฉพาะเจาะจง และผลลัพธ์ที่จับต้องได้';
        return {
            quality: `Quality อยู่ระดับ ${scoreBand(scoringProfile.quality)} เพราะโหมดนี้ดู ${qualityFocus} ${evidence.substance || 'คำตอบยังต้องเพิ่มหลักฐานหรือตัวอย่างที่ชัดขึ้น'}${flags}`,
            communication: `Communication อยู่ระดับ ${scoreBand(scoringProfile.communication)} จากความชัด กระชับ และลำดับความคิด ${evidence.communication || 'ควรตอบให้ตามง่ายและตัดส่วนที่ไม่ช่วยคำตอบออก'}`,
            personality: `Personality/Growth อยู่ระดับ ${scoreBand(scoringProfile.personality)} จาก ownership การสะท้อนบทเรียน และ mindset ในการพัฒนา ${evidence.selfAwareness || 'ควรเพิ่มสิ่งที่เรียนรู้และสิ่งที่จะปรับปรุงต่อไป'}`,
            strategicQuestioning: profile.strategicQuestionEligible ? `Strategic Questioning อยู่ระดับ ${scoreBand(scoringProfile.strategicQuestioning)} เพราะเป็นข้อที่เปิดให้ผู้สมัครถามกลับอย่างมีกลยุทธ์` : 'Strategic Questioning ยังไม่ถูกนำมาคิดในข้อนี้ เพราะยังไม่ใช่ช่วงคำถามกลับท้าย session'
        };
    }
    const flags = edgeCaseFlags.length ? ` Flags: ${edgeCaseFlags.join(', ')}.` : '';
    const mode = profile.questionMode || 'behavioral_experience';
    const qualityFocus = mode === 'technical' ? 'technical correctness, role keywords, concept depth, and trade-offs' : mode === 'company_understanding' ? 'motivation clarity, role fit, and business understanding' : mode === 'growth_mindset' ? 'ownership, learning signal, and practical problem solving' : 'four-part answer structure and measurable impact';
    return {
        quality: sanitizeUserFacingInterviewCopy(`Quality is ${scoreBand(scoringProfile.quality)} because this mode scores ${qualityFocus}. ${evidence.substance || 'The answer needs more concrete evidence.'}${coreText}${capText}${flags}`, language),
        communication: `Communication is ${scoreBand(scoringProfile.communication)} based on clarity, concision, and whether each sentence directly supports the answer. ${evidence.communication || 'The answer should be easier to follow and more specific.'}`,
        personality: `Personality/Growth is ${scoreBand(scoringProfile.personality)} based on ownership, reflection, learning language, and blame-free problem solving. ${evidence.selfAwareness || 'Add what you learned and what you would improve next time.'}`,
        strategicQuestioning: profile.strategicQuestionEligible ? `Strategic Questioning is ${scoreBand(scoringProfile.strategicQuestioning)} because this is an eligible closing-question moment.` : 'Strategic Questioning is excluded for this question because it is not the closing candidate-question moment.'
    };
}

function detectEdgeCases(transcript, profile = {}) {
    const text = String(transcript || '').trim();
    const compact = text.replace(/\s+/g, '');
    const lower = text.toLowerCase();
    const flags = [];
    const thaiChars = (compact.match(/[\u0E00-\u0E7F]/g) || []).length;
    const thaiDominant = thaiChars >= 20 && thaiChars / Math.max(1, Array.from(compact).length) > 0.45;
    const tokens = lower.split(/\s+/).filter(Boolean);
    const meaningfulTokenRatio = tokens.length ? new Set(tokens).size / tokens.length : 0;
    const looksLikeNormalProse = tokens.length >= 8 && meaningfulTokenRatio > 0.45;
    if (!text) flags.push('empty_answer');
    if (compact.length >= 6 && /(.)\1{5,}/u.test(compact)) flags.push('gibberish');
    const chars = Array.from(compact);
    const uniqueRatio = chars.length ? new Set(chars).size / chars.length : 0;
    if (!thaiDominant && !looksLikeNormalProse && chars.length >= 12 && uniqueRatio < 0.22) flags.push('gibberish');
    if (tokens.length >= 4 && new Set(tokens).size <= 2) flags.push('gibberish');
    if (/\b(asdf|qwer|testtest|blahblah|random)\b/i.test(lower)) flags.push('gibberish');
    if (answerSignals(text).blameOrComplain) flags.push('blame_or_complain');
    const selfDeclaredOffCore = hasAny(lower, [/does\s+not\s+directly\s+answer|not\s+directly\s+answer|not\s+answering\s+the\s+core/i, /ไม่ได้ตอบแกนหลัก|ไม่ได้ตอบ.*คำถาม|ไม่ตอบ.*แกนหลัก/u]);
    if (selfDeclaredOffCore && profile.questionMode !== 'growth_mindset') flags.push('off_core_answer');

    const unknownPatterns = [/i\s+(do\s+not|don't)\s+know/i, /not\s+sure/i, /\u0E44\u0E21\u0E48\u0E41\u0E19\u0E48\u0E43\u0E08/u, /\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E41\u0E19\u0E48\u0E43\u0E08/u, /\u0E44\u0E21\u0E48\u0E23\u0E39\u0E49/u, /\u0E44\u0E21\u0E48\u0E17\u0E23\u0E32\u0E1A/u, /\u0E15\u0E2D\u0E1A\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49/u];
    if (unknownPatterns.some((re) => re.test(text))) flags.push(profile.questionMode === 'technical' ? 'unknown_core_skill' : 'unknown_non_core');
    if (text.length < 25 || countWords(text) < 8) flags.push('too_short');
    const looksLikeOnlyIntro = hasAny(lower, [/^(hello|hi|good morning|good afternoon|my name is|i am)\b/i, /^(สวัสดี|หวัดดี|ผมชื่อ|ฉันชื่อ|ดิฉันชื่อ|ชื่อ)/u]);
    const noQuestionOverlap = !hasQuestionKeywordOverlap(text, profile);
    if (noQuestionOverlap && (looksLikeOnlyIntro || countWords(text) <= 18) && !profile.strategicQuestionEligible && profile.questionMode !== 'growth_mindset') {
        flags.push('off_topic'); flags.push('no_answer_to_question');
    }
    if (!/[0-9%]/.test(text) && !/(result|outcome|impact|reduced|increased|improved|delivered|launched|saved|measured)/i.test(text)) {
        if (profile.questionMode === 'behavioral_experience') flags.push('no_measurable_impact');
    }
    if (/(everyone|everything|always|usually|generally|work hard|team player)/i.test(lower) && countWords(text) < 35) flags.push('generic_answer');
    if (/(อยากได้งาน|น่าสนใจ|ทำงานได้|พยายาม|น่าจะ|โดยรวม|ทั่วไป|ไม่มีตัวอย่าง|ยังไม่มีตัวอย่าง)/u.test(text) && countWords(text) < 45) flags.push('generic_answer');
    return Array.from(new Set(flags));
}

function edgeCaseOverride(transcript, profile = {}) {
    const flags = detectEdgeCases(transcript, profile);
    const hasGibberish = flags.includes('gibberish') || flags.includes('empty_answer');
    const noAnswerToQuestion = flags.includes('no_answer_to_question');
    if (hasGibberish || noAnswerToQuestion) {
        return {
            flags,
            scores: { substance: 0, structure: 0, communication: 0, selfAwareness: 0 },
            scoringProfile: { quality: 0, communication: 0, personality: 0, strategicQuestioning: 0 },
            overallScore: 0,
            feedback: noAnswerToQuestion ? 'Answer could not be evaluated because it does not answer the question.' : 'Answer could not be evaluated because it appears empty or nonsensical.',
            probe: { shouldProbe: false, question: '', missing: null, reason: noAnswerToQuestion ? 'Off-topic answer' : 'Invalid answer', turnBackReason: 'Move back to the main interview flow.' },
            nextAction: 'turn_back',
        };
    }
    return { flags };
}

function applyEdgeCaseAdjustments(result, flags, profile, modeAssessment = {}) {
    const adjusted = { ...result, scores: { ...result.scores }, scoringProfile: { ...result.scoringProfile } };
    if (flags.includes('off_core_answer')) {
        adjusted.scores.substance = Math.min(adjusted.scores.substance || 0, 25);
        adjusted.scoringProfile.quality = Math.min(adjusted.scoringProfile.quality || 0, 25);
    }
    if (flags.includes('unknown_core_skill')) {
        adjusted.scores.substance = Math.min(adjusted.scores.substance || 0, 25);
        adjusted.scoringProfile.quality = Math.min(adjusted.scoringProfile.quality || 0, 25);
        if (/learn|ready|willing|improve|\u0E40\u0E23\u0E35\u0E22\u0E19\u0E23\u0E39\u0E49|\u0E1E\u0E23\u0E49\u0E2D\u0E21/u.test(result.transcript || '')) {
            adjusted.scores.selfAwareness = Math.max(adjusted.scores.selfAwareness || 0, 55);
            adjusted.scoringProfile.personality = Math.max(adjusted.scoringProfile.personality || 0, 55);
        }
    } else if (flags.includes('unknown_non_core') && profile.questionMode !== 'technical') {
        const learningSignal = /learn|ready|willing|improve|\u0E40\u0E23\u0E35\u0E22\u0E19\u0E23\u0E39\u0E49|\u0E1E\u0E23\u0E49\u0E2D\u0E21/u.test(result.transcript || '');
        const capValue = learningSignal ? 55 : 45;
        adjusted.scores.substance = Math.min(adjusted.scores.substance || 0, 45);
        adjusted.scoringProfile.quality = Math.min(adjusted.scoringProfile.quality || 0, 45);
        adjusted.scoringProfile.personality = Math.min(adjusted.scoringProfile.personality || 0, capValue);
        adjusted.scores.selfAwareness = Math.min(adjusted.scores.selfAwareness || 0, capValue);
    }
    adjusted.overallScore = weightedOverall(adjusted.scoringProfile, profile);
    return applyQuestionCriticalScoring(adjusted, flags, profile, modeAssessment);
}

function buildProbeScoreImpact({ missing, profile = {}, edgeFlags = [], language = 'th' }) {
    const mode = profile.questionMode || 'behavioral_experience';
    const missingKey = String(missing || '').toLowerCase();
    let targetMetric = 'quality';
    let expectedLift = 'medium';

    if (mode === 'growth_mindset') { targetMetric = 'personality'; }
    else if (missingKey.includes('structure') || missingKey.includes('communication')) { targetMetric = 'communication'; }
    else if (missingKey.includes('impact') || missingKey.includes('result') || edgeFlags.includes('no_measurable_impact')) { targetMetric = 'quality'; expectedLift = 'high'; }
    else if (edgeFlags.includes('too_short') || edgeFlags.includes('generic_answer')) { targetMetric = 'quality'; }

    const explanation = language === 'en' ? `Answering this request for more detail should improve ${targetMetric} because the current answer is missing ${missingKey || 'specific evidence'}.` : `การตอบคำถามจี้นี้จะช่วยเพิ่มคะแนน ${targetMetric} เพราะคำตอบเดิมยังขาด ${missingKey || 'หลักฐานหรือตัวอย่างที่ชัดเจน'}`;

    return { targetMetric, expectedLift, explanation: sanitizeUserFacingInterviewCopy(explanation, language) };
}

function buildProbeState(probeRaw = {}, profile = {}, edgeFlags = [], probeCount = 0, language = 'th') {
    const probeQuestion = String(probeRaw.question || '').trim().slice(0, 200);
    const missing = String(probeRaw.missing || '').trim() || null;
    const needsProbe = Boolean(probeRaw.shouldProbe) && probeQuestion.length > 0;
    const edgeNeedsProbe = edgeFlags.some((f) => ['too_short', 'generic_answer', 'no_measurable_impact'].includes(f));
    const shouldProbe = (needsProbe || edgeNeedsProbe) && probeCount < 2;
    const nextAction = shouldProbe ? 'ask_probe' : 'turn_back';
    const fallbackQuestion = language === 'en' ? (profile.questionMode === 'technical' ? 'Can you explain one concrete concept or example in more detail?' : 'Can you add one specific example and the concrete result?') : (profile.questionMode === 'technical' ? 'ช่วยอธิบาย concept หรือ example ให้ชัดขึ้นอีกนิดได้ไหม?' : 'ช่วยเพิ่มตัวอย่างจริงและผลลัพธ์ที่จับต้องได้ไหม?');
    const fallbackReason = language === 'en' ? 'The answer needs more specific evidence.' : 'คำตอบยังต้องการหลักฐานหรือตัวอย่างที่ชัดเจนขึ้น';
    const fallbackTurnBack = language === 'en' ? 'Detail-request limit reached or answer is sufficient; return to the main question list.' : 'ถามจี้ครบแล้วหรือคำตอบเพียงพอแล้ว ให้กลับสู่คำถามหลักถัดไป';
    return {
        nextAction,
        probe: shouldProbe ? {
            shouldProbe: true,
            question: probeQuestion || fallbackQuestion,
            missing: missing || (edgeFlags.includes('no_measurable_impact') ? 'concrete_result' : 'depth'),
            reason: String(probeRaw.reason || '').trim() || fallbackReason,
            scoreImpact: buildProbeScoreImpact({ missing: missing || (edgeFlags.includes('no_measurable_impact') ? 'concrete_result' : 'depth'), profile, edgeFlags, language }),
            turnBackReason: '',
        } : {
            shouldProbe: false,
            question: '',
            missing: null,
            reason: '',
            scoreImpact: null,
            turnBackReason: String(probeRaw.turnBackReason || '').trim() || fallbackTurnBack,
        },
    };
}

module.exports = {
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
};
