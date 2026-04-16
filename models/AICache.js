const mongoose = require('mongoose');

const AICacheSchema = new mongoose.Schema({
    _id: {
        type: String,
        required: true
    },
    resumeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ResumeAnalysis',
        default: null,
        index: true
    },
    resumeFingerprint: {
        type: String,
        default: '',
        index: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
        index: true
    },
    stepName: {
        type: String,
        default: ''
    },
    metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    result: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    expiresAt: {
        type: Date,
        required: true,
        index: true
    }
}, { versionKey: false });

AICacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AICache', AICacheSchema);
