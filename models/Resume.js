const mongoose = require('mongoose');

// Sub-schemas matching frontend ResumeContext types
const BasicInfoSchema = new mongoose.Schema({
  profilePicture: { type: String, default: '' },
  photoFrameShape: { type: String, enum: ['square', 'rounded', 'circle', 'none'], default: 'square' },
  fullName: { type: String, default: '' },
  firstName: { type: String, default: '' },
  lastName: { type: String, default: '' },
  professionalTitle: { type: String, default: '' },
  futureGoal: { type: String, default: '' },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  location: { type: String, default: '' },
  socialProfiles: [{
    platform: { type: String, enum: ['linkedin', 'github', 'portfolio', 'behance', 'dribbble', 'other'] },
    username: { type: String, default: '' }
  }]
}, { _id: false });

const EducationSchema = new mongoose.Schema({
  university: { type: String, default: '' },
  degree: { type: String, default: '' },
  major: { type: String, default: '' },
  graduationYear: { type: String, default: '' },
  gpax: { type: String, default: '' },
  coursework: [{ type: String }],
  additionalEntries: [{
    university: { type: String, default: '' },
    degree: { type: String, default: '' },
    major: { type: String, default: '' },
    graduationYear: { type: String, default: '' },
    gpax: { type: String, default: '' },
    coursework: [{ type: String }]
  }]
}, { _id: false });

const ExperienceSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, enum: ['project', 'work', 'camp', 'competition'], default: 'work' },
  title: { type: String, default: '' },
  organization: { type: String, default: '' },
  role: { type: String, default: '' },
  startDate: { type: String, default: '' },
  endDate: { type: String, default: '' },
  situation: { type: String, default: '' },
  task: { type: String, default: '' },
  action: { type: String, default: '' },
  result: { type: String, default: '' },
  skills: [{ type: String }],
  aiPolished: { type: Boolean, default: false },
  starQualityScore: { type: Number, default: undefined },
  starValidatedAt: { type: String, default: '' },
  employmentType: { type: String, enum: ['full-time', 'internship', 'part-time'], default: undefined },
  projectUrl: { type: String, default: '' },
  award: { type: String, enum: ['winner', 'runner-up', 'finalist', 'participant', 'special'], default: undefined },
  activityType: { type: String, enum: ['tech-camp', 'volunteer', 'leadership', 'social-impact', 'other'], default: undefined }
}, { _id: false });

const ProfessionalSummarySchema = new mongoose.Schema({
  role: { type: String, default: '' },
  experience: { type: String, default: '' },
  skills: [{ type: String }],
  goal: { type: String, default: '' },
  description: { type: String, default: '' },
  aiGenerated: { type: Boolean, default: false },
  aiGeneratedAt: { type: Date, default: null },
  summaryQualityScore: { type: Number, default: undefined },
  summaryValidatedAt: { type: String, default: '' }
}, { _id: false });

const CertificationSchema = new mongoose.Schema({
  name: { type: String, default: '' },
  issuer: { type: String, default: '' },
  year: { type: String, default: '' }
}, { _id: false });

const LanguageSchema = new mongoose.Schema({
  name: { type: String, default: '' },
  level: { type: String, default: '' }
}, { _id: false });

const AwardSchema = new mongoose.Schema({
  title: { type: String, default: '' },
  issuer: { type: String, default: '' },
  year: { type: String, default: '' }
}, { _id: false });

// Main Resume Schema
const ResumeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  resumeName: {
    type: String,
    required: true,
    default: 'Untitled Resume'
  },
  status: {
    type: String,
    enum: ['draft', 'completed'],
    default: 'draft'
  },
  selectedTemplate: {
    type: String,
    default: ''
  },
  templateColor: {
    type: String,
    default: ''
  },
  headingFont: {
    type: String,
    default: 'Inter'
  },
  bodyFont: {
    type: String,
    default: 'Inter'
  },
  sectionFontSizes: {
    basic: { type: Number, default: 1 },
    education: { type: Number, default: 1 },
    summary: { type: Number, default: 1 },
    experience: { type: Number, default: 1 },
    additional: { type: Number, default: 1 }
  },
  // Resume content sections
  basicInfo: BasicInfoSchema,
  education: EducationSchema,
  experiences: [ExperienceSchema],
  professionalSummary: ProfessionalSummarySchema,
  certifications: [CertificationSchema],
  languages: [LanguageSchema],
  awards: [AwardSchema],
  interests: [{ type: String }],

  // AI metadata
  aiUsage: {
    summaryAiCount: { type: Number, default: 0 },
    experienceAiCount: { type: Number, default: 0 },
    additionalInfoAiCount: { type: Number, default: 0 },
    lastAiUsedAt: { type: Date, default: null }
  },

  // Timestamps
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  updatedAt: {
    type: Date,
    default: Date.now
  },
  lastEditedAt: {
    type: Date,
    default: Date.now
  }
});

// Auto-update lastEditedAt on save
ResumeSchema.pre('save', function () {
  this.updatedAt = Date.now();
  this.lastEditedAt = Date.now();
});

// Compound index for userId + createdAt for faster sorting
ResumeSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('Resume', ResumeSchema);
