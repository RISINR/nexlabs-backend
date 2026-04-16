const mongoose = require('mongoose');

const JobDescriptionSchema = new mongoose.Schema({
    jobId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    jobTitle: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        default: ''
    },
    requiredSkills: {
        type: [String],
        default: []
    },
    optionalSkills: {
        type: [String],
        default: []
    },
    level: {
        type: String,
        default: ''
    },
    industry: {
        type: String,
        default: ''
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, { timestamps: true });

module.exports = mongoose.model('JobDescription', JobDescriptionSchema);
