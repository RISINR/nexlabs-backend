const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    name: { 
        type: String, 
        required: true // บังคับใส่
    },
    displayName: {
        type: String,
        default: '' // ชื่อที่แสดงบนโปรไฟล์ (ไม่บังคับ)
    },
    bio: {
        type: String,
        default: ''
    },
    tools: {
        type: [String],
        default: []
    },
    featuredResume: {
        type: String,
        default: ''
    },
    templatePreview: {
        type: String,
        default: ''
    },
    views: {
        type: Number,
        default: 0
    },
    publicEnabled: {
        type: Boolean,
        default: false
    },
    leaderboardOptIn: {
        type: Boolean,
        default: false
    },
    firstName: {
        type: String,
        default: ''
    },
    lastName: {
        type: String,
        default: ''
    },
    avatar: {
        type: String,
        default: ''
    },
    position: {
        type: String,
        default: ''
    },
    location: {
        type: String,
        default: ''
    },
    email: { 
        type: String, 
        required: true, 
        unique: true // ห้ามซ้ำ
    },
    password: { 
        type: String, 
        required: true 
    },
    role: {
        type: String,
        default: 'user' // เผื่ออนาคตทำแอดมิน (admin)
    }
}, { timestamps: true }); // เก็บเวลาสร้าง (createdAt) อัตโนมัติ

module.exports = mongoose.model('User', UserSchema);