const mongoose = require('mongoose');

const AIGovernanceLogSchema = new mongoose.Schema({
    jobId: {
        type: String,
        required: true,
        index: true
    },
    avgScore: {
        type: Number,
        default: 0
    },
    variance: {
        type: Number,
        default: 0
    },
    fairnessIndex: {
        type: Number,
        default: 0
    },
    sdByFaculty: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    regressionByFaculty: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    baselineComparison: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    driftFlag: {
        type: Boolean,
        default: false,
        index: true
    },
    createdAt: {
        type: Date,
        default: Date.now,
        index: true
    }
}, { versionKey: false });

module.exports = mongoose.model('AIGovernanceLog', AIGovernanceLogSchema);
