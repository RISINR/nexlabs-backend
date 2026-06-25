const SCORE_DIMENSIONS = ['substance', 'structure', 'communication', 'selfAwareness'];
const RUBRIC_VERSION = 'v3-category-aware';
const SCORE_WEIGHTS = Object.freeze({
    quality: 40,
    communication: 30,
    personality: 20,
    strategicQuestioning: 10,
});
const QUESTION_MODES = ['technical', 'behavioral_experience', 'growth_mindset', 'company_understanding'];

function asArrayOfStrings(value, max = 8) {
    if (!Array.isArray(value)) return [];
    return value.map((s) => String(s || '').trim()).filter(Boolean).slice(0, max);
}

function normalizeQuestionMode(value, fallback = '') {
    if (QUESTION_MODES.includes(value)) return value;
    const focus = String(fallback || '').toLowerCase();
    if (focus === 'technical') return 'technical';
    if (focus === 'vision' || focus === 'intro') return 'company_understanding';
    if (focus === 'problemsolving' || focus === 'problemSolving' || focus === 'teamwork') return 'growth_mindset';
    return 'behavioral_experience';
}

function evaluationModeFor(questionMode) {
    return ({
        technical: 'keyword_depth',
        behavioral_experience: 'star_impact',
        growth_mindset: 'mindset_signal',
        company_understanding: 'motivation_fit',
    })[questionMode] || 'star_impact';
}

function expectedSignalsFor(questionMode, expectedSignals = []) {
    const supplied = asArrayOfStrings(expectedSignals, 12);
    if (supplied.length) return supplied;
    if (questionMode === 'technical') return ['core concepts', 'role keywords', 'correctness', 'trade-offs'];
    if (questionMode === 'growth_mindset') return ['ownership', 'learning', 'aspiration', 'problem-solving'];
    if (questionMode === 'company_understanding') return ['role motivation', 'business understanding', 'fit', 'expectations'];
    return ['situation', 'task', 'action', 'measurable result'];
}

function buildQuestionProfile(params = {}) {
    const questionMode = normalizeQuestionMode(
        params.questionMode,
        params.focusArea || (params.isStructured === false ? 'technical' : 'behavioral')
    );
    return {
        questionMode,
        evaluationMode: params.evaluationMode || evaluationModeFor(questionMode),
        expectedSignals: expectedSignalsFor(questionMode, params.expectedSignals),
        questionText: String(params.questionText || params.question || '').slice(0, 1000),
        strategicQuestionEligible: Boolean(params.strategicQuestionEligible),
        difficulty: params.difficulty || 'intermediate',
    };
}

function modeRubricText(profile) {
    const signals = profile.expectedSignals.join(', ') || 'none supplied';
    if (profile.questionMode === 'technical') {
        return `CATEGORY MODE: TECHNICAL / DEEP KNOWLEDGE
- Prioritize factual correctness, job-specific keywords, concept depth, and trade-off reasoning.
- STAR is optional. Do not penalize lack of Situation/Task/Result unless the question asks for experience.
- Expected technical signals: ${signals}.
- Quality should be low if the candidate avoids a core concept or gives incorrect terminology.`;
    }
    if (profile.questionMode === 'growth_mindset') {
        return `CATEGORY MODE: GROWTH MINDSET / CULTURE FIT
- Prioritize ownership, learning, aspiration, and practical problem-solving under pressure.
- Reward words/ideas such as learning, goal, improve, ownership, feedback, reflection.
- Penalize blame-shifting, complaining, passivity, or only describing the problem without a solution.
- Expected mindset signals: ${signals}.`;
    }
    if (profile.questionMode === 'company_understanding') {
        return `CATEGORY MODE: COMPANY UNDERSTANDING / MOTIVATION FIT
- Prioritize role motivation, business/role understanding, realistic expectations, and fit.
- Reward answers that explain why this role/company and what value the candidate expects to create.
- STAR is optional unless the candidate uses a past example.
- Expected motivation signals: ${signals}.`;
    }
    return `CATEGORY MODE: BEHAVIORAL & EXPERIENCE
- Prioritize a complete STAR answer: Situation, Task, Action, Result.
- The Result must be concrete or measurable; numbers are best but concrete outcomes also count.
- Use resume context to check consistency with the candidate's background.
- Expected STAR/evidence signals: ${signals}.`;
}

module.exports = {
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
};
