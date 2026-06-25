const express = require('express');
const Chat = require('../models/Chat');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/chats/:otherId — fetch conversation
router.get('/:otherId', requireAuth, async (req, res) => {
    try {
        const otherId = req.params.otherId;
        if (!otherId) return res.status(400).json({ success: false, message: 'otherId required' });

        const convo = await Chat.findOne({ participants: { $all: [req.userId, otherId] } })
            .populate('messages.sender', 'displayName avatar');
        if (!convo) {
            return res.json({ success: true, data: [] });
        }
        res.json({ success: true, data: convo.messages });
    } catch (err) {
        console.error('Get chat error', err);
        res.status(500).json({ success: false, message: 'Could not load conversation' });
    }
});

// POST /api/chats/:otherId — send message (also emits via Socket.IO)
router.post('/:otherId', requireAuth, async (req, res) => {
    try {
        const otherId = req.params.otherId;
        const { text, parentMessageId } = req.body;
        if (!otherId) return res.status(400).json({ success: false, message: 'otherId required' });
        if (!text || !String(text).trim()) return res.status(400).json({ success: false, message: 'text required' });

        let convo = await Chat.findOne({ participants: { $all: [req.userId, otherId] } });
        if (!convo) {
            convo = new Chat({ participants: [req.userId, otherId], messages: [] });
        }

        const msg = { sender: req.userId, text: String(text).trim(), parentMessageId: parentMessageId || null, createdAt: new Date() };
        convo.messages.push(msg);
        await convo.save();
        const last = convo.messages[convo.messages.length - 1];

        let respMessage = { _id: last._id, sender: last.sender, text: last.text, parentMessageId: last.parentMessageId || null, createdAt: last.createdAt };
        try {
            const sender = await User.findById(req.userId).select('displayName firstName lastName avatar');
            const senderName = (sender && (sender.displayName || `${sender.firstName || ''} ${sender.lastName || ''}`.trim())) || 'Someone';
            const note = await Notification.create({ userId: otherId, fromUserId: req.userId, text: `${senderName} sent you a message`, meta: { chatId: convo._id, messageId: last._id } });
            const io = req.app.get('io');
            if (io) {
                const payload = { _id: note._id, userId: note.userId, fromUserId: { _id: sender._id, displayName: senderName, avatar: sender.avatar }, text: note.text, read: note.read || false, createdAt: note.createdAt };
                io.to(`user:${otherId}`).emit('notification', payload);
                const chatPayload = { chatId: convo._id, message: { _id: last._id, sender: { _id: sender._id, displayName: senderName, avatar: sender.avatar }, text: last.text, createdAt: last.createdAt } };
                io.to(`user:${otherId}`).emit('chat:message', chatPayload);
                io.to(`user:${req.userId}`).emit('chat:message', chatPayload);
            }
            respMessage.sender = { _id: sender._id, displayName: sender.displayName || senderName, avatar: sender.avatar };
        } catch (e) {
            console.warn('Could not create/emit notification', e);
        }

        res.json({ success: true, message: respMessage });
    } catch (err) {
        console.error('Post chat message error', err);
        res.status(500).json({ success: false, message: 'Could not send message' });
    }
});

module.exports = router;
