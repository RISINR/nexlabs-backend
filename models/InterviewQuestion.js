const mongoose = require('mongoose');

/**
 * Interview Question — DB-backed pool used by the Interview AI feature.
 *
 * - `category`:
 *    - "structured" → soft-skill / behavioural questions
 *    - "unstructured" → role-specific hard-skill questions
 * - `jobTitles`: empty array means "applies to all roles" (used for structured)
 * - `tier`: "easy" | "medium" | "hard"
 */
const InterviewQuestionSchema = new mongoose.Schema({
    category: {
        type: String,
        enum: ['structured', 'unstructured'],
        required: true,
        index: true
    },
    text: { type: String, required: true, trim: true },              // Thai version (primary)
    textEn: { type: String, default: '', trim: true },                // English version (optional fallback to Gemini translate)
    guidelines: { type: [String], default: [] },                       // Thai
    guidelinesEn: { type: [String], default: [] },                     // English

    jobTitles: { type: [String], default: [], index: true },
    tier: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium', index: true },

    focusArea: {
        type: String,
        // `vision` was added when the difficulty model switched from
        // time-pressure → depth-of-questioning. It's reserved for high-tier
        // strategic / forward-looking questions used at the "Professional"
        // level (closing-phase questions: 90-day plans, industry foresight).
        enum: ['intro', 'behavioral', 'communication', 'teamwork', 'problemSolving', 'technical', 'vision'],
        default: 'behavioral'
    },
    questionMode: {
        type: String,
        enum: ['technical', 'behavioral_experience', 'growth_mindset', 'company_understanding'],
        default: null,
        index: true
    },
    evaluationMode: {
        type: String,
        enum: ['keyword_depth', 'star_impact', 'mindset_signal', 'motivation_fit'],
        default: null
    },
    expectedSignals: { type: [String], default: [] },
    strategicQuestionEligible: { type: Boolean, default: false },

    isActive: { type: Boolean, default: true, index: true },
    sourceTag: { type: String, default: 'admin' }
}, { timestamps: true });

InterviewQuestionSchema.index({ category: 1, jobTitles: 1, tier: 1, isActive: 1 });
InterviewQuestionSchema.index({ questionMode: 1, tier: 1, isActive: 1 });

module.exports = mongoose.model('InterviewQuestion', InterviewQuestionSchema);
