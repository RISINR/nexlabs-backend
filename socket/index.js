const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const Chat = require('../models/Chat');
const User = require('../models/User');
const Notification = require('../models/Notification');

/**
 * Attach Socket.IO server to httpServer + register handlers
 * @param {http.Server} httpServer
 * @param {string[]} allowedOrigins
 * @returns {SocketIO.Server}
 */
function createSocketServer(httpServer, allowedOrigins) {
    const io = new Server(httpServer, {
        cors: {
            origin: allowedOrigins,
            methods: ['GET', 'POST']
        }
    });

    // Auth middleware: ตรวจ JWT จาก handshake.query.token
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.query
                && (socket.handshake.query.token || socket.handshake.query.authToken);
            if (!token) return next(new Error('Authentication error'));
            const decoded = jwt.verify(String(token), process.env.JWT_SECRET);
            socket.data.userId = decoded.id;
            return next();
        } catch (err) {
            return next(new Error('Authentication error'));
        }
    });

    io.on('connection', (socket) => {
        try {
            const uid = socket.data.userId;
            if (uid) socket.join(`user:${uid}`);

            socket.on('chat:send', async (payload, ack) => {
                try {
                    const senderId = socket.data.userId;
                    const otherId = payload && (payload.to || payload.otherId || payload.toUserId);
                    const text = payload && payload.text ? String(payload.text).trim() : '';
                    const parentMessageId = payload && payload.parentMessageId ? payload.parentMessageId : null;
                    const tempId = payload && payload.tempId ? payload.tempId : null;

                    if (!senderId || !otherId || !text) {
                        if (typeof ack === 'function') ack({ success: false, message: 'Invalid payload' });
                        return;
                    }

                    let convo = await Chat.findOne({ participants: { $all: [senderId, otherId] } });
                    if (!convo) convo = new Chat({ participants: [senderId, otherId], messages: [] });
                    const msg = { sender: senderId, text, parentMessageId: parentMessageId || null, createdAt: new Date() };
                    convo.messages.push(msg);
                    await convo.save();
                    const last = convo.messages[convo.messages.length - 1];

                    let respMessage = {
                        _id: last._id,
                        sender: last.sender,
                        text: last.text,
                        parentMessageId: last.parentMessageId || null,
                        createdAt: last.createdAt,
                        tempId
                    };

                    try {
                        const sender = await User.findById(senderId).select('displayName firstName lastName avatar');
                        const senderName = (sender && (sender.displayName || `${sender.firstName || ''} ${sender.lastName || ''}`.trim())) || 'Someone';
                        const note = await Notification.create({
                            userId: otherId,
                            fromUserId: senderId,
                            text: `${senderName} sent you a message`,
                            meta: { chatId: convo._id, messageId: last._id }
                        });

                        const chatPayload = {
                            chatId: convo._id,
                            message: {
                                _id: last._id,
                                sender: { _id: sender._id, displayName: senderName, avatar: sender.avatar },
                                text: last.text,
                                createdAt: last.createdAt,
                                parentMessageId: last.parentMessageId || null,
                                tempId
                            }
                        };

                        socket.server.to(`user:${otherId}`).emit('notification', {
                            _id: note._id,
                            userId: note.userId,
                            fromUserId: { _id: sender._id, displayName: senderName, avatar: sender.avatar },
                            text: note.text,
                            read: note.read || false,
                            createdAt: note.createdAt
                        });
                        socket.server.to(`user:${otherId}`).emit('chat:message', chatPayload);
                        socket.server.to(`user:${senderId}`).emit('chat:message', chatPayload);
                        respMessage.sender = { _id: sender._id, displayName: sender.displayName || senderName, avatar: sender.avatar };
                    } catch (e) {
                        console.warn('Could not create notification in socket handler', e);
                    }

                    if (typeof ack === 'function') {
                        ack({ success: true, message: respMessage });
                    } else {
                        try { socket.emit('chat:sent', { success: true, message: respMessage }); } catch (e) { /* no-op */ }
                    }
                } catch (err) {
                    console.error('Socket chat:send error', err);
                    if (typeof ack === 'function') ack({ success: false, message: err.message });
                }
            });
        } catch (e) {
            // no-op
        }
    });

    return io;
}

module.exports = { createSocketServer };
