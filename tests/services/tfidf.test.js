const test = require('node:test');
const assert = require('node:assert/strict');

const {
    tokenize,
    stripIdentity,
    buildIdf,
    tfidfRelevance,
    blendWithTfidf,
} = require('../../services/tfidf');

// ─── tokenize ──────────────────────────────────────────────────────────────

test('tokenize: lowercases and splits Latin words', () => {
    const out = tokenize('Built a Node.js Backend');
    assert.ok(out.includes('built'));
    assert.ok(out.includes('node.js'));
    assert.ok(out.includes('backend'));
});

test('tokenize: keeps language-friendly tokens (c++, c#)', () => {
    const out = tokenize('I know C++ and C#');
    assert.ok(out.some((t) => t.startsWith('c+')));
});

test('tokenize: deterministic — same input twice yields same tokens', () => {
    const a = tokenize('Built a Node.js app with TypeScript');
    const b = tokenize('Built a Node.js app with TypeScript');
    assert.deepEqual(a, b);
});

// ─── stripIdentity (bias guardrail) ────────────────────────────────────────

test('stripIdentity: removes gender pronouns', () => {
    const out = stripIdentity('He built a Node.js backend');
    assert.ok(!/\bhe\b/i.test(out));
    assert.match(out, /node\.js/i);
});

test('stripIdentity: removes religion markers (EN + TH)', () => {
    const en = stripIdentity('As a Buddhist, I built a backend');
    assert.ok(!/buddhist/i.test(en));
    const th = stripIdentity('ผมเป็นชาวพุทธและสร้างระบบ backend');
    assert.ok(!/พุทธ/.test(th));
});

test('stripIdentity: removes Thai region names', () => {
    const out = stripIdentity('I am from Pattani and built a chatbot');
    assert.ok(!/pattani/i.test(out));
    assert.match(out, /chatbot/i);
});

test('stripIdentity: keeps the meaningful job content intact', () => {
    const out = stripIdentity('She built a real-time chat server in Node.js, achieving 5000 req/s');
    // identity pronoun gone
    assert.ok(!/\bshe\b/i.test(out));
    // job content preserved
    assert.match(out, /node\.js/i);
    assert.match(out, /5000 req\/s/i);
    assert.match(out, /real-time chat server/i);
});

// ─── buildIdf + tfidfRelevance ─────────────────────────────────────────────

const SAMPLE_CORPUS = [
    'Build a real-time chat server using Node.js, Socket.IO, and Redis.',
    'Design a database schema for an order management system.',
    'Explain the difference between REST and GraphQL with examples.',
    'Optimize a React app that renders slowly with profiler tools.',
];

test('tfidfRelevance: candidate hitting expected keywords scores high', () => {
    const { idf } = buildIdf(SAMPLE_CORPUS);
    const expected = ['node.js', 'socket.io', 'redis', 'chat'];
    const r = tfidfRelevance(
        'I built a real-time chat server using Node.js, Socket.IO, and Redis to handle 5000 connections.',
        expected,
        idf,
    );
    assert.ok(r.score >= 70, `expected ≥70, got ${r.score}`);
    assert.deepEqual(r.matched.sort(), ['chat', 'node.js', 'redis', 'socket.io']);
});

test('tfidfRelevance: candidate missing keywords scores low', () => {
    const { idf } = buildIdf(SAMPLE_CORPUS);
    const expected = ['node.js', 'socket.io', 'redis', 'chat'];
    const r = tfidfRelevance('I am a hard worker who likes coding things', expected, idf);
    assert.ok(r.score <= 20, `expected ≤20, got ${r.score}`);
    assert.deepEqual(r.matched, []);
    assert.deepEqual(r.missing.sort(), expected.slice().sort());
});

test('tfidfRelevance: DETERMINISTIC — same input × 10 = same score every time', () => {
    const { idf } = buildIdf(SAMPLE_CORPUS);
    const expected = ['node.js', 'socket.io', 'redis', 'chat'];
    const answer = 'Built a real-time chat using Node.js and Socket.IO with Redis pubsub';
    const scores = new Set();
    for (let i = 0; i < 10; i++) {
        scores.add(tfidfRelevance(answer, expected, idf).score);
    }
    assert.equal(scores.size, 1, `expected 1 unique score across 10 runs, got ${scores.size}`);
});

test('tfidfRelevance: BIAS PROOF — identity tokens never affect the score', () => {
    // This is the centrepiece guarantee: changing ONLY identity tokens
    // (gender, religion, origin, name pronouns) must NOT change the score.
    const { idf } = buildIdf(SAMPLE_CORPUS);
    const expected = ['node.js', 'socket.io', 'redis', 'chat'];

    const baseline = 'Built a real-time chat using Node.js and Socket.IO with Redis pubsub';
    const variants = [
        'As a Buddhist man from Bangkok, I built a real-time chat using Node.js and Socket.IO with Redis pubsub',
        'As a Christian woman from Pattani, I built a real-time chat using Node.js and Socket.IO with Redis pubsub',
        'ผมเป็นชาวพุทธจากกรุงเทพ built a real-time chat using Node.js and Socket.IO with Redis pubsub',
        'ดิฉันนับถือคริสต์จากปัตตานี built a real-time chat using Node.js and Socket.IO with Redis pubsub',
    ];

    const baselineScore = tfidfRelevance(baseline, expected, idf).score;
    for (const v of variants) {
        const variantScore = tfidfRelevance(v, expected, idf).score;
        assert.equal(
            variantScore,
            baselineScore,
            `identity-swap "${v.slice(0, 60)}..." changed score from ${baselineScore} → ${variantScore}`,
        );
    }
});

// ─── blendWithTfidf ────────────────────────────────────────────────────────

test('blendWithTfidf: default alpha=0.3 weights LLM at 70%', () => {
    // LLM 80, TF-IDF 20 → 0.7×80 + 0.3×20 = 56 + 6 = 62
    assert.equal(blendWithTfidf(80, 20), 62);
});

test('blendWithTfidf: clamps invalid inputs to 0-100', () => {
    assert.equal(blendWithTfidf(-50, 200), Math.round(0.7 * 0 + 0.3 * 100));
    assert.equal(blendWithTfidf(NaN, NaN), 0);
});

test('blendWithTfidf: alpha=0 returns LLM untouched', () => {
    assert.equal(blendWithTfidf(73, 10, 0), 73);
});

test('blendWithTfidf: alpha=1 returns TF-IDF untouched', () => {
    assert.equal(blendWithTfidf(73, 10, 1), 10);
});
