const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// We don't load Gemini SDK in tests — we only exercise the deterministic helpers
// (countWords, calculateWpm, pacingScoreFromWpm, etc.) and the DB question-selector
// is exercised via integration in a separate suite when Mongo is available.

// Stub the GoogleGenerativeAI module BEFORE requiring the service so getModel()
// doesn't try to call the real API in tests that touch analyzeAudioAnswer fallback.
const sdkPath = require.resolve('@google/generative-ai');
require.cache[sdkPath] = {
    id: sdkPath,
    filename: sdkPath,
    loaded: true,
    exports: {
        GoogleGenerativeAI: class {
            getGenerativeModel() {
                return {
                    async generateContent() {
                        throw new Error('Stubbed Gemini — should not be called in unit tests');
                    }
                };
            }
        }
    }
};

// Force GEMINI_API_KEY so getModel() doesn't error on the env check
process.env.GEMINI_API_KEY = 'test-key';

delete require.cache[require.resolve('../../services/interviewAIService')];
const service = require('../../services/interviewAIService');
const { _internal } = service;

// ─── countWords ────────────────────────────────────────────────────────────

test('countWords: empty input', () => {
    assert.equal(_internal.countWords(''), 0);
    assert.equal(_internal.countWords(null), 0);
});

test('countWords: latin words split by whitespace', () => {
    assert.equal(_internal.countWords('hello world this is a test'), 6);
});

test('countWords: thai approximation (~3 chars per word)', () => {
    // 9 Thai chars ≈ 3 words
    const text = 'สวัสดีครับ'; // 10 thai chars → ~3 words
    const result = _internal.countWords(text);
    assert.ok(result >= 2 && result <= 4, `expected 2-4, got ${result}`);
});

test('countWords: mixed thai + english', () => {
    const result = _internal.countWords('สวัสดี hello world');
    assert.ok(result >= 3, `expected at least 3, got ${result}`);
});

// ─── calculateWpm ──────────────────────────────────────────────────────────

test('calculateWpm: zero duration returns 0', () => {
    assert.equal(_internal.calculateWpm(50, 0), 0);
    assert.equal(_internal.calculateWpm(50, -100), 0);
});

test('calculateWpm: 60 words in 60s = 60 wpm', () => {
    assert.equal(_internal.calculateWpm(60, 60_000), 60);
});

test('calculateWpm: 150 words in 90s = 100 wpm', () => {
    assert.equal(_internal.calculateWpm(150, 90_000), 100);
});

// ─── pacingScoreFromWpm ────────────────────────────────────────────────────

test('pacingScoreFromWpm: ideal range (110-160) = 100', () => {
    assert.equal(_internal.pacingScoreFromWpm(110), 100);
    assert.equal(_internal.pacingScoreFromWpm(135), 100);
    assert.equal(_internal.pacingScoreFromWpm(160), 100);
});

test('pacingScoreFromWpm: too slow → reduced score', () => {
    const score = _internal.pacingScoreFromWpm(80);
    assert.ok(score < 100 && score >= 20, `got ${score}`);
});

test('pacingScoreFromWpm: too fast → reduced score', () => {
    const score = _internal.pacingScoreFromWpm(220);
    assert.ok(score < 100 && score >= 20, `got ${score}`);
});

test('pacingScoreFromWpm: zero wpm = 0', () => {
    assert.equal(_internal.pacingScoreFromWpm(0), 0);
});

// ─── countFillerWords ──────────────────────────────────────────────────────

test('countFillerWords: detects Thai fillers', () => {
    // Use "uh" + Thai filler that doesn't overlap with surrounding words
    const result = _internal.countFillerWords('uh เอ่อ ขอเริ่มก่อน เอ่อ มันคือว่า');
    assert.ok(result >= 2, `expected at least 2, got ${result}`);
});

test('countFillerWords: detects english fillers', () => {
    assert.ok(_internal.countFillerWords('um yes uh I think') >= 2);
});

test('countFillerWords: zero on clean text', () => {
    assert.equal(_internal.countFillerWords('คำตอบที่ชัดเจน'), 0);
});

// ─── clampScore ────────────────────────────────────────────────────────────

test('clampScore: clamps to [0,100]', () => {
    assert.equal(_internal.clampScore(-5), 0);
    assert.equal(_internal.clampScore(50.6), 51);
    assert.equal(_internal.clampScore(150), 100);
    assert.equal(_internal.clampScore(NaN), 0);
});

// ─── extractJsonFromResponse ───────────────────────────────────────────────

test('extractJsonFromResponse: parses raw JSON', () => {
    const result = _internal.extractJsonFromResponse('{"a": 1, "b": "x"}');
    assert.deepEqual(result, { a: 1, b: 'x' });
});

test('extractJsonFromResponse: parses JSON inside markdown fence', () => {
    const result = _internal.extractJsonFromResponse('```json\n{"score": 90}\n```');
    assert.deepEqual(result, { score: 90 });
});

test('extractJsonFromResponse: returns raw on bad input', () => {
    const result = _internal.extractJsonFromResponse('not-json text');
    assert.equal(result.raw, 'not-json text');
});

// ─── Service surface ──────────────────────────────────────────────────────

test('module exports: required functions present', () => {
    assert.equal(typeof service.selectQuestionsForSession, 'function');
    assert.equal(typeof service.analyzeAudioAnswer, 'function');
    assert.equal(typeof service.generateAutoAnswerTranscript, 'function');
    assert.equal(typeof service.generateFinalReport, 'function');
});

test('generateAutoAnswerTranscript: falls back to a non-empty transcript when Gemini fails', async () => {
    const transcript = await service.generateAutoAnswerTranscript({
        question: 'Why are you interested in this company?',
        jobTitle: 'Frontend Developer',
        language: 'en',
        quality: 'strong',
        questionMode: 'company_understanding',
        expectedSignals: ['role motivation', 'business understanding'],
    });

    assert.equal(typeof transcript, 'string');
    assert.ok(transcript.length > 40);
    assert.match(transcript.toLowerCase(), /role|company|team|impact/);
});

test('fallback auto answer: intro question mentions background and role', () => {
    const transcript = _internal.buildFallbackAutoAnswerTranscript({
        question: 'แนะนำตัวสั้น ๆ ภูมิหลัง การศึกษา และเหตุผลที่สนใจตำแหน่งนี้',
        jobTitle: 'Frontend Developer',
        language: 'th',
        quality: 'strong',
        questionMode: 'company_understanding',
    });
    assert.match(transcript, /พื้นฐาน|การศึกษา|เรียน|โปรเจกต์/u);
    assert.match(transcript, /Frontend|ตำแหน่ง/u);
});

test('analyzeAudioAnswer: rejects empty buffer (no AI call)', async () => {
    const result = await service.analyzeAudioAnswer({
        audioBuffer: Buffer.alloc(0),
        mimeType: 'audio/webm',
        durationMs: 0,
        question: 'Hi'
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.overallScore, 0);
});

test('analyzeAudioAnswer: rejects missing question', async () => {
    const result = await service.analyzeAudioAnswer({
        audioBuffer: Buffer.from('xx'),
        mimeType: 'audio/webm',
        durationMs: 5000,
        question: ''
    });
    assert.equal(result.status, 'failed');
});

test('v3 question profile: technical maps to keyword depth', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'technical' });
    assert.equal(profile.questionMode, 'technical');
    assert.equal(profile.evaluationMode, 'keyword_depth');
    assert.ok(profile.expectedSignals.includes('core concepts'));
});

test('v3 edge cases: gibberish gets deterministic zero', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'behavioral_experience' });
    const result = _internal.edgeCaseOverride('aaaaaaaaaaaaaaaa', profile);
    assert.equal(result.overallScore, 0);
    assert.ok(result.flags.includes('gibberish'));
});

test('v3 edge cases: normal Thai answer is not flagged as gibberish', () => {
    const profile = _internal.buildQuestionProfile({
        questionMode: 'company_understanding',
        question: 'แนะนำตัวสั้น ๆ ภูมิหลัง การศึกษา และเหตุผลที่สนใจตำแหน่งนี้',
        expectedSignals: ['role motivation', 'background', 'education'],
    });
    const flags = _internal.detectEdgeCases(
        'ผมมีพื้นฐานด้าน Frontend Development และการพัฒนาเว็บแอปที่เน้นประสบการณ์ผู้ใช้ครับ ระหว่างเรียนและทำโปรเจกต์ ผมได้ฝึกใช้ React TypeScript และการเชื่อมต่อ API สิ่งที่ทำให้ผมสนใจตำแหน่งนี้คือโอกาสในการนำทักษะเทคนิคไปสร้าง impact กับผู้ใช้จริง',
        profile
    );
    assert.ok(!flags.includes('gibberish'), `unexpected flags: ${flags.join(',')}`);
});

test('v3 edge cases: normal English answer is not flagged as gibberish', () => {
    const profile = _internal.buildQuestionProfile({
        questionMode: 'behavioral_experience',
        question: 'Tell me about a project you are proud of and the result.',
        expectedSignals: ['situation', 'task', 'action', 'measurable result'],
    });
    const flags = _internal.detectEdgeCases(
        'In my capstone project I built the dashboard part using React. I coordinated with the backend team, fixed UI bugs, and made the page easier to use. We finished on time, but I did not measure the result with numbers.',
        profile
    );
    assert.ok(!flags.includes('gibberish'), `unexpected flags: ${flags.join(',')}`);
});

test('v3 edge cases: unknown technical answer is flagged as core skill', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'technical' });
    const flags = _internal.detectEdgeCases('I do not know, but I am willing to learn.', profile);
    assert.ok(flags.includes('unknown_core_skill'));
});

test('v3 edge cases: off-topic intro answer gets deterministic zero', () => {
    const profile = _internal.buildQuestionProfile({
        questionMode: 'technical',
        question: 'Explain ACID properties and transaction isolation in a database.',
        expectedSignals: ['ACID', 'transaction', 'isolation'],
    });
    const result = _internal.edgeCaseOverride('สวัสดีครับ ผมชื่อพงศกร ยินดีที่ได้คุยครับ', profile);
    assert.equal(result.overallScore, 0);
    assert.ok(result.flags.includes('no_answer_to_question'));
});

test('v3 edge cases: unknown non-technical answer is not core skill zero', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'growth_mindset' });
    const flags = _internal.detectEdgeCases('I do not know yet, but I am ready to learn from feedback.', profile);
    assert.ok(flags.includes('unknown_non_core'));
    assert.ok(!flags.includes('unknown_core_skill'));
});

test('v3 probe state: third probe pulls back', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'behavioral_experience' });
    const state = _internal.buildProbeState(
        { shouldProbe: true, question: 'Can you add the result?', missing: 'concrete_result' },
        profile,
        ['no_measurable_impact'],
        2
    );
    assert.equal(state.nextAction, 'turn_back');
    assert.equal(state.probe.shouldProbe, false);
});

test('v3 weighted score ignores WPM and uses canonical weights', () => {
    const result = _internal.weightedOverall({
        quality: 80,
        communication: 60,
        personality: 50,
        strategicQuestioning: 0,
    });
    assert.equal(result, 60);
});

test('v3 score caps: weak technical core caps an otherwise polished answer', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'technical' });
    const modeAssessment = _internal.modeSpecificAssessment(profile, 'I communicate clearly and I am ready to learn from feedback.', []);
    const result = _internal.applyQuestionCriticalScoring({
        scores: { substance: 80, structure: 80, communication: 90, selfAwareness: 90 },
        scoringProfile: { quality: 22, communication: 90, personality: 90, strategicQuestioning: 0 },
    }, [], profile, modeAssessment);

    assert.equal(result.overallScore <= 35, true);
    assert.ok(result.capsApplied.some((c) => c.rule === 'technical_core_missing'));
    assert.equal(result.coreMetricStatus.coreMetric, 'quality');
});

test('v3 score caps: behavioral answer without measurable result is capped at 70', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'behavioral_experience' });
    const flags = ['no_measurable_impact'];
    const modeAssessment = _internal.modeSpecificAssessment(profile, 'I handled a difficult project by coordinating the team and communicating clearly.', flags);
    const result = _internal.applyQuestionCriticalScoring({
        scores: { substance: 85, structure: 85, communication: 85, selfAwareness: 85 },
        scoringProfile: { quality: 85, communication: 85, personality: 85, strategicQuestioning: 0 },
    }, flags, profile, modeAssessment);

    assert.equal(result.overallScore <= 70, true);
    assert.ok(result.capsApplied.some((c) => c.rule === 'behavioral_missing_result'));
});

test('conservative scoring caps generic high scores below 80', () => {
    const profile = _internal.buildQuestionProfile({ questionMode: 'behavioral_experience' });
    const transcript = 'I usually work hard with the team and try my best.';
    const flags = _internal.detectEdgeCases(transcript, profile);
    const modeAssessment = _internal.modeSpecificAssessment(profile, transcript, flags);
    const standard = _internal.applyQuestionCriticalScoring({
        scores: { substance: 90, structure: 90, communication: 90, selfAwareness: 90 },
        scoringProfile: { quality: 90, communication: 90, personality: 90, strategicQuestioning: 0 },
    }, flags, profile, modeAssessment);
    const conservative = _internal.applyConservativeScoring(standard, flags, profile, modeAssessment, transcript);

    assert.equal(conservative.overallScore < 80, true);
    assert.ok(conservative.capsApplied.some((c) => c.rule === 'conservative_no_80_without_evidence' || c.rule === 'conservative_generic_answer'));
});

test('scoring style normalizer defaults to conservative', () => {
    assert.equal(_internal.normalizeScoringStyle('standard'), 'standard');
    assert.equal(_internal.normalizeScoringStyle('anything-else'), 'conservative');
    assert.equal(_internal.normalizeScoringStyle(undefined), 'conservative');
});

test('v3 user-facing sanitizer removes internal STAR/probe wording', () => {
    const text = _internal.sanitizeUserFacingInterviewCopy('Use STAR Method and answer the probe clearly.', 'en');
    assert.equal(/STAR|probe/i.test(text), false);
});

test('generateFinalReport: returns minimal report when no answers', async () => {
    const result = await service.generateFinalReport({
        session: { questions: [{ id: '1' }, { id: '2' }] },
        answers: []
    });
    assert.equal(result.overallScore, 0);
    assert.equal(result.questionsAnswered, 0);
    assert.equal(result.questionsTotal, 2);
});

test('generateFinalReport: averages HR-anchored category scores when AI fails', async () => {
    // AI is stubbed to throw → fallback path uses our deterministic average
    const result = await service.generateFinalReport({
        session: { questions: [{}, {}, {}] },
        answers: [
            {
                questionText: 'Q1',
                overallScore: 70,
                scores: { substance: 60, structure: 80, communication: 70, selfAwareness: 70 }
            },
            {
                questionText: 'Q2',
                overallScore: 80,
                scores: { substance: 80, structure: 80, communication: 80, selfAwareness: 80 }
            }
        ]
    });
    assert.equal(result.questionsAnswered, 2);
    assert.equal(result.questionsTotal, 3);
    assert.equal(result.overallScore, 75); // (70+80)/2
    assert.equal(result.categoryScores.substance, 70);     // (60+80)/2
    assert.equal(result.categoryScores.structure, 80);     // (80+80)/2
    assert.equal(result.categoryScores.communication, 75); // (70+80)/2
    assert.equal(result.categoryScores.selfAwareness, 75); // (70+80)/2
});
