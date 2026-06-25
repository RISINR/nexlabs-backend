const mongoose = require('mongoose');

/**
 * Snapshot of one completed (or in-progress) interview session.
 * Saved when user clicks "Finish Interview" on the frontend.
 *
 * v2 (HR-anchored): scores use substance/structure/communication/selfAwareness
 * (mirrors InterviewAnswer + InterviewReport).
 *
 * We DON'T store audio files here — only metadata + transcript + scores +
 * probe chain.
 */

const ScoresSchema = new mongoose.Schema({
    substance:     { type: Number, min: 0, max: 100, default: 0 },
    structure:     { type: Number, min: 0, max: 100, default: 0 },
    communication: { type: Number, min: 0, max: 100, default: 0 },
    selfAwareness: { type: Number, min: 0, max: 100, default: 0 }
}, { _id: false });

const ScoringProfileSchema = new mongoose.Schema({
    quality: { type: Number, min: 0, max: 100, default: 0 },
    communication: { type: Number, min: 0, max: 100, default: 0 },
    personality: { type: Number, min: 0, max: 100, default: 0 },
    strategicQuestioning: { type: Number, min: 0, max: 100, default: 0 }
}, { _id: false });

const RubricExplainSchema = new mongoose.Schema({
    quality: { type: String, default: '' },
    communication: { type: String, default: '' },
    personality: { type: String, default: '' },
    strategicQuestioning: { type: String, default: '' }
}, { _id: false });

const ScoreCapSchema = new mongoose.Schema({
    rule: { type: String, default: '' },
    reason: { type: String, default: '' },
    cap: { type: Number, default: 100 },
}, { _id: false });

const CoreMetricStatusSchema = new mongoose.Schema({
    coreMetric: { type: String, default: '' },
    label: { type: String, default: '' },
    score: { type: Number, default: 0 },
    threshold: { type: Number, default: 0 },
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

/**
 * Probe — generated when the AI flagged the main answer as shallow. Stored
 * alongside each main answer so the history detail can reconstruct the full
 * Q → A → follow-up Q → follow-up A flow.
 */
const ProbeEntrySchema = new mongoose.Schema({
    question:      { type: String, default: '' },
    answer:        { type: String, default: '' },
    reason:        { type: String, default: '' },
    askedAt:       { type: Date, default: () => new Date() },
    // optional per-probe scoring (so history can show probe quality)
    overallScore:  { type: Number, default: 0 },
    scores:        { type: ScoresSchema, default: () => ({}) },
    scoringProfile: { type: ScoringProfileSchema, default: () => ({}) },
    scoringEvidence: { type: ScoringEvidenceSchema, default: () => ({}) },
    capsApplied: { type: [ScoreCapSchema], default: [] },
    coreMetricStatus: { type: CoreMetricStatusSchema, default: () => ({}) }
}, { _id: false });

const AnswerEntrySchema = new mongoose.Schema({
    questionId:      { type: String, default: '' },
    questionText:    { type: String, required: true },
    category:        { type: String, enum: ['structured', 'unstructured'], default: 'structured' },
    focusArea:       { type: String, default: '' },
    questionMode:    { type: String, default: '' },
    evaluationMode:  { type: String, default: '' },
    expectedSignals: { type: [String], default: [] },
    strategicQuestionEligible: { type: Boolean, default: false },
    answered:        { type: Boolean, default: false },
    transcript:      { type: String, default: '' },
    audioDurationMs: { type: Number, default: 0 },
    audioMimeType:   { type: String, default: '' },
    audioByteSize:   { type: Number, default: 0 },
    wordCount:       { type: Number, default: 0 },
    /** Diagnostic — NOT a score factor. Kept for charting / coaching tips. */
    wpm:              { type: Number, default: 0 },
    fillerWordsCount: { type: Number, default: 0 },
    overallScore:    { type: Number, default: 0 },
    scoringStyle:    { type: String, default: 'conservative' },
    scores:          { type: ScoresSchema, default: () => ({}) },
    scoringProfile:  { type: ScoringProfileSchema, default: () => ({}) },
    scoreWeights:    { type: ScoringProfileSchema, default: () => ({}) },
    rubricExplain:   { type: RubricExplainSchema, default: () => ({}) },
    scoringEvidence: { type: ScoringEvidenceSchema, default: () => ({}) },
    capsApplied:     { type: [ScoreCapSchema], default: [] },
    coreMetricStatus: { type: CoreMetricStatusSchema, default: () => ({}) },
    userFacingFeedback: { type: String, default: '' },
    developerRubricDebug: { type: mongoose.Schema.Types.Mixed, default: null },
    modeSpecificAssessment: { type: mongoose.Schema.Types.Mixed, default: null },
    edgeCaseFlags:   { type: [String], default: [] },
    nextAction:      { type: String, default: '' },
    feedback:        { type: String, default: '' },
    strengths:       { type: [String], default: [] },
    suggestions:     { type: [String], default: [] },
    quotaUsage:      { type: mongoose.Schema.Types.Mixed, default: null },
    /** Probe chain — max 2 per main answer (matches in-session cap). */
    probes:          { type: [ProbeEntrySchema], default: [] }
}, { _id: false });

const InterviewSessionRecordSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },

    jobTitle: { type: String, required: true, trim: true },
    difficulty: {
        type: String,
        enum: ['beginner', 'intermediate', 'professional'],
        default: 'intermediate'
    },
    language: {
        type: String,
        enum: ['th', 'en'],
        default: 'th'
    },

    resumeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resume', default: null },
    resumeName: { type: String, default: '' },

    questionsTotal: { type: Number, default: 0 },
    questionsAnswered: { type: Number, default: 0 },

    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    categoryScores: { type: ScoresSchema, default: () => ({}) },

    summary: { type: String, default: '' },
    strengths: { type: [String], default: [] },
    weaknesses: { type: [String], default: [] },
    improvementPlan: { type: [String], default: [] },

    answers: { type: [AnswerEntrySchema], default: [] },

    completedAt: { type: Date, default: Date.now }
}, { timestamps: true });

InterviewSessionRecordSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('InterviewSessionRecord', InterviewSessionRecordSchema);
