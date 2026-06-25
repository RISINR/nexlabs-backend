const mongoose = require('mongoose');

const PipelineStepSchema = new mongoose.Schema({
    stepName: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: ['success', 'error'],
        default: 'success'
    },
    durationMs: {
        type: Number,
        default: 0
    },
    output: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    errorMessage: {
        type: String,
        default: ''
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
}, { _id: false });

const ResumeAnalysisSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    resumeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Resume',
        default: null,
        index: true
    },
    fileName: {
        type: String,
        default: ''
    },
    fileSize: {
        type: Number,
        default: 0
    },
    fileType: {
        type: String,
        default: ''
    },
    jobIds: {
        type: [String],
        default: []
    },
    resumeFingerprint: {
        type: String,
        default: ''
    },
    source: {
        type: String,
        enum: ['upload', 'resume-builder'],
        default: 'upload'
    },
    rawResumeTextLength: {
        type: Number,
        default: 0
    },
    resumeDetails: {
        rawPreview: { type: String, default: '' },
        translatedPreview: { type: String, default: '' },
        cleanedPreview: { type: String, default: '' },
        detectedLanguage: { type: String, default: 'en' },
        contact: {
            emails: { type: [String], default: [] },
            phones: { type: [String], default: [] }
        },
        textStats: {
            lineCount: { type: Number, default: 0 },
            wordCount: { type: Number, default: 0 },
            charCount: { type: Number, default: 0 }
        },
        extractedResumeData: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        }
    },
    validation: {
        inputChecks: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },
        accepted: {
            type: Boolean,
            default: true
        }
    },
    aiUsage: {
        mode: {
            type: String,
            default: 'balanced'
        },
        policy: {
            type: String,
            default: 'timeout-and-rate-limit'
        },
        summarySource: {
            type: String,
            default: 'ai'
        }
    },
    pipelineSteps: {
        type: [PipelineStepSchema],
        default: []
    },
    finalOutput: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    status: {
        type: String,
        enum: ['completed', 'failed'],
        default: 'completed'
    }
}, { timestamps: true });

module.exports = mongoose.model('ResumeAnalysis', ResumeAnalysisSchema);
