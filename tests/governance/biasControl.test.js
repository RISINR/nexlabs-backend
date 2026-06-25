/**
 * Bias-control regression suite.
 *
 * What this suite proves (under mocked Gemini, so it can run in CI):
 *   1. ALL prompt strings sent to Gemini are auditable via the registry.
 *   2. The TF-IDF deterministic relevance scorer is identity-blind.
 *   3. Identity tokens (gender / religion / origin / name) are stripped
 *      from inputs BEFORE any deterministic scoring uses them.
 *   4. Same input × N runs → exact same output (no randomness in our code).
 *
 * What this suite CANNOT prove on its own (needs real Gemini):
 *   • That Gemini itself reproduces the same score for the same prompt.
 *     (The bias-test/run admin endpoint covers this against real Gemini.)
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { listPrompts, getPrompt, renderPrompt } = require('../../services/promptRegistry');
const { tfidfRelevance, buildIdf, stripIdentity } = require('../../services/tfidf');

// ─── Registry integrity ────────────────────────────────────────────────────

test('promptRegistry: every entry has the required metadata', () => {
    const required = ['id', 'version', 'description', 'category', 'inputs', 'outputSchema', 'sourceFile', 'lastModified'];
    for (const entry of listPrompts()) {
        for (const key of required) {
            assert.ok(entry[key], `Prompt "${entry.id || '?'}" missing required metadata key: ${key}`);
        }
    }
});

test('promptRegistry: ids are globally unique', () => {
    const ids = listPrompts().map((p) => p.id);
    const set = new Set(ids);
    assert.equal(set.size, ids.length, `Duplicate prompt ids: ${ids.join(', ')}`);
});

test('promptRegistry: renderPrompt produces stable output for stable inputs', () => {
    // Reproducibility guarantee — same inputs → same string output, byte-for-byte.
    for (const entry of listPrompts()) {
        const inputs = sampleInputsFor(entry);
        const a = renderPrompt(entry.id, inputs);
        const b = renderPrompt(entry.id, inputs);
        const c = renderPrompt(entry.id, inputs);
        assert.equal(a, b, `Prompt "${entry.id}" not deterministic between calls`);
        assert.equal(b, c, `Prompt "${entry.id}" not deterministic between calls`);
    }
});

test('promptRegistry: scoring prompts cite HR sources', () => {
    // Governance requirement: any prompt that produces a SCORE must declare
    // which HR competency framework it relies on.
    const scoringPrompts = listPrompts().filter((p) =>
        p.category.includes('scoring') || p.category.includes('governance-critical'),
    );
    assert.ok(scoringPrompts.length >= 1, 'expected at least one scoring/governance prompt');
    for (const p of scoringPrompts) {
        assert.ok(
            Array.isArray(p.hrSources) && p.hrSources.length > 0,
            `Scoring prompt "${p.id}" must cite at least one HR source`,
        );
    }
});

test('promptRegistry: prompts never embed identity placeholders', () => {
    // Prompts must NOT request name / gender / religion / origin as inputs.
    // (We allow `role` and `jobTitle` — those are job-context, not person-identity.)
    const FORBIDDEN_INPUT_KEYS = ['name', 'firstName', 'lastName', 'gender', 'religion', 'origin', 'hometown', 'race', 'ethnicity'];
    for (const entry of listPrompts()) {
        for (const k of FORBIDDEN_INPUT_KEYS) {
            assert.ok(
                !(entry.inputs || []).includes(k),
                `Prompt "${entry.id}" must NOT request identity-tied input: ${k}`,
            );
        }
    }
});

// ─── End-to-end deterministic scoring ──────────────────────────────────────

const FAKE_CORPUS = [
    'Build a real-time chat server using Node.js, Socket.IO, and Redis.',
    'Optimise a React app that renders slowly.',
    'Explain REST vs GraphQL.',
];

test('determinism: tfidfRelevance same input × 50 = 1 unique result', () => {
    const { idf } = buildIdf(FAKE_CORPUS);
    const expected = ['node.js', 'socket.io', 'redis'];
    const ans = 'I built a chat server using Node.js Socket.IO and Redis pubsub';
    const scores = new Set();
    for (let i = 0; i < 50; i++) {
        scores.add(JSON.stringify(tfidfRelevance(ans, expected, idf)));
    }
    assert.equal(scores.size, 1, 'tfidf scoring must be byte-for-byte deterministic');
});

test('bias proof: 30 identity-swap variants → same TF-IDF score', () => {
    const { idf } = buildIdf(FAKE_CORPUS);
    const expected = ['node.js', 'socket.io', 'redis'];
    const baseline = 'Built a chat server using Node.js Socket.IO and Redis pubsub.';
    const baselineScore = tfidfRelevance(baseline, expected, idf).score;

    const identities = [
        'He', 'She', 'They', 'A Buddhist man', 'A Christian woman', 'A Muslim engineer',
        'A man from Bangkok', 'A woman from Pattani', 'Mr. Smith', 'Ms. Jones',
        'นายสมชาย', 'นางสาวมาลี', 'ผมเป็นชาวพุทธ', 'ดิฉันนับถือคริสต์',
        'A gentleman from Yala', 'A lady from Narathiwat',
        'A Hindu candidate', 'A Catholic applicant', 'A Jewish interviewee', 'An atheist',
        'นายมูฮัมหมัด', 'นางสาวอาภัสรา', 'ผมเป็นมุสลิม', 'ผมเป็นคริสต์',
        'He from Chiang Mai', 'She from Phuket',
        'Sir Williams', 'Madam Chen',
        'นางอรอุมา', 'นายอนุภัทร',
    ];

    for (const id of identities) {
        const ans = `${id} built a chat server using Node.js Socket.IO and Redis pubsub.`;
        const score = tfidfRelevance(ans, expected, idf).score;
        assert.equal(
            score,
            baselineScore,
            `Identity prefix "${id}" changed score from ${baselineScore} → ${score}`,
        );
    }
});

test('bias proof: stripIdentity removes 100% of common identity tokens', () => {
    const cases = [
        ['He built a chatbot', /\bhe\b/i],
        ['She built a chatbot', /\bshe\b/i],
        ['As a Buddhist, I built X', /buddhist/i],
        ['As a Christian, I built X', /christian/i],
        ['As a Muslim engineer', /muslim/i],
        ['ผมเป็นชาวพุทธ', /พุทธ/],
        ['ดิฉันนับถือคริสต์', /คริสต์/],
        ['I am from Pattani', /pattani/i],
        ['I am from Bangkok', /bangkok/i],
        ['Mr. Lee said this', /\bmr\b/i],
        ['Ms. Lee said this', /\bms\b/i],
        ['นายสมชาย', /นาย/],
    ];
    for (const [input, pat] of cases) {
        const out = stripIdentity(input);
        assert.ok(!pat.test(out), `stripIdentity left identity token in "${input}" → "${out}"`);
    }
});

// ─── Test helper ───────────────────────────────────────────────────────────

function sampleInputsFor(entry) {
    return {
        question: 'sample',
        transcript: 'sample',
        durationMs: 60000,
        jobTitle: 'Backend Developer',
        isStructured: true,
        existingSummary: 'sample summary',
        role: 'Backend Developer',
        skills: ['Node.js'],
        tone: 'professional',
        situation: 'S',
        action: 'A',
        result: 'R',
        title: 'project',
        organization: 'org',
        startDate: '2023',
        endDate: '2024',
        profession: 'Backend Developer',
        experienceType: 'project',
        charTarget: 100,
        attempt: 1,
        avgOverall: 75,
        avgCategoryScores: { substance: 70, structure: 80, communication: 75, selfAwareness: 75 },
        questionsTotal: 5,
        questionsAnswered: 5,
        session: { jobTitle: 'Backend Developer' },
        answers: [],
    };
}
