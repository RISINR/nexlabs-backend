const mongoose = require('mongoose');

const UniversityStudentSchema = new mongoose.Schema({
    studentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    universityId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'University',
        required: true
    },
    programId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Program'
    },
    studentNumber: {
        type: String,
        unique: true,
        required: true
    },
    enrollmentDate: Date,
    status: {
        type: String,
        enum: ['Active', 'Graduated', 'Inactive', 'Suspended'],
        default: 'Active'
    },
    gpa: Number,
    major: String,
    minor: String
}, { timestamps: true });

module.exports = mongoose.model('UniversityStudent', UniversityStudentSchema);
