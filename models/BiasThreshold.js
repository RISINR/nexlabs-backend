const mongoose = require('mongoose');

const BiasThresholdSchema = new mongoose.Schema({
    jobId: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    sdThreshold: {
        type: Number,
        default: 15
    },
    deltaThreshold: {
        type: Number,
        default: 8
    },
    residualThreshold: {
        type: Number,
        default: 10
    },
    fairnessMinThreshold: {
        type: Number,
        default: 0.85
    },
    enabled: {
        type: Boolean,
        default: true
    },
    updatedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.model('BiasThreshold', BiasThresholdSchema);
