const express = require('express');
const CommunityPost = require('../models/CommunityPost');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/community — public feed
router.get('/', async (req, res) => {
    try {
        const posts = await CommunityPost.find({ isPublic: true })
            .sort({ createdAt: -1 })
            .limit(50)
            .populate('authorId', 'displayName firstName lastName avatar')
            .populate('comments.authorId', 'displayName firstName lastName avatar');
        res.json({ success: true, data: posts });
    } catch (err) {
        console.error('Get community feed error', err);
        res.status(500).json({ success: false, message: 'Could not load feed' });
    }
});

// POST /api/community — create post
router.post('/', requireAuth, async (req, res) => {
    try {
        const { title, body, attachments, isPublic } = req.body;
        const attachmentsArr = Array.isArray(attachments) ? attachments.filter((a) => typeof a === 'string') : [];
        const TOO_LARGE_BYTES = 500 * 1024;
        const oversized = attachmentsArr.find((a) => a.length > TOO_LARGE_BYTES);
        if (oversized) {
            return res.status(413).json({ success: false, message: 'One or more attachments are too large to upload' });
        }

        const post = await CommunityPost.create({
            authorId: req.userId,
            title: title || '',
            body: body || '',
            attachments: attachmentsArr,
            isPublic: isPublic === undefined ? true : !!isPublic
        });
        const populated = await post.populate('authorId', 'displayName firstName lastName avatar');
        res.status(201).json({ success: true, post: populated });
    } catch (err) {
        console.error('Create community post error', err && err.stack ? err.stack : err);
        res.status(500).json({ success: false, message: 'Could not create post' });
    }
});

router.post('/:id/like', requireAuth, async (req, res) => {
    try {
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const exists = post.likes.some((l) => String(l) === String(req.userId));
        if (!exists) {
            post.likes.push(req.userId);
            await post.save();
        }
        return res.json({ success: true, likesCount: post.likes.length });
    } catch (err) {
        console.error('Like post error', err);
        return res.status(500).json({ success: false, message: 'Could not like post' });
    }
});

router.post('/:id/unlike', requireAuth, async (req, res) => {
    try {
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        post.likes = post.likes.filter((l) => String(l) !== String(req.userId));
        await post.save();
        return res.json({ success: true, likesCount: post.likes.length });
    } catch (err) {
        console.error('Unlike post error', err);
        return res.status(500).json({ success: false, message: 'Could not unlike post' });
    }
});

router.post('/:id/reply', requireAuth, async (req, res) => {
    try {
        const postId = req.params.id;
        const { text } = req.body;
        if (!text || !String(text).trim()) return res.status(400).json({ success: false, message: 'Reply text required' });

        const post = await CommunityPost.findById(postId);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const comment = { authorId: req.userId, text: String(text).trim(), createdAt: new Date() };
        post.comments.push(comment);
        await post.save();

        const author = await User.findById(req.userId).select('displayName firstName lastName avatar');
        const last = post.comments[post.comments.length - 1];
        const respComment = { _id: last._id, authorId: author, text: last.text, createdAt: last.createdAt };
        return res.json({ success: true, comment: respComment });
    } catch (err) {
        console.error('Reply post error', err);
        return res.status(500).json({ success: false, message: 'Could not add reply' });
    }
});

router.put('/:id', requireAuth, async (req, res) => {
    try {
        const { title, body, attachments, isPublic } = req.body;
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const user = await User.findById(req.userId).select('role');
        const isAuthor = String(post.authorId) === String(req.userId);
        const isAdmin = user && user.role && String(user.role).toLowerCase() === 'admin';
        if (!isAuthor && !isAdmin) return res.status(403).json({ success: false, message: 'Forbidden' });

        if (typeof title !== 'undefined') post.title = String(title || '');
        if (typeof body !== 'undefined') post.body = String(body || '');
        if (typeof attachments !== 'undefined') post.attachments = Array.isArray(attachments) ? attachments.filter((a) => typeof a === 'string') : [];
        if (typeof isPublic !== 'undefined') post.isPublic = !!isPublic;

        await post.save();
        const populated = await post.populate('authorId', 'displayName firstName lastName avatar');
        return res.json({ success: true, post: populated });
    } catch (err) {
        console.error('Edit post error', err);
        return res.status(500).json({ success: false, message: 'Could not edit post' });
    }
});

router.delete('/:id', requireAuth, async (req, res) => {
    try {
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const user = await User.findById(req.userId).select('role');
        const isAuthor = String(post.authorId) === String(req.userId);
        const isAdmin = user && user.role && String(user.role).toLowerCase() === 'admin';
        if (!isAuthor && !isAdmin) return res.status(403).json({ success: false, message: 'Forbidden' });

        await CommunityPost.deleteOne({ _id: req.params.id });
        return res.json({ success: true, message: 'Post deleted' });
    } catch (err) {
        console.error('Delete post error', err);
        return res.status(500).json({ success: false, message: 'Could not delete post' });
    }
});

module.exports = router;
