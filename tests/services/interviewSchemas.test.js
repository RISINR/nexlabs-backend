const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// Stub Mongoose-using services don't matter here — we just inspect schema paths.
const InterviewAnswer = require('../../models/InterviewAnswer');
const InterviewReport = require('../../models/InterviewReport');
const InterviewSession = require('../../models/InterviewSession');
const InterviewQuestion = require('../../models/InterviewQuestion');
const InterviewActivityLog = require('../../models/InterviewActivityLog');

// Stub Gemini SDK for service import
const sdkPath = require.resolve('@google/generative-ai');
require.cache[sdkPath] = {
    id: sdkPath,
    filename: sdkPath,
    loaded: true,
    exports: { GoogleGenerativeAI: class { getGenerativeModel() { return { generateContent: () => Promise.reject(new Error('stub')) }; } } }
};
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-key';
delete require.cache[require.resolve('../../services/interviewAIService')];
const service = require('../../services/interviewAIService');

// ─── InterviewAnswer schema (HR-anchored v2) ──────────────────────────────

const V2_DIMENSIONS = ['substance', 'structure', 'communication', 'selfAwareness'];

test('InterviewAnswer.scores: has the 4 HR-anchored dimensions', () => {
    const paths = InterviewAnswer.schema.path('scores').schema.paths;
    const fields = Object.keys(paths).filter((f) => !f.startsWith('_'));
    for (const f of V2_DIMENSIONS) {
        assert.ok(fields.includes(f), `expected scores.${f} in schema, got ${fields.join(',')}`);
    }
    // No leftover pre-v2 fields
    ['confidence', 'pacing', 'relevance', 'professionalAccuracy'].forEach((legacy) => {
        assert.ok(!fields.includes(legacy), `Legacy field "${legacy}" still in InterviewAnswer.scores — please remove`);
    });
});

test('InterviewAnswer.diagnostics: WPM lives in diagnostics, NOT in scores', () => {
    // WPM was previously a score component (pacing). Per HR best-practice
    // (speed != competence) it's now diagnostic-only — guards against
    // accidental regression.
    const scoresPaths = InterviewAnswer.schema.path('scores').schema.paths;
    const scoreFields = Object.keys(scoresPaths).filter((f) => !f.startsWith('_'));
    assert.ok(!scoreFields.includes('pacing'), 'pacing must NOT be a score factor');

    const diagnosticsSchema = InterviewAnswer.schema.path('diagnostics').schema;
    assert.ok(diagnosticsSchema, 'InterviewAnswer must have a diagnostics sub-schema');
    const diagFields = Object.keys(diagnosticsSchema.paths).filter((f) => !f.startsWith('_'));
    assert.ok(diagFields.includes('wpm'), 'diagnostics must include wpm');
});

test('InterviewAnswer.probes: ProbeSchema present with required fields', () => {
    const probesArray = InterviewAnswer.schema.path('probes');
    assert.ok(probesArray, 'probes array must exist');
    const probeSchema = probesArray.schema;
    const fields = Object.keys(probeSchema.paths).filter((f) => !f.startsWith('_'));
    ['question', 'answer', 'reason'].forEach((expected) => {
        assert.ok(fields.includes(expected), `probes[].${expected} missing`);
    });
});

test('InterviewAnswer.rubricVersion defaults to v2', () => {
    const ans = new InterviewAnswer({
        sessionId: '507f1f77bcf86cd799439011',
        userId: '507f1f77bcf86cd799439012',
        questionId: 'q1',
        questionText: 'Tell me about yourself.',
    });
    assert.equal(ans.rubricVersion, 'v2');
});

test('InterviewAnswer: v3 category-aware optional fields are persisted', () => {
    const fields = Object.keys(InterviewAnswer.schema.paths);
    ['scoringProfile', 'scoreWeights', 'edgeCaseFlags', 'nextAction'].forEach((expected) => {
        assert.ok(fields.includes(expected), `${expected} missing`);
    });
});

test('InterviewAnswer.status: enum includes scored/pending/failed', () => {
    const enumValues = InterviewAnswer.schema.path('status').enumValues;
    ['scored', 'pending', 'failed'].forEach((v) => {
        assert.ok(enumValues.includes(v), `expected ${v} in status enum`);
    });
});

// ─── InterviewReport schema ───────────────────────────────────────────────

test('InterviewReport.categoryScores matches answer dimensions (regression guard)', () => {
    const paths = InterviewReport.schema.path('categoryScores').schema.paths;
    const fields = Object.keys(paths).filter((f) => !f.startsWith('_'));
    for (const f of V2_DIMENSIONS) {
        assert.ok(
            fields.includes(f),
            `InterviewReport.categoryScores.${f} missing — schema must mirror per-answer dimensions. Got: ${fields.join(',')}`
        );
    }
    // No leftover v1/legacy fields
    ['confidence', 'pacing', 'relevance', 'professionalAccuracy',
     'technicalKnowledge', 'problemSolving', 'teamwork'].forEach((legacy) => {
        assert.ok(!fields.includes(legacy), `Legacy field "${legacy}" still in InterviewReport — please remove`);
    });
});

// ─── Service ↔ schema consistency ─────────────────────────────────────────

test('generateFinalReport (no answers) returns category keys matching schema', async () => {
    const result = await service.generateFinalReport({
        session: { questions: [] },
        answers: []
    });
    const schemaKeys = Object.keys(InterviewReport.schema.path('categoryScores').schema.paths)
        .filter((f) => !f.startsWith('_'));
    const resultKeys = Object.keys(result.categoryScores);
    schemaKeys.forEach((k) => assert.ok(resultKeys.includes(k), `service must return categoryScores.${k}`));
});

// ─── InterviewSession ─────────────────────────────────────────────────────

test('InterviewSession.questions[].category enum present', () => {
    const subSchema = InterviewSession.schema.path('questions').schema;
    const enumValues = subSchema.path('category').enumValues;
    assert.ok(enumValues.includes('structured'));
    assert.ok(enumValues.includes('unstructured'));
});

test('InterviewSession.questions[] has category-aware metadata fields', () => {
    const subSchema = InterviewSession.schema.path('questions').schema;
    ['questionMode', 'evaluationMode', 'expectedSignals', 'strategicQuestionEligible'].forEach((field) => {
        assert.ok(subSchema.path(field), `questions[].${field} missing`);
    });
});

test('InterviewQuestion has category-aware metadata fields', () => {
    ['questionMode', 'evaluationMode', 'expectedSignals', 'strategicQuestionEligible'].forEach((field) => {
        assert.ok(InterviewQuestion.schema.path(field), `${field} missing`);
    });
});

// ─── Question pool error contract ─────────────────────────────────────────

test('InterviewActivityLog accepts admin text-answer source', () => {
    const sourcePath = InterviewActivityLog.schema.path('source');
    assert.ok(sourcePath.enumValues.includes('interview-admin-text-answer'));

    const log = new InterviewActivityLog({
        source: 'interview-admin-text-answer',
        status: 'scored',
        question: 'Synthetic admin test question',
        transcript: 'Synthetic admin answer',
    });
    assert.equal(log.validateSync(), undefined);
});

test('selectQuestionsForSession: uses synthetic fallback when DB pool is empty', async () => {
    // Stub the DB-backed interview question pool to always return empty.
    const original = InterviewQuestion.aggregate;
    InterviewQuestion.aggregate = async () => [];
    try {
        const questions = await service.selectQuestionsForSession({ jobTitle: 'Frontend Developer', count: 5 });
        assert.equal(questions.length, 5);
        assert.ok(questions.some((q) => q.questionMode === 'technical'));
        assert.ok(questions.some((q) => q.questionMode === 'behavioral_experience'));
        assert.ok(questions.some((q) => q.questionMode === 'growth_mindset'));
        assert.ok(questions.some((q) => q.strategicQuestionEligible));
    } finally {
        InterviewQuestion.aggregate = original;
    }
});

test('selectQuestionsForSession: requires jobTitle', async () => {
    await assert.rejects(
        () => service.selectQuestionsForSession({ count: 5 }),
        /jobTitle is required/
    );
});

function matchesQuestionDoc(doc, match = {}) {
    return Object.entries(match).every(([key, expected]) => {
        if (key === '$or' && Array.isArray(expected)) return expected.some((branch) => matchesQuestionDoc(doc, branch));
        if (key === '$and' && Array.isArray(expected)) return expected.every((branch) => matchesQuestionDoc(doc, branch));
        if (key === '_id' && expected && expected.$nin) return !expected.$nin.includes(doc._id);
        if (expected && expected.$exists !== undefined) return expected.$exists ? doc[key] !== undefined : doc[key] === undefined;
        if (expected && expected.$size !== undefined) return Array.isArray(doc[key]) && doc[key].length === expected.$size;
        if (expected && expected.$in) return expected.$in.includes(doc[key]);
        if (Array.isArray(doc[key])) return doc[key].includes(expected);
        return doc[key] === expected;
    });
}

test('selectQuestionsForSession: beginner uses shallow tiers and explicit strategic closing', async () => {
    const docs = [
        { _id: 'intro1', isActive: true, category: 'structured', focusArea: 'intro', tier: 'easy', text: 'Intro?', guidelines: [] },
        { _id: 'team1', isActive: true, category: 'structured', focusArea: 'teamwork', tier: 'easy', text: 'Teamwork?', guidelines: [] },
        { _id: 'beh1', isActive: true, category: 'structured', focusArea: 'behavioral', tier: 'easy', text: 'Behavior?', guidelines: [] },
        { _id: 'hard1', isActive: true, category: 'structured', focusArea: 'technical', tier: 'hard', text: 'Hard technical?', guidelines: [] },
    ];
    const original = InterviewQuestion.aggregate;
    InterviewQuestion.aggregate = async (pipeline) => {
        const match = pipeline.find((p) => p.$match)?.$match || {};
        const size = pipeline.find((p) => p.$sample)?.$sample?.size || docs.length;
        return docs.filter((d) => matchesQuestionDoc(d, match)).slice(0, size);
    };
    try {
        const questions = await service.selectQuestionsForSession({
            jobTitle: 'Backend Developer',
            count: 4,
            level: 'beginner',
            language: 'th',
        });
        assert.equal(questions.length, 4);
        assert.ok(questions.slice(0, -1).every((q) => q.difficultyTier !== 'hard'));
        assert.equal(questions[questions.length - 1].strategicQuestionEligible, true);
        assert.match(questions[questions.length - 1].question, /คำถามเชิงกลยุทธ์|ตำแหน่งนี้/);
    } finally {
        InterviewQuestion.aggregate = original;
    }
});

test('selectQuestionsForSession: professional reserves depth question plus strategic closing', async () => {
    const docs = [
        { _id: 'intro1', isActive: true, category: 'structured', focusArea: 'intro', tier: 'easy', text: 'Intro?', guidelines: [] },
        { _id: 'tech1', isActive: true, category: 'structured', focusArea: 'technical', tier: 'hard', text: 'Hard technical?', guidelines: [] },
        { _id: 'prob1', isActive: true, category: 'structured', focusArea: 'problemSolving', tier: 'hard', text: 'Hard problem?', guidelines: [] },
        { _id: 'vision1', isActive: true, category: 'structured', focusArea: 'vision', tier: 'hard', text: '90-day plan?', guidelines: [] },
        { _id: 'role1', isActive: true, category: 'unstructured', jobTitles: 'Backend Developer', focusArea: 'technical', tier: 'hard', text: 'Role technical?', guidelines: [] },
    ];
    const original = InterviewQuestion.aggregate;
    InterviewQuestion.aggregate = async (pipeline) => {
        const match = pipeline.find((p) => p.$match)?.$match || {};
        const size = pipeline.find((p) => p.$sample)?.$sample?.size || docs.length;
        return docs.filter((d) => matchesQuestionDoc(d, match)).slice(0, size);
    };
    try {
        const questions = await service.selectQuestionsForSession({
            jobTitle: 'Backend Developer',
            count: 6,
            level: 'professional',
            language: 'en',
        });
        assert.equal(questions.length, 6);
        assert.ok(questions.some((q) => q.difficultyTier === 'hard'));
        assert.ok(questions.some((q) => q.focusArea === 'vision' || q.questionMode === 'company_understanding'));
        assert.equal(questions[questions.length - 1].strategicQuestionEligible, true);
        assert.match(questions[questions.length - 1].question, /strategic questions/i);
    } finally {
        InterviewQuestion.aggregate = original;
    }
});
