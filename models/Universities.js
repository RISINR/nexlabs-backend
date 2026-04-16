const mongoose = require('mongoose');

const UniversitySchema = new mongoose.Schema({
    name: { 
        type: String, 
        required: true 
    },
    shortName: {
        type: String,
        required: true,
        unique: true
    },
    description: String,
    location: String,
    email: {
        type: String,
        unique: true,
        sparse: true
    },
    phone: String,
    website: String,
    logo: String,
    studentCount: {
        type: Number,
        default: 0
    },
    facultyCount: {
        type: Number,
        default: 0
    },
    programCount: {
        type: Number,
        default: 0
    },
    adminId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, { timestamps: true });

module.exports = mongoose.model('University', UniversitySchema);
