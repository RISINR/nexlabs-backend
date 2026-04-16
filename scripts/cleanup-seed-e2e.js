require('dotenv').config();
const mongoose = require('mongoose');

const CommunityPost = require('../models/CommunityPost');
const Chat = require('../models/Chat');

const MARKER = '[seed-e2e]';

function hasMarker(text) {
  return String(text || '').includes(MARKER);
}

async function main() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('CLEANUP FAILED: MONGO_URI is missing in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);

  // 1) Remove community posts created by e2e seed marker
  const postDeleteResult = await CommunityPost.deleteMany({
    $or: [
      { title: { $regex: '^\\[seed-e2e\\]' } },
      { body: { $regex: '\\[seed-e2e\\]' } },
      { 'comments.text': { $regex: '\\[seed-e2e\\]' } },
    ],
  });

  // 2) Remove only chat messages containing marker from existing conversations
  const chats = await Chat.find({ 'messages.text': { $regex: '\\[seed-e2e\\]' } });
  let chatsUpdated = 0;
  let chatsDeleted = 0;
  let messagesRemoved = 0;

  for (const chat of chats) {
    const beforeCount = Array.isArray(chat.messages) ? chat.messages.length : 0;
    const filtered = (chat.messages || []).filter((m) => !hasMarker(m.text));
    const removed = beforeCount - filtered.length;
    if (removed <= 0) continue;

    messagesRemoved += removed;

    if (filtered.length === 0) {
      await Chat.deleteOne({ _id: chat._id });
      chatsDeleted += 1;
      continue;
    }

    chat.messages = filtered;
    await chat.save();
    chatsUpdated += 1;
  }

  console.log('CLEANUP DONE: [seed-e2e]');
  console.log(`- postsDeleted: ${postDeleteResult.deletedCount || 0}`);
  console.log(`- chatsUpdated: ${chatsUpdated}`);
  console.log(`- chatsDeleted: ${chatsDeleted}`);
  console.log(`- messagesRemoved: ${messagesRemoved}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('CLEANUP ERROR:', err.message || String(err));
    process.exit(1);
  })
  .finally(async () => {
    try {
      await mongoose.connection.close();
    } catch (err) {
      // ignore
    }
  });
