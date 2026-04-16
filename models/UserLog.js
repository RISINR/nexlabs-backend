const mongoose = require('mongoose');

const UserLogSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
        index: true
    },
    action: {
        type: String,
        required: true,
        index: true
    },
    aiTokensUsed: {
        type: Number,
        default: 0
    },
    aiCostEstimate: {
        type: Number,
        default: 0
    },
    metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    createdAt: {
        type: Date,
        default: Date.now,
        index: true
    }
}, { versionKey: false });

const ttlDays = parseInt(process.env.USER_LOG_TTL_DAYS || '120', 10);
UserLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: ttlDays * 24 * 60 * 60 });

module.exports = mongoose.model('UserLog', UserLogSchema);
