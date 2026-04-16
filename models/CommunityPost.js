const mongoose = require('mongoose');

const CommentSchema = new mongoose.Schema({
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    text: String,
    createdAt: { type: Date, default: Date.now }
});

const CommunityPostSchema = new mongoose.Schema({
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, default: '' },
    body: { type: String, default: '' },
    attachments: [{ type: String }],
    likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    comments: [CommentSchema],
    isPublic: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('CommunityPost', CommunityPostSchema);
