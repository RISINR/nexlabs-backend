const mongoose = require('mongoose');

const WeightMatrixSchema = new mongoose.Schema({
    jobId: {
        type: String,
        required: true,
        index: true
    },
    version: {
        type: String,
        required: true
    },
    agentPromptVersion: {
        type: String,
        default: 'v1'
    },
    config: {
        type: [mongoose.Schema.Types.Mixed],
        default: []
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
}, { versionKey: false });

WeightMatrixSchema.index({ jobId: 1, version: 1 }, { unique: true });

module.exports = mongoose.model('WeightMatrix', WeightMatrixSchema);
