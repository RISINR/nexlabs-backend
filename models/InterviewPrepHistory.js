const mongoose = require('mongoose');

const PrepQuestionSchema = new mongoose.Schema({
  id: { type: Number, required: true },
  question: { type: String, required: true, trim: true },
  questionTh: { type: String, default: '', trim: true },
  questionEn: { type: String, default: '', trim: true },
  category: { type: String, default: 'Behavioral', trim: true },
  questionMode: { type: String, default: '', trim: true },
  evaluationMode: { type: String, default: '', trim: true },
  sourceType: { type: String, default: '', trim: true },
  questionSourceLabel: { type: String, default: '', trim: true },
  whyLikelyAsked: { type: String, default: '', trim: true },
  yourAngle: { type: String, default: '', trim: true },
  yourAngleTh: { type: String, default: '', trim: true },
  yourAngleEn: { type: String, default: '', trim: true },
  keyPoints: [{ type: String }],
  keyPointsTh: [{ type: String }],
  keyPointsEn: [{ type: String }],
  expectedSignals: [{ type: String }],
  strategicQuestionEligible: { type: Boolean, default: false },
  sourceExperienceTh: { type: String, default: '', trim: true },
  sourceExperienceEn: { type: String, default: '', trim: true },
  sourceExperience: { type: String, default: '', trim: true }
}, { _id: false });

const InterviewPrepHistorySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  resumeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Resume',
    default: null,
    index: true
  },
  resumeFingerprint: {
    type: String,
    default: '',
    index: true
  },
  targetRole: {
    type: String,
    required: true,
    trim: true
  },
  company: {
    type: String,
    default: '',
    trim: true
  },
  tone: {
    type: String,
    enum: ['entry', 'experienced', 'professional'],
    default: 'entry'
  },
  questionCount: {
    type: Number,
    default: 6
  },
  questions: {
    type: [PrepQuestionSchema],
    default: []
  },
  source: {
    type: String,
    enum: ['generated'],
    default: 'generated'
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

InterviewPrepHistorySchema.pre('save', function () {
  this.updatedAt = Date.now();
});

InterviewPrepHistorySchema.index({ userId: 1, resumeId: 1, createdAt: -1 });
InterviewPrepHistorySchema.index({ userId: 1, resumeFingerprint: 1, createdAt: -1 });

module.exports = mongoose.model('InterviewPrepHistory', InterviewPrepHistorySchema);
