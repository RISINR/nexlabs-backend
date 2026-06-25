const mongoose = require('mongoose');

const QuestionSchema = new mongoose.Schema({
    id: { type: String, required: true },
    questionRefId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', default: null },
    question: { type: String, required: true },
    guidelines: { type: [String], default: [] },
    category: { type: String, enum: ['structured', 'unstructured'], default: 'structured' },
    focusArea: { type: String, default: '' },
    difficultyTier: { type: String, default: 'medium' },
    questionMode: {
        type: String,
        enum: ['technical', 'behavioral_experience', 'growth_mindset', 'company_understanding'],
        default: null
    },
    evaluationMode: {
        type: String,
        enum: ['keyword_depth', 'star_impact', 'mindset_signal', 'motivation_fit'],
        default: null
    },
    expectedSignals: { type: [String], default: [] },
    strategicQuestionEligible: { type: Boolean, default: false },
    companyName: { type: String, default: '' },
    sourceType: {
        type: String,
        enum: ['resume_based', 'role_based', 'company_based', 'hybrid', ''],
        default: ''
    },
    whyLikelyAsked: { type: String, default: '' },
    yourAngle: { type: String, default: '' },
    keyPoints: { type: [String], default: [] },
    sourceExperience: { type: String, default: '' },
    careerLevel: { type: String, default: '' },
    questionSourceLabel: { type: String, default: '' }
}, { _id: false });

const InterviewSessionSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    resumeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resume', default: null },
    resumeText: { type: String, default: '' },        // snapshot ของ resume ตอนเริ่ม session

    jobTitle: { type: String, required: true, trim: true },
    companyName: { type: String, default: '', trim: true },
    jobDescription: { type: String, default: '' },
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

    questions: { type: [QuestionSchema], default: [] },

    status: {
        type: String,
        enum: ['active', 'completed', 'abandoned'],
        default: 'active',
        index: true
    },

    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },

    aiTokensUsed: { type: Number, default: 0 },
    aiCostEstimate: { type: Number, default: 0 }
}, { timestamps: true });

InterviewSessionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('InterviewSession', InterviewSessionSchema);
