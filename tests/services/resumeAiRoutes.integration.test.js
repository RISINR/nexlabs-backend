// End-to-end test for /api/resume-ai/improve-experience using a stubbed Gemini SDK
// and a real HTTP listener. Verifies: auth → route → service → response shape.
//
// Mongo is NOT touched (only the ai routes are exercised, which don't query DB
// for /improve-experience). startServer() returns a baseUrl + close() callback.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');

// ─── Stub @google/generative-ai BEFORE express app loads its routes ───────
const fakeGemini = {
  responses: [],
  prompts: [],
};
function queueResponses(...texts) {
  fakeGemini.responses = [...texts];
  fakeGemini.prompts = [];
}

const sdkPath = require.resolve('@google/generative-ai');
require.cache[sdkPath] = {
  id: sdkPath,
  filename: sdkPath,
  loaded: true,
  exports: {
    GoogleGenerativeAI: class {
      getGenerativeModel() {
        return {
          async generateContent({ contents }) {
            fakeGemini.prompts.push(contents?.[0]?.parts?.[0]?.text || '');
            if (fakeGemini.responses.length === 0) {
              throw new Error('Gemini stub: no response queued');
            }
            const next = fakeGemini.responses.shift();
            if (next instanceof Error) throw next;
            return { response: { text: () => next } };
          },
        };
      }
    },
  },
};

process.env.GEMINI_API_KEY = 'test-key';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret_for_integration';
process.env.NODE_ENV = 'test';

// ─── Build a minimal express app that mounts only the resume-ai routes ────
// We avoid index.js because it tries to connect to Mongo at startup.
const express = require('express');
const { requireAuth } = require('../../middleware/auth');

// resumeAiRoutes references UserLog and JobDescription models which talk to Mongo
// when their methods are called. The /improve-experience endpoint only calls
// UserLog.create (audit log), so we stub the model BEFORE requiring the route.
const userLogPath = require.resolve('../../models/UserLog');
require.cache[userLogPath] = {
  id: userLogPath,
  filename: userLogPath,
  loaded: true,
  exports: {
    create: async () => ({}),
  },
};
const jobDescriptionPath = require.resolve('../../models/JobDescription');
require.cache[jobDescriptionPath] = {
  id: jobDescriptionPath,
  filename: jobDescriptionPath,
  loaded: true,
  exports: {
    find: () => ({ select: () => ({ lean: async () => [] }) }),
  },
};

// Reset cached service so it picks up the stubbed Gemini SDK
delete require.cache[require.resolve('../../services/resumeAIService')];
delete require.cache[require.resolve('../../routes/resumeAiRoutes')];
const resumeAiRoutes = require('../../routes/resumeAiRoutes');

function buildApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use(
    '/api/resume-ai',
    requireAuth,
    (req, _res, next) => { req.user = { id: req.userId }; next(); },
    resumeAiRoutes,
  );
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
    const data = Buffer.from(JSON.stringify(body));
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
        try { parsed = JSON.parse(text); } catch { /* keep null */ }
        resolve({ status: res.statusCode, body: parsed, raw: text });
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

const validToken = () => jwt.sign({ id: '507f1f77bcf86cd799439011' }, process.env.JWT_SECRET, { expiresIn: '1h' });

const SAMPLE_REQUEST = {
  experience: {
    title: 'AI Chatbot',
    role: 'Team Lead',
    organization: 'Tech Lab',
    startDate: '2023',
    endDate: '2024',
    situation: 'I built a chatbot',
    action: 'I coded it in python',
    result: 'It works fine',
  },
  profession: 'Backend Developer',
  experienceType: 'project',
  tone: 'professional',
  wordLimit: 'balanced',
};

// ─── Tests ────────────────────────────────────────────────────────────────

test('POST /improve-experience: rejects without auth token (401)', async () => {
  const app = buildApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await postJson(`${baseUrl}/api/resume-ai/improve-experience`, SAMPLE_REQUEST, null);
    assert.equal(res.status, 401);
    assert.match(res.body?.message || '', /not authenticated/i);
  } finally {
    await close();
  }
});

test('POST /improve-experience: returns 200 + improved STAR on happy path', async () => {
  queueResponses(JSON.stringify({
    situation: 'Identified a recurring support workload requiring an automated assistant.',
    action: 'Architected and shipped a Python NLP chatbot integrated into the support workflow.',
    result: 'Cut average response time by 38% and freed 15 engineering hours each week.',
  }));

  const app = buildApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await postJson(`${baseUrl}/api/resume-ai/improve-experience`, SAMPLE_REQUEST, validToken());
    assert.equal(res.status, 200);
    assert.equal(res.body?.success, true);
    const improved = res.body?.improvedExperience;
    assert.ok(improved, 'improvedExperience should be present');
    assert.match(improved.situation, /Identified a recurring/);
    assert.match(improved.action,    /Architected and shipped/);
    assert.match(improved.result,    /Cut average response/);
    assert.equal(improved._meta?.fieldStatus?.situation, 'ai');
  } finally {
    await close();
  }
});

test('POST /improve-experience: returns 500 with clear message when AI echoes user input', async () => {
  const echo = JSON.stringify({
    situation: SAMPLE_REQUEST.experience.situation,
    action:    SAMPLE_REQUEST.experience.action,
    result:    SAMPLE_REQUEST.experience.result,
  });
  queueResponses(echo, echo);

  const app = buildApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await postJson(`${baseUrl}/api/resume-ai/improve-experience`, SAMPLE_REQUEST, validToken());
    assert.equal(res.status, 500);
    assert.match(res.body?.error || '', /could not improve|same content/i);
  } finally {
    await close();
  }
});

test('POST /improve-experience: response is wrapped via the route (success: true) — required by frontend', async () => {
  // The frontend reads `data.improvedExperience`; verify the route wraps the
  // service output rather than returning it directly.
  queueResponses(JSON.stringify({
    situation: 'Scoped the problem.',
    action:    'Built the solution.',
    result:    'Shipped it.',
  }));

  const app = buildApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await postJson(`${baseUrl}/api/resume-ai/improve-experience`, SAMPLE_REQUEST, validToken());
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ['improvedExperience', 'success'].sort());
  } finally {
    await close();
  }
});

test('POST /improve-experience: rejects when experience is missing', async () => {
  const app = buildApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await postJson(`${baseUrl}/api/resume-ai/improve-experience`, { profession: 'X' }, validToken());
    assert.equal(res.status, 400);
    assert.match(res.body?.error || '', /experience/i);
  } finally {
    await close();
  }
});
