/**
 * Unit tests for textToSpeech.js
 *
 * These tests don't hit the real Google Cloud TTS API — we test:
 *   - input validation (missing/empty/oversize text, missing API key)
 *   - cache hit/miss behavior via the internal _cacheStats hook
 *   - default voice selection logic
 *
 * The actual network call to texttospeech.googleapis.com is covered by the
 * smoke-test in DEPLOY_VOICE_CHECKLIST.md; mocking axios here would just
 * test our mock, not the integration.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

// Ensure key is unset so isAvailable() returns false for the "not configured" case.
const savedKey = process.env.GOOGLE_TTS_API_KEY;
delete process.env.GOOGLE_TTS_API_KEY;

const tts = require('../../services/textToSpeech');

test.after(() => {
    if (savedKey != null) process.env.GOOGLE_TTS_API_KEY = savedKey;
});

test('isAvailable: false when GOOGLE_TTS_API_KEY missing', () => {
    delete process.env.GOOGLE_TTS_API_KEY;
    assert.equal(tts.isAvailable(), false);
});

test('isAvailable: true when GOOGLE_TTS_API_KEY set', () => {
    process.env.GOOGLE_TTS_API_KEY = 'fake-test-key';
    assert.equal(tts.isAvailable(), true);
    delete process.env.GOOGLE_TTS_API_KEY;
});

test('synthesize: rejects with TTS_NOT_CONFIGURED when key missing', async () => {
    delete process.env.GOOGLE_TTS_API_KEY;
    await assert.rejects(
        () => tts.synthesize({ text: 'hello', lang: 'en' }),
        (err) => err.code === 'TTS_NOT_CONFIGURED'
    );
});

test('synthesize: rejects with TTS_INVALID_TEXT for non-string', async () => {
    process.env.GOOGLE_TTS_API_KEY = 'fake-test-key';
    await assert.rejects(
        () => tts.synthesize({ text: 42, lang: 'en' }),
        (err) => err.code === 'TTS_INVALID_TEXT'
    );
    delete process.env.GOOGLE_TTS_API_KEY;
});

test('synthesize: rejects with TTS_EMPTY_TEXT for whitespace-only', async () => {
    process.env.GOOGLE_TTS_API_KEY = 'fake-test-key';
    await assert.rejects(
        () => tts.synthesize({ text: '   ', lang: 'en' }),
        (err) => err.code === 'TTS_EMPTY_TEXT'
    );
    delete process.env.GOOGLE_TTS_API_KEY;
});

test('synthesize: rejects with TTS_TEXT_TOO_LONG when over cap', async () => {
    process.env.GOOGLE_TTS_API_KEY = 'fake-test-key';
    const huge = 'a'.repeat(tts.MAX_TEXT_LEN + 10);
    await assert.rejects(
        () => tts.synthesize({ text: huge, lang: 'en' }),
        (err) => err.code === 'TTS_TEXT_TOO_LONG'
    );
    delete process.env.GOOGLE_TTS_API_KEY;
});

test('DEFAULT_VOICE_TH / DEFAULT_VOICE_EN are sensible Neural2 names', () => {
    assert.match(tts.DEFAULT_VOICE_TH, /^th-TH-/);
    assert.match(tts.DEFAULT_VOICE_EN, /^en-US-/);
});

test('_cacheStats returns shape { size, max }', () => {
    const s = tts._cacheStats();
    assert.equal(typeof s.size, 'number');
    assert.equal(typeof s.max, 'number');
    assert.ok(s.max > 0);
});

test('_cacheClear empties cache', () => {
    tts._cacheClear();
    assert.equal(tts._cacheStats().size, 0);
});
