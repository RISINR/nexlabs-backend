const mongoose = require('mongoose');

// v3 (HR-anchored): aggregated category scores must mirror per-answer breakdown.
// See InterviewAnswer.js for the rationale + HR sources behind each dimension.
const CategoryScoresSchema = new mongoose.Schema({
    substance:     { type: Number, min: 0, max: 100, default: 0 },
    structure:     { type: Number, min: 0, max: 100, default: 0 },
    communication: { type: Number, min: 0, max: 100, default: 0 },
    selfAwareness: { type: Number, min: 0, max: 100, default: 0 }
}, { _id: false });

const InterviewReportSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'InterviewSession',
        required: true,
        unique: true,
        index: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },

    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    categoryScores: { type: CategoryScoresSchema, default: () => ({}) },

    strengths: { type: [String], default: [] },
    weaknesses: { type: [String], default: [] },
    improvementPlan: { type: [String], default: [] },

    summary: { type: String, default: '' },
    questionsAnswered: { type: Number, default: 0 },
    questionsTotal: { type: Number, default: 0 },

    aiTokensUsed: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('InterviewReport', InterviewReportSchema);
