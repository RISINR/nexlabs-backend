require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const CommunityPost = require('../models/CommunityPost');
const Chat = require('../models/Chat');

const REQUIRED_USERS = [
  'sarah@student.ac.th',
  'emily@student.ac.th',
];

const POST_MARKER = '[seed-e2e]';
const CHAT_MARKER = '[seed-e2e-chat]';

async function main() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('CHECK FAILED: MONGO_URI is missing in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);

  const users = await User.find({ email: { $in: REQUIRED_USERS } }).select('email publicEnabled displayName position bio tools location').lean();
  const byEmail = new Map(users.map((u) => [String(u.email).toLowerCase(), u]));

  const missing = [];
  const warnings = [];

  for (const email of REQUIRED_USERS) {
    const u = byEmail.get(email);
    if (!u) {
      missing.push(`user:${email}`);
      continue;
    }

    if (!u.publicEnabled) missing.push(`user-publicEnabled:${email}`);
    if (!u.displayName) warnings.push(`displayName-empty:${email}`);
    if (!u.position) warnings.push(`position-empty:${email}`);
    if (!u.bio) warnings.push(`bio-empty:${email}`);
    if (!Array.isArray(u.tools) || u.tools.length === 0) warnings.push(`tools-empty:${email}`);
    if (!u.location) warnings.push(`location-empty:${email}`);
  }

  const seedPosts = await CommunityPost.find({ title: { $regex: '^\\[seed-e2e\\]' } }).select('_id title').lean();
  if (seedPosts.length < 2) {
    missing.push(`community-posts:<2 (found ${seedPosts.length})`);
  }

  const sarah = byEmail.get('sarah@student.ac.th');
  const emily = byEmail.get('emily@student.ac.th');

  let hasSeedChat = false;
  if (sarah && emily) {
    const convo = await Chat.findOne({ participants: { $all: [sarah._id, emily._id] } }).select('messages.text').lean();
    hasSeedChat = !!(convo && Array.isArray(convo.messages) && convo.messages.some((m) => String(m.text || '').includes(CHAT_MARKER)));
  }

  if (!hasSeedChat) {
    missing.push('chat-seed-marker-missing');
  }

  if (missing.length === 0) {
    console.log('SEED CHECK: READY');
    console.log(`- users: ${users.length}/${REQUIRED_USERS.length}`);
    console.log(`- seedPosts: ${seedPosts.length}`);
    console.log(`- chatMarker: ${hasSeedChat ? 'yes' : 'no'}`);
    if (warnings.length) {
      console.log(`- warnings: ${warnings.join(', ')}`);
    }
    process.exit(0);
  }

  console.log('SEED CHECK: NOT READY');
  console.log(`- missing: ${missing.join(', ')}`);
  if (warnings.length) {
    console.log(`- warnings: ${warnings.join(', ')}`);
  }
  process.exit(2);
}

main()
  .catch((err) => {
    console.error('SEED CHECK ERROR:', err.message || String(err));
    process.exit(1);
  })
  .finally(async () => {
    try {
      await mongoose.connection.close();
    } catch (err) {
      // ignore
    }
  });
