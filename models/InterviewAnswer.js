const mongoose = require('mongoose');

/**
 * v2 scoring rubric — HR-grounded.
 *
 *  • substance      → SHRM "Job Knowledge" competency + STAR completeness.
 *                     Is the answer specific, with a real example + outcome?
 *                     (replaces old `relevance` + `professionalAccuracy`)
 *  • structure      → Behavioral Anchored Rating Scales (BARS) for
 *                     structured interviews. Does the answer cover S, T, A, R
 *                     in a followable order?
 *  • communication  → Lominger #59 "Written & Verbal Communication" —
 *                     clarity, conciseness, appropriate vocabulary.
 *  • selfAwareness  → Korn Ferry "Self Insight" / growth mindset (Dweck) —
 *                     ownership language, reflection, lessons learned.
 *
 * "Pacing/WPM" used to live in `scores` but speed ≠ competence per HR
 * literature. It now lives in `diagnostics` purely as informational data
 * (shown to the user as a tip, NOT used to compute the overall score).
 */
const ScoreBreakdownSchema = new mongoose.Schema({
    substance:      { type: Number, min: 0, max: 100, default: 0 },
    structure:      { type: Number, min: 0, max: 100, default: 0 },
    communication:  { type: Number, min: 0, max: 100, default: 0 },
    selfAwareness:  { type: Number, min: 0, max: 100, default: 0 }
}, { _id: false });

const ScoringProfileSchema = new mongoose.Schema({
    quality: { type: Number, min: 0, max: 100, default: 0 },
    communication: { type: Number, min: 0, max: 100, default: 0 },
    personality: { type: Number, min: 0, max: 100, default: 0 },
    strategicQuestioning: { type: Number, min: 0, max: 100, default: 0 }
}, { _id: false });

const ScoreWeightsSchema = new mongoose.Schema({
    quality: { type: Number, default: 40 },
    communication: { type: Number, default: 30 },
    personality: { type: Number, default: 20 },
    strategicQuestioning: { type: Number, default: 10 }
}, { _id: false });

const RubricExplainSchema = new mongoose.Schema({
    quality: { type: String, default: '' },
    communication: { type: String, default: '' },
    personality: { type: String, default: '' },
    strategicQuestioning: { type: String, default: '' }
}, { _id: false });

const ModeSpecificAssessmentSchema = new mongoose.Schema({
    mode: { type: String, default: '' },
    evaluationMode: { type: String, default: '' },
    weightedScore: { type: Number, min: 0, max: 100, default: 0 },
    dimensions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    detectedSignals: { type: mongoose.Schema.Types.Mixed, default: () => ({}) }
}, { _id: false });

const ScoreCapSchema = new mongoose.Schema({
    rule: { type: String, default: '' },
    reason: { type: String, default: '' },
    cap: { type: Number, min: 0, max: 100, default: 100 },
}, { _id: false });

const CoreMetricStatusSchema = new mongoose.Schema({
    coreMetric: { type: String, default: '' },
    label: { type: String, default: '' },
    score: { type: Number, min: 0, max: 100, default: 0 },
    threshold: { type: Number, min: 0, max: 100, default: 0 },
    passed: { type: Boolean, default: false },
    missing: { type: [String], default: [] },
}, { _id: false });

const ScoringEvidenceSchema = new mongoose.Schema({
    questionMode: { type: String, default: '' },
    coreMetric: { type: String, default: '' },
    appliedWeights: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    capsApplied: { type: [ScoreCapSchema], default: [] },
    observedSignals: { type: [String], default: [] },
    missingSignals: { type: [String], default: [] },
    evidenceQuotes: { type: [String], default: [] },
    rubricBasis: { type: [String], default: [] },
}, { _id: false });

const AiDebugSchema = new mongoose.Schema({
    promptId: { type: String, default: 'interview.analyze-answer' },
    model: { type: String, default: '' },
    prompt: { type: String, default: '' },
    rawResponse: { type: String, default: '' },
    capturedAt: { type: Date, default: () => new Date() }
}, { _id: false });

/**
 * Diagnostics — computed metrics shown to the user as guidance but NOT
 * factored into `overallScore`. Useful as coaching signals (e.g. "you spoke
 * faster than the ideal 110-160 WPM band") without penalising the candidate.
 */
const DiagnosticsSchema = new mongoose.Schema({
    wpm:              { type: Number, default: 0 },
    fillerWordsCount: { type: Number, default: 0 },
    durationMs:       { type: Number, default: 0 }
}, { _id: false });

/**
 * Probe — generated when the AI judges an answer as "shallow" (missing
 * specifics, no result, generic). Stored alongside the answer so the final
 * report can show: main question → main answer → follow-up probe(s).
 */
const ProbeSchema = new mongoose.Schema({
    question:  { type: String, default: '' },
    answer:    { type: String, default: '' },
    reason:    { type: String, default: '' },
    missing:   { type: String, default: '' },
    scoreImpact: {
        targetMetric: { type: String, default: '' },
        expectedLift: { type: String, default: '' },
        explanation: { type: String, default: '' }
    },
    turnBackReason: { type: String, default: '' },
    askedAt:   { type: Date, default: () => new Date() },
    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    scores: { type: ScoreBreakdownSchema, default: () => ({}) },
    feedback: { type: String, default: '' },
    status: { type: String, enum: ['scored', 'failed'], default: 'scored' },
}, { _id: false });

const SuggestedProbeSchema = new mongoose.Schema({
    shouldProbe: { type: Boolean, default: false },
    question: { type: String, default: '' },
    missing: { type: String, default: '' },
    reason: { type: String, default: '' },
    scoreImpact: {
        targetMetric: { type: String, default: '' },
        expectedLift: { type: String, default: '' },
        explanation: { type: String, default: '' }
    },
    turnBackReason: { type: String, default: '' }
}, { _id: false });

const InterviewAnswerSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'InterviewSession',
        required: true,
        index: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },

    questionId: { type: String, required: true },
    questionText: { type: String, required: true },

    // ─── Audio + transcript ─────────────────────────────────────────────
    audioMimeType: { type: String, default: '' },
    audioDurationMs: { type: Number, default: 0 },
    audioByteSize: { type: Number, default: 0 },
    analysisFingerprint: { type: String, default: '', index: true },
    transcript: { type: String, default: '' },

    // ─── Diagnostics (computed locally, NOT a score factor) ────────────
    wordCount: { type: Number, default: 0 },
    diagnostics: { type: DiagnosticsSchema, default: () => ({}) },

    // ─── AI scoring (HR-anchored v2) ───────────────────────────────────
    rubricVersion: { type: String, default: 'v2' },
    scoringStyle: { type: String, enum: ['standard', 'conservative'], default: 'conservative' },
    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    scores: { type: ScoreBreakdownSchema, default: () => ({}) },
    scoringProfile: { type: ScoringProfileSchema, default: () => ({}) },
    scoreWeights: { type: ScoreWeightsSchema, default: () => ({}) },
    modeSpecificAssessment: { type: ModeSpecificAssessmentSchema, default: () => ({}) },
    rubricExplain: { type: RubricExplainSchema, default: () => ({}) },
    scoringEvidence: { type: ScoringEvidenceSchema, default: () => ({}) },
    capsApplied: { type: [ScoreCapSchema], default: [] },
    coreMetricStatus: { type: CoreMetricStatusSchema, default: () => ({}) },
    userFacingFeedback: { type: String, default: '' },
    developerRubricDebug: { type: mongoose.Schema.Types.Mixed, default: null },
    edgeCaseFlags: { type: [String], default: [] },
    aiDebug: { type: AiDebugSchema, default: () => ({}) },
    nextAction: {
        type: String,
        enum: ['ask_probe', 'turn_back'],
        default: 'turn_back'
    },
    suggestedProbe: { type: SuggestedProbeSchema, default: () => ({}) },

    feedback: { type: String, default: '' },
    strengths: { type: [String], default: [] },
    suggestions: { type: [String], default: [] },

    // ─── Probing chain (max 2 in-session probes per answer) ────────────
    probes: { type: [ProbeSchema], default: [] },

    status: {
        type: String,
        enum: ['scored', 'pending', 'failed'],
        default: 'scored'
    },
    quotaUsage: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true });

InterviewAnswerSchema.index({ sessionId: 1, questionId: 1 }, { unique: true });

module.exports = mongoose.model('InterviewAnswer', InterviewAnswerSchema);
