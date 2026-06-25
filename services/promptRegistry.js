/**
 * Prompt Registry — Whitebox AI catalog.
 *
 * Every AI prompt sent by the backend is registered here as a TEMPLATE
 * with metadata (id, version, description, inputs, output schema, HR
 * source citation, source file). Services that need to call Gemini
 * MUST reach into this registry rather than building prompt strings
 * inline — so the prompt body is auditable from a single place.
 *
 * Admin endpoints expose this registry to interviewers/judges so they
 * can see EXACTLY what the AI receives, without running the code.
 *
 * Adding a new prompt:
 *   1. Add an entry to PROMPTS below with template + metadata.
 *   2. Refactor your service to call `renderPrompt(id, inputs)`
 *      instead of building the string locally.
 *   3. Bump `version` when you change the template — old entries
 *      stay in `PROMPT_HISTORY` for audit trail.
 */

// ─── PROMPT DEFINITIONS ────────────────────────────────────────────────────

/**
 * @typedef {Object} PromptEntry
 * @property {string} id                — globally unique, dotted (e.g. 'interview.analyze-audio')
 * @property {string} version           — semver
 * @property {string} description       — what this prompt does + why each instruction is there
 * @property {string[]} category        — labels for grouping in the admin UI
 * @property {string[]} hrSources       — research citations (e.g. ['SHRM', 'BARS', 'Lominger #59'])
 * @property {string[]} inputs          — required input fields
 * @property {Record<string, string>} outputSchema  — { fieldName: 'description / type' }
 * @property {string} sourceFile        — file path where the prompt is invoked
 * @property {string} sourceLineHint    — line range as documentation (not enforced)
 * @property {string} lastModified      — ISO date
 * @property {(inputs: Object) => string} template  — renders the actual prompt
 */

/** @type {PromptEntry[]} */
const PROMPTS = [
    // ── 1. INTERVIEW — analyze audio answer (HR-anchored v2 scoring + probe) ──
    {
        id: 'interview.analyze-audio',
        version: '2.0.0',
        description:
            'Transcribe + score a single interview answer using the HR-anchored rubric. ' +
            'Returns transcript, 4 scoring dimensions, evidence per dimension, and a follow-up ' +
            'probe suggestion when the answer is shallow. WPM is reported separately as a ' +
            'diagnostic (NOT a score factor) per HR best practice (speed != competence).',
        category: ['interview', 'scoring', 'governance-critical'],
        hrSources: [
            'SHRM Job Knowledge Competency',
            'Behavioral Anchored Rating Scales (BARS) — Smith & Kendall, 1963',
            'Lominger / Korn Ferry #59 Written & Verbal Communication',
            'Korn Ferry Self Insight + Carol Dweck Growth Mindset',
        ],
        inputs: ['question', 'transcript', 'durationMs', 'jobTitle', 'isStructured'],
        outputSchema: {
            transcript: 'string — verbatim Thai transcript of the audio',
            'scores.substance': '0-100 (rubric 1-5 × 20)',
            'scores.structure': '0-100',
            'scores.communication': '0-100',
            'scores.selfAwareness': '0-100',
            'evidence.<dim>': '1-line Thai justification per dimension',
            overallScore: '0-100 (avg of 4 dimensions)',
            feedback: '2-3 Thai sentence coaching note',
            'strengths[]': 'string[]',
            'suggestions[]': 'string[]',
            'probe.shouldProbe': 'boolean',
            'probe.question': '≤80-char Thai follow-up question (or empty)',
            'probe.missing': "'specific_example' | 'concrete_result' | 'structure' | 'depth' | null",
            'probe.reason': 'Brief Thai explanation',
        },
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~290-380 (HR_RUBRIC_TEXT + analyzeAudioAnswer)',
        lastModified: '2026-05-11',
        template: ({ question, transcript = '<from audio>', durationMs, jobTitle = '', isStructured = true }) => {
            const roleContext = isStructured
                ? 'This is a structured / soft-skill question — substance + structure should weigh heaviest.'
                : `This is an unstructured / hard-skill question for the role "${jobTitle || 'candidate'}" — substance should reflect technical depth as well as STAR completeness.`;
            return `You are an AI interview coach. Analyse the candidate's audio answer and respond in JSON ONLY (no preamble, no markdown fences).

CONTEXT
${roleContext}

QUESTION: ${question}
DURATION: ${durationMs ? Math.round(durationMs / 1000) : '?'} seconds

${HR_RUBRIC_TEXT}

OUTPUT — JSON object with EXACTLY these keys:
{
  "transcript": "เนื้อหาที่ถอดเสียงเป็นภาษาไทย (verbatim)",
  "scores": {
    "substance":     <0-100 = rubric × 20>,
    "structure":     <0-100>,
    "communication": <0-100>,
    "selfAwareness": <0-100>
  },
  "evidence": {
    "substance":     "1-line Thai justification citing what the answer contained (or lacked)",
    "structure":     "1-line Thai justification — which STAR components were present",
    "communication": "1-line Thai justification — clarity / filler / vocabulary",
    "selfAwareness": "1-line Thai justification — ownership / reflection / lesson"
  },
  "overallScore": <0-100 = average of the four>,
  "feedback":   "2-3 sentence Thai coaching note",
  "strengths":  ["...", "..."],
  "suggestions":["...", "..."],
  "probe": {
    "shouldProbe": <boolean>,
    "missing":     "'specific_example' | 'concrete_result' | 'structure' | 'depth' | null",
    "question":    "ONE Thai follow-up question ≤80 chars, OR empty string if shouldProbe=false",
    "reason":      "Brief Thai explanation"
  }
}

IMPORTANT:
- Speed of speech is NOT a scoring factor. WPM is reported separately.
- If the candidate spoke fluently but said nothing concrete, that hurts SUBSTANCE — not COMMUNICATION.
- If the candidate paused or used some filler but still landed the point, COMMUNICATION can still score 4-5.
- The PROBE field is mandatory — set shouldProbe to false if the answer is already strong.

[The user-recorded audio is attached below as inlineData]
${transcript ? `\nTRANSCRIPT (preview): ${transcript.slice(0, 200)}` : ''}`;
        },
    },

    // ── 2. INTERVIEW — final report aggregator ────────────────────────────────
    {
        id: 'interview.final-report',
        version: '2.0.0',
        description:
            'Synthesize a session-level coaching report. Receives the per-answer averages ' +
            'computed deterministically (NOT another LLM scoring pass) — the AI only writes ' +
            'the prose / strengths / weaknesses / improvement plan. Score numbers are NOT ' +
            'invented by the AI.',
        category: ['interview', 'report', 'governance-critical'],
        hrSources: ['SHRM', 'BARS', 'Lominger', 'Korn Ferry'],
        inputs: ['session', 'answers'],
        outputSchema: {
            'strengths[]': 'string[] — 3-5 strengths in Thai',
            'weaknesses[]': 'string[] — 3-5 weaknesses in Thai',
            'improvementPlan[]': 'string[] — 3-5 actionable steps in Thai',
            summary: '2-3 Thai sentence summary',
        },
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~494-560 (generateFinalReport)',
        lastModified: '2026-05-11',
        template: ({ jobTitle, questionsTotal, questionsAnswered, avgOverall, avgCategoryScores, transcript }) => {
            return `คุณคือโค้ชสัมภาษณ์อาวุโส สรุปผลรวมของเซสชันสัมภาษณ์เป็นภาษาไทย ตอบ JSON เท่านั้น

ตำแหน่งเป้าหมาย: ${jobTitle || 'N/A'}
จำนวนคำถาม: ${questionsTotal} | ตอบไปแล้ว: ${questionsAnswered}
คะแนนรวมเฉลี่ย: ${avgOverall}/100

ค่าเฉลี่ยรายด้าน (HR rubric):
  • SUBSTANCE     = ${avgCategoryScores.substance}/100  (SHRM Job Knowledge + STAR completeness)
  • STRUCTURE     = ${avgCategoryScores.structure}/100  (BARS for structured interviews)
  • COMMUNICATION = ${avgCategoryScores.communication}/100  (Lominger #59 Verbal Communication)
  • SELF-AWARENESS= ${avgCategoryScores.selfAwareness}/100  (Korn Ferry Self Insight + Growth Mindset)

Transcript ของแต่ละคำตอบ:
${transcript}

วิเคราะห์ว่าจุดแข็ง/จุดอ่อนของผู้สัมภาษณ์อยู่ที่มิติไหนเป็นพิเศษ (อ้างชื่อมิติได้ตรงๆ), แล้วเสนอแผนพัฒนาที่ผูกกับมิติที่อ่อนที่สุด.

ส่งกลับ:
{
  "strengths": ["3-5 จุดเด่นเชิงรูปธรรม — ระบุมิติที่เด่น"],
  "weaknesses": ["3-5 จุดที่ต้องพัฒนา — ระบุมิติที่อ่อน"],
  "improvementPlan": ["3-5 ขั้น actionable ผูกกับมิติที่อ่อน"],
  "summary": "สรุป 2-3 ประโยค"
}`;
        },
    },

    // ── 3. RESUME — improve Professional Summary ─────────────────────────────
    {
        id: 'resume.improve-summary',
        version: '2.0.0',
        description:
            'Rewrites the candidate\'s self-written professional summary to be more impactful ' +
            'while keeping their facts intact. Strict 250-350 non-whitespace character budget. ' +
            'Auto-translates Thai input to English. Tone controlled by `tone` param.',
        category: ['resume', 'polish'],
        hrSources: [],
        inputs: ['existingSummary', 'role', 'skills[]', 'tone'],
        outputSchema: { 'string': 'rewritten English summary, 250-350 chars no-space' },
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~205-260 (improveProfessionalSummary)',
        lastModified: '2026-05-11',
        template: ({ existingSummary, role = '', skills = [], tone = 'professional' }) => {
            const toneInstruction = tone === 'friendly'
                ? 'Tone: Warm, approachable, and conversational — suitable for startups, creative roles, and tech-forward companies.'
                : 'Tone: Formal, authoritative, and ATS-optimised — suitable for corporate, finance, consulting, or traditional industries.';
            const draftCharCount = String(existingSummary || '').replace(/\s+/g, '').length;
            return `You are a professional resume writer. Improve this professional summary to be more impactful and attractive to recruiters.

Current Summary (${draftCharCount} non-whitespace characters):
"${existingSummary}"
${role ? `\nTarget Role: ${role}` : ''}
${skills.length ? `Key Skills: ${skills.join(', ')}` : ''}

Improvements to make:
1. ${toneInstruction}
2. STRICT length: approximately 300 NON-WHITESPACE characters (must be between 250 and 350).
3. Use strong action verbs and make it more specific.
4. Highlight unique value and achievements.
5. Ensure it's ATS-friendly.
6. If input is Thai, translate to natural professional English first.

Provide ONLY the improved summary text, no explanations.`;
        },
    },

    // ── 4. RESUME — improve Experience STAR ───────────────────────────────────
    {
        id: 'resume.improve-experience-star',
        version: '2.0.0',
        description:
            'Rewrites a single experience entry using the STAR method (Situation / Action / ' +
            'Result). Each field is sized to a per-field character budget (default 100 chars, ' +
            'configurable 60/100/150). Includes a retry layer and post-process enforcement to ' +
            'guarantee output fits the budget — see runStarPromptOnce + enforceStarFieldLength.',
        category: ['resume', 'polish'],
        hrSources: ['STAR method (Tom Janz, 1986)'],
        inputs: ['experience', 'profession', 'experienceType', 'tone', 'charLimit'],
        outputSchema: {
            situation: 'string — Situation in English, ≤charLimit×1.5 non-whitespace chars',
            action: 'string — Action',
            result: 'string — Result',
            _meta: '{ fieldStatus, retried, charTarget }',
        },
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~390-470 (runStarPromptOnce)',
        lastModified: '2026-05-11',
        template: ({
            situation = '', action = '', result = '',
            title = '', role = '', organization = '', startDate = '', endDate = '',
            profession = '', experienceType = '',
            tone = 'professional',
            charTarget = 100,
            attempt = 1,
        }) => {
            const toneInstruction = tone === 'friendly'
                ? 'Tone: Warm, approachable.'
                : 'Tone: Formal, ATS-optimised.';
            const minChars = Math.max(10, Math.round(charTarget * 0.8));
            const maxChars = Math.round(charTarget * 1.5);
            const targetWords = Math.max(2, Math.round(charTarget / 5));
            const maxWords = Math.max(2, Math.round(maxChars / 5));
            const expContext = [
                title ? `- Title/Project Name: ${title}` : '',
                role ? `- Role: ${role}` : '',
                organization ? `- Organization: ${organization}` : '',
                (startDate || endDate) ? `- Period: ${startDate || '?'} – ${endDate || 'Present'}` : '',
                profession ? `- Target Job Role: ${profession}` : '',
                experienceType ? `- Experience Category: ${experienceType}` : '',
            ].filter(Boolean).join('\n');
            const intro = attempt >= 2
                ? 'CRITICAL: A previous attempt returned an incomplete or malformed JSON or fields that exceeded the length budget.'
                : 'You are a professional resume writer. Improve this experience description using the STAR method (Situation, Action, Result).';
            return `${intro}

Experience Context:
${expContext || '- (No context provided)'}

Current STAR:
- Situation: ${situation || 'Not provided'}
- Action: ${action || 'Not provided'}
- Result: ${result || 'Not provided'}

Requirements:
1. ${toneInstruction}
2. **HARD LENGTH BUDGET PER FIELD** — each of situation, action, result MUST stay within ${minChars}–${maxChars} NON-WHITESPACE CHARACTERS (target ${charTarget}). That is approximately ${targetWords} English words per field — never more than ${maxWords} words.
3. Use strong action verbs and quantifiable results where possible.
4. Align wording with the title, role, organization, and target job role above.
5. If the input contains Thai, translate it into natural professional English first.
6. Return the final answer in English only.
7. Each field MUST contain real rewritten content — no empty strings, no "Not provided", no "TODO".
8. Format as JSON object with EXACTLY these three keys: situation, action, result.

Output format:
{"situation": "...", "action": "...", "result": "..."}`;
        },
    },
    {
        id: 'resume.suggest-additional-info-section',
        version: '1.0.0',
        description:
            'Scans the full resume snapshot for evidence that can support a selected ' +
            'Additional Info section, then returns concise structured suggestions.',
        category: ['resume', 'additional-info', 'suggestion'],
        hrSources: [],
        inputs: [
            'activeSection',
            'sectionLabel',
            'tone',
            'maxItems',
            'resumeSnapshotText',
            'evidenceHitsText',
            'existingItemsText',
        ],
        outputSchema: {
            'items[]': 'structured suggestions for the selected section',
            'evidenceHits[]': 'strings explaining which resume facts support the suggestions',
            confidence: '0-1 confidence score',
            fallbackUsed: 'boolean',
        },
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~405-435 (suggestAdditionalInfoSection)',
        lastModified: '2026-05-25',
        template: ({
            activeSection,
            sectionLabel,
            tone = 'professional',
            maxItems = 5,
            resumeSnapshotText = '',
            evidenceHitsText = '(No explicit evidence found)',
            existingItemsText = '[]',
        }) => `You are a resume editor helping complete the "${sectionLabel}" section.

Read the full resume snapshot and suggest up to ${maxItems} high-confidence items for the selected section.

Selected section: ${activeSection}
Section label: ${sectionLabel}
Tone: ${tone}

Existing items:
${existingItemsText}

Evidence detected from the resume:
${evidenceHitsText}

Full resume snapshot:
${resumeSnapshotText}

Rules:
- Use only facts supported by the full resume snapshot.
- Do not invent credentials, languages, awards, or interests.
- Prefer concise, recruiter-friendly wording.
- Return JSON only.

Output shape:
{
  "items": [],
  "evidenceHits": [],
  "confidence": 0.0,
  "fallbackUsed": false
}`,
    },
];

// ─── HR rubric text — shared between interview prompts ──────────────────────
const HR_RUBRIC_TEXT = `
RUBRIC — score each dimension on a 1–5 scale (1=poor, 5=excellent).

1. SUBSTANCE (เนื้อหา) — based on SHRM Job Knowledge + STAR completeness
   1: Generic, no specifics
   2: One vague example, no measurable outcome
   3: One specific example with partial STAR (missing Result or Action detail)
   4: Complete STAR with a quantified or concrete result
   5: Multiple specifics, layered insight, transferable lessons drawn

2. STRUCTURE (โครงสร้าง) — based on Behavioral Anchored Rating Scales (BARS)
   1: Rambling, no clear flow
   2: Has a beginning but jumps around
   3: Followable but missing one of S/T/A/R
   4: All four STAR components present and ordered
   5: STAR is tight, no filler, transitions feel natural

3. COMMUNICATION (สื่อสาร) — Lominger #59 Verbal Communication
   1: Hard to follow, heavy filler, unclear vocabulary
   2: Understandable but verbose / unfocused
   3: Clear and concise on the main point
   4: Clear, concise, AND chooses precise vocabulary
   5: Could be quoted verbatim — every sentence does work

4. SELF-AWARENESS (สำนึกตน) — Korn Ferry Self Insight + Dweck Growth Mindset
   1: Blames others / external; no ownership
   2: Acknowledges role but no reflection
   3: Owns actions, mentions one lesson learned
   4: Owns actions, reflects, names a behaviour change
   5: Deep reflection, names trade-offs, links to growth plan

After scoring 1–5, multiply by 20 to get the 0–100 value to put in JSON.

PROBING (จี้คำถาม) — separate, AFTER scoring:
   A SHALLOW answer needs a probe if ANY are true:
     - transcript < 25 non-whitespace characters
     - lacks a specific example
     - lacks a concrete Result
     - opens a thread that begs follow-up
   Generate ONE Thai follow-up question (≤80 characters), focused on the
   single biggest gap. Do NOT change topic.
`;

// ─── Registry interface ─────────────────────────────────────────────────────

function listPrompts() {
    return PROMPTS.map((p) => ({
        id: p.id,
        version: p.version,
        description: p.description,
        category: p.category,
        hrSources: p.hrSources,
        inputs: p.inputs,
        outputSchema: p.outputSchema,
        sourceFile: p.sourceFile,
        sourceLineHint: p.sourceLineHint,
        lastModified: p.lastModified,
    }));
}

function getPrompt(id) {
    return PROMPTS.find((p) => p.id === id) || null;
}

/**
 * Render a registered prompt template with the given inputs and return the
 * exact string that will be sent to Gemini. Used both by the service layer
 * (real prompts) and by the admin Dry-Run endpoint (preview without calling
 * Gemini).
 */
function renderPrompt(id, inputs = {}) {
    const entry = getPrompt(id);
    if (!entry) {
        throw new Error(`Prompt id not found in registry: ${id}`);
    }
    if (typeof entry.template !== 'function') {
        throw new Error(`Prompt ${id} has no template function`);
    }
    return entry.template(inputs);
}

module.exports = {
    listPrompts,
    getPrompt,
    renderPrompt,
    HR_RUBRIC_TEXT,
};
