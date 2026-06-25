const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../28-main/.env.local') });
require('dotenv').config(); // Fallback to backend .env if needed

const rawApiBase = process.env.API_BASE || process.env.VITE_API_URL || 'http://localhost:5001';
const API_BASE = rawApiBase.replace(/\/$/, '').endsWith('/api')
  ? rawApiBase.replace(/\/$/, '')
  : `${rawApiBase.replace(/\/$/, '')}/api`;

const ACCOUNTS = {
  sarah: { email: 'sarah@student.ac.th', password: 'Student123!' },
  emily: { email: 'emily@student.ac.th', password: 'Student123!' },
};

function logPass(step, detail) {
  console.log(`PASS: ${step}${detail ? ` - ${detail}` : ''}`);
}

function logFail(step, detail) {
  console.error(`FAIL: ${step}${detail ? ` - ${detail}` : ''}`);
}

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (err) {
    body = { raw: text };
  }
  return { ok: res.ok, status: res.status, body };
}

async function login(label, creds) {
  const res = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(creds),
  });

  if (!res.ok || !res.body?.token || !res.body?.user?.id) {
    throw new Error(`${label} login failed (status ${res.status})`);
  }

  logPass(`${label} login`, `userId=${res.body.user.id}`);
  return {
    token: res.body.token,
    userId: res.body.user.id,
    user: res.body.user,
  };
}

function authHeaders(token) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function main() {
  console.log(`Running smoke test against: ${API_BASE}`);

  const sarah = await login('Sarah', ACCOUNTS.sarah);
  const emily = await login('Emily', ACCOUNTS.emily);

  // Flow A: dashboard edit -> members card visibility
  const flowAProfile = {
    displayName: 'Sarah E2E',
    position: 'Full-stack Student',
    bio: 'Updated by smoke test for community member visibility.',
    tools: ['React', 'Node.js', 'MongoDB'],
    location: 'Bangkok, TH',
    publicEnabled: true,
  };

  const flowAUpdate = await request('/auth/profile', {
    method: 'PUT',
    headers: authHeaders(sarah.token),
    body: JSON.stringify(flowAProfile),
  });
  if (!flowAUpdate.ok || !flowAUpdate.body?.user) {
    throw new Error(`Flow A profile update failed (status ${flowAUpdate.status})`);
  }
  logPass('Flow A profile update', 'publicEnabled=true');

  const flowAList = await request('/users/public-full');
  if (!flowAList.ok || !Array.isArray(flowAList.body?.data)) {
    throw new Error(`Flow A public members fetch failed (status ${flowAList.status})`);
  }

  const sarahInMembers = flowAList.body.data.find((u) => String(u.id || u._id) === String(sarah.userId));
  if (!sarahInMembers) {
    throw new Error('Flow A failed: Sarah not found in /users/public-full');
  }
  logPass('Flow A members visibility', `displayName=${sarahInMembers.displayName || sarahInMembers.name || 'n/a'}`);

  // Flow B: post -> edit -> comment
  const postMarker = `[smoke-e2e-post-${Date.now()}]`;
  const createPost = await request('/community', {
    method: 'POST',
    headers: authHeaders(sarah.token),
    body: JSON.stringify({
      title: `${postMarker} original`,
      body: `${postMarker} body`,
      isPublic: true,
      attachments: [],
    }),
  });
  if (!createPost.ok || !createPost.body?.post?._id) {
    throw new Error(`Flow B create post failed (status ${createPost.status})`);
  }
  const postId = createPost.body.post._id;
  logPass('Flow B create post', `postId=${postId}`);

  const editPost = await request(`/community/${postId}`, {
    method: 'PUT',
    headers: authHeaders(sarah.token),
    body: JSON.stringify({
      title: `${postMarker} edited`,
      body: `${postMarker} edited body`,
      isPublic: true,
      attachments: [],
    }),
  });
  if (!editPost.ok || !editPost.body?.post?._id) {
    throw new Error(`Flow B edit post failed (status ${editPost.status})`);
  }
  logPass('Flow B edit post', 'edited successfully');

  const commentText = `${postMarker} comment from Emily`;
  const commentPost = await request(`/community/${postId}/reply`, {
    method: 'POST',
    headers: authHeaders(emily.token),
    body: JSON.stringify({ text: commentText }),
  });
  if (!commentPost.ok || !commentPost.body?.comment?.text) {
    throw new Error(`Flow B comment failed (status ${commentPost.status})`);
  }
  if (String(commentPost.body.comment.text) !== commentText) {
    throw new Error('Flow B comment failed: response text mismatch');
  }
  logPass('Flow B comment', `commentId=${commentPost.body.comment._id || 'n/a'}`);

  // Flow C: one-sided chat
  const chatMarker = `[smoke-e2e-chat-${Date.now()}]`;
  const sendChat = await request(`/chats/${emily.userId}`, {
    method: 'POST',
    headers: authHeaders(sarah.token),
    body: JSON.stringify({ text: `${chatMarker} hi Emily from Sarah` }),
  });
  if (!sendChat.ok || !sendChat.body?.message?._id) {
    throw new Error(`Flow C send chat failed (status ${sendChat.status})`);
  }
  logPass('Flow C send chat', `messageId=${sendChat.body.message._id}`);

  const loadChat = await request(`/chats/${sarah.userId}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${emily.token}` },
  });
  if (!loadChat.ok || !Array.isArray(loadChat.body?.data)) {
    throw new Error(`Flow C load chat failed (status ${loadChat.status})`);
  }

  const hasMessage = loadChat.body.data.some((m) => String(m.text || '').includes(chatMarker));
  if (!hasMessage) {
    throw new Error('Flow C failed: Emily cannot see message from Sarah');
  }
  logPass('Flow C one-sided chat visibility', 'Emily can load Sarah message');

  console.log('\nSmoke E2E completed successfully.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logFail('Smoke E2E', err.message || String(err));
    process.exit(1);
  });
