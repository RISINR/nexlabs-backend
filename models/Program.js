const mongoose = require('mongoose');

const ProgramSchema = new mongoose.Schema({
    name: { 
        type: String, 
        required: true 
    },
    code: {
        type: String,
        required: true
    },
    description: String,
    level: {
        type: String,
        enum: ['Bachelor', 'Master', 'PhD'],
        default: 'Bachelor'
    },
    duration: Number, // in years
    universityId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'University',
        required: true
    },
    studentCount: {
        type: Number,
        default: 0
    },
    faculty: [String],
    isActive: {
        type: Boolean,
        default: true
    }
}, { timestamps: true });

module.exports = mongoose.model('Program', ProgramSchema);
