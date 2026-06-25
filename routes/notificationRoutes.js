const express = require('express');
const Notification = require('../models/Notification');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
    try {
        const notes = await Notification.find({ userId: req.userId })
            .sort({ createdAt: -1 })
            .limit(50)
            .populate('fromUserId', 'displayName avatar');
        res.json({ success: true, data: notes });
    } catch (e) {
        console.error('Get notifications error', e);
        res.status(500).json({ success: false, message: 'Could not load notifications' });
    }
});

router.post('/:id/read', requireAuth, async (req, res) => {
    try {
        const note = await Notification.findOne({ _id: req.params.id, userId: req.userId });
        if (!note) return res.status(404).json({ success: false, message: 'Notification not found' });
        note.read = true;
        await note.save();
        res.json({ success: true, data: note });
    } catch (e) {
        console.error('Mark notification read error', e);
        res.status(500).json({ success: false, message: 'Could not mark read' });
    }
});

module.exports = router;
