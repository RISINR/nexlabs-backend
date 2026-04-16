const mongoose = require('mongoose');

const AIMonitorLogSchema = new mongoose.Schema({
    jobId: {
        type: String,
        required: true,
        index: true
    },
    avgScoreByFaculty: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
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
    variance: {
        type: Number,
        default: 0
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

module.exports = mongoose.model('AIMonitorLog', AIMonitorLogSchema);
