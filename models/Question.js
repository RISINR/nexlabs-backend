const mongoose = require('mongoose');

/**
 * Interview Question — DB-backed pool used to build sessions.
 *
 * - `category`:
 *    - "structured" → soft-skill / behavioural questions evaluated via STAR
 *    - "unstructured" → role-specific hard-skill questions
 * - `jobTitles`: empty array means "applies to all roles" (used for structured)
 * - `tier`: "easy" | "medium" | "hard" — used to order easy-first inside a session
 */
const QuestionSchema = new mongoose.Schema({
    category: {
        type: String,
        enum: ['structured', 'unstructured'],
        required: true,
        index: true
    },
    text: { type: String, required: true, trim: true },
    guidelines: { type: [String], default: [] },

    jobTitles: { type: [String], default: [], index: true }, // [] = generic
    tier: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium', index: true },

    // Generic vs role-specific tag for analytics; default derived from category
    focusArea: {
        type: String,
        enum: ['intro', 'behavioral', 'communication', 'teamwork', 'problemSolving', 'technical'],
        default: 'behavioral'
    },

    isActive: { type: Boolean, default: true, index: true },
    sourceTag: { type: String, default: 'seed' } // ใช้ filter seed vs admin-added ในอนาคต
}, { timestamps: true });

QuestionSchema.index({ category: 1, jobTitles: 1, tier: 1, isActive: 1 });

module.exports = mongoose.model('Question', QuestionSchema);
