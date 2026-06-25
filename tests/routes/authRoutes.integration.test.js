const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'test_jwt_secret_key';
process.env.NODE_ENV = 'test';

// In-memory user store for mock database operations
const dbUsers = [];

// Helper to create a fake Mongoose Document-like object
function makeMockUserDoc(data) {
  const doc = {
    _id: data._id || 'mock-id-' + Math.random().toString(36).substr(2, 9),
    firstName: data.firstName || '',
    lastName: data.lastName || '',
    name: data.name || '',
    displayName: data.displayName || '',
    email: data.email || '',
    password: data.password || '',
    role: data.role || 'student',
    avatar: data.avatar || '',
    publicEnabled: data.publicEnabled || false,
    leaderboardOptIn: data.leaderboardOptIn || false,
    save: async function() {
      // Find the index in our in-memory store
      const idx = dbUsers.findIndex(u => u._id === this._id);
      if (idx !== -1) {
        dbUsers[idx] = { ...dbUsers[idx], ...this };
      }
      return this;
    }
  };
  return doc;
}

// Mock User Model before requiring routes
const userModelPath = require.resolve('../../models/User');
require.cache[userModelPath] = {
  id: userModelPath,
  filename: userModelPath,
  loaded: true,
  exports: {
    findOne: async (query) => {
      const email = query.email;
      const u = dbUsers.find(user => user.email === email);
      if (!u) return null;
      return makeMockUserDoc(u);
    },
    create: async (data) => {
      const doc = makeMockUserDoc(data);
      dbUsers.push(doc);
      return doc;
    },
    findById: async (id) => {
      const u = dbUsers.find(user => user._id === id);
      if (!u) return null;
      // return query-like methods
      return {
        ...makeMockUserDoc(u),
        select: function(fields) {
          return this;
        }
      };
    }
  }
};

const express = require('express');
const authRoutes = require('../../routes/authRoutes');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  return app;
}

function startServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((res) => server.close(res)),
      });
    });
  });
}

function postJson(url, body, token) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body || {}));
    const req = http.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, body: parsed, raw: text });
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function getJson(url, token) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, body: parsed, raw: text });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

// Clear state between tests
function clearDb() {
  dbUsers.length = 0;
}

test('Auth API Routes', async (t) => {
  const app = buildApp();
  const { baseUrl, close } = await startServer(app);

  t.after(async () => {
    await close();
  });

  await t.test('POST /register: successfully registers a new user', async () => {
    clearDb();
    const payload = {
      firstName: 'John',
      lastName: 'Doe',
      displayName: 'johndoe',
      email: 'john@student.ac.th',
      password: 'password123'
    };

    const res = await postJson(`${baseUrl}/api/auth/register`, payload);
    assert.equal(res.status, 201);
    assert.equal(res.body.message, 'สมัครสมาชิกสำเร็จ');
    assert.equal(res.body.user.email, 'john@student.ac.th');
    assert.equal(res.body.user.displayName, 'johndoe');

    // Confirm duplicate register fails
    const resDuplicate = await postJson(`${baseUrl}/api/auth/register`, payload);
    assert.equal(resDuplicate.status, 400);
    assert.equal(resDuplicate.body.message, 'อีเมลนี้ถูกใช้งานแล้ว');
  });

  await t.test('POST /login: successfully logs in and returns JWT token', async () => {
    clearDb();
    // Pre-create user with hashed password
    const hashedPassword = await bcrypt.hash('secret123', 10);
    dbUsers.push({
      _id: 'user-xyz',
      firstName: 'Jane',
      lastName: 'Doe',
      name: 'Jane Doe',
      displayName: 'janedoe',
      email: 'jane@student.ac.th',
      password: hashedPassword,
      role: 'student'
    });

    const payload = {
      email: 'jane@student.ac.th',
      password: 'secret123'
    };

    const res = await postJson(`${baseUrl}/api/auth/login`, payload);
    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'เข้าสู่ระบบสำเร็จ');
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, 'jane@student.ac.th');

    // Test with wrong password
    const resWrongPass = await postJson(`${baseUrl}/api/auth/login`, {
      email: 'jane@student.ac.th',
      password: 'wrongpassword'
    });
    assert.equal(resWrongPass.status, 400);
    assert.equal(resWrongPass.body.message, 'รหัสผ่านไม่ถูกต้อง');

    // Test with non-existent user
    const resNotFound = await postJson(`${baseUrl}/api/auth/login`, {
      email: 'nonexistent@student.ac.th',
      password: 'somepassword'
    });
    assert.equal(resNotFound.status, 404);
    assert.equal(resNotFound.body.message, 'ไม่พบผู้ใช้งานนี้');
  });

  await t.test('POST /sso-login: logs in automatically and registers new user if not exists', async () => {
    clearDb();

    // SSO login for new user
    const payload = { email: 'sso@student.ac.th' };
    const res = await postJson(`${baseUrl}/api/auth/sso-login`, payload);
    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'SSO เข้าสู่ระบบสำเร็จ');
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, 'sso@student.ac.th');
    assert.equal(res.body.user.role, 'student');

    // Verify user was indeed added to local database
    assert.equal(dbUsers.length, 1);
    assert.equal(dbUsers[0].email, 'sso@student.ac.th');

    // SSO login again for existing user
    const resExisting = await postJson(`${baseUrl}/api/auth/sso-login`, payload);
    assert.equal(resExisting.status, 200);
    assert.equal(resExisting.body.user.email, 'sso@student.ac.th');
    // Ensure no new user was created
    assert.equal(dbUsers.length, 1);
  });

  await t.test('GET /verify: validates token', async () => {
    const token = jwt.sign({ id: 'user-xyz', email: 'jane@student.ac.th' }, process.env.JWT_SECRET);
    const res = await getJson(`${baseUrl}/api/auth/verify`, token);
    assert.equal(res.status, 200);
    assert.equal(res.body.valid, true);
    assert.equal(res.body.user.email, 'jane@student.ac.th');

    // Invalid token
    const resInvalid = await getJson(`${baseUrl}/api/auth/verify`, 'bogus-token');
    assert.equal(resInvalid.status, 401);
    assert.equal(resInvalid.body.message, 'Token ไม่ถูกต้อง');
  });
});
