const mongoose = require('mongoose');

const NotificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  fromUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  text: { type: String, default: '' },
  read: { type: Boolean, default: false },
  meta: { type: Object, default: {} }
}, { timestamps: true });

module.exports = mongoose.model('Notification', NotificationSchema);
