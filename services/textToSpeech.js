/**
 * textToSpeech.js — Google Cloud Text-to-Speech (REST) wrapper.
 *
 * Why this file exists
 * --------------------
 * Browser SpeechSynthesis is unreliable across devices: iOS Safari needs a
 * user gesture, some Android browsers have no Thai voice, and quality is
 * uneven. For the Interview AI flow we want consistent, natural Thai/English
 * speech without the user installing anything. Google Cloud TTS gives that —
 * and it has a generous free tier (~1M Standard chars/month, ~1M WaveNet/mo).
 *
 * Why REST (not the official @google-cloud/text-to-speech SDK)
 * -----------------------------------------------------------
 * The SDK requires a service-account JSON file, which is awkward to ship on
 * Render (need to base64-encode and write at boot). The REST endpoint accepts
 * a simple API key, identical to how we already pass GEMINI_API_KEY. Same
 * surface, one fewer secret-management concern, lower deploy risk.
 *
 * Required env
 * ------------
 *   GOOGLE_TTS_API_KEY   — Google Cloud API key with "Cloud Text-to-Speech API" enabled.
 *                          If missing, isAvailable() returns false and routes 503.
 *
 * Optional env
 * ------------
 *   GOOGLE_TTS_VOICE_TH       default Thai voice name (default: 'th-TH-Neural2-C')
 *   GOOGLE_TTS_VOICE_EN       default English voice name (default: 'en-US-Neural2-C')
 *   GOOGLE_TTS_MAX_TEXT_LEN   hard cap on input text (default: 1500 chars)
 *   GOOGLE_TTS_CACHE_MAX      max cache entries (default: 200)
 */

const axios = require('axios');
const crypto = require('crypto');

const TTS_ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';

const MAX_TEXT_LEN = parseInt(process.env.GOOGLE_TTS_MAX_TEXT_LEN || '1500', 10);
const CACHE_MAX = parseInt(process.env.GOOGLE_TTS_CACHE_MAX || '200', 10);
const REQUEST_TIMEOUT_MS = parseInt(process.env.GOOGLE_TTS_TIMEOUT_MS || '8000', 10);

// Default to Chirp3-HD (the newest, most natural-sounding tier — released 2024).
// Neural2 sounds robotic to many listeners ("เหมือนสิริ"); Chirp3-HD uses the same
// underlying technology as Gemini speech and is dramatically more lifelike.
// Cost: 2× Neural2 ($30 vs $16 per 1M chars) but free tier is the same 1M chars/mo.
// If a user's project doesn't have Chirp3-HD access yet, _synthesizeOnce auto-falls
// back to Neural2 internally — so this default is safe even when unsupported.
const DEFAULT_VOICE_TH = process.env.GOOGLE_TTS_VOICE_TH || 'th-TH-Chirp3-HD-Aoede';
const DEFAULT_VOICE_EN = process.env.GOOGLE_TTS_VOICE_EN || 'en-US-Chirp3-HD-Aoede';

// Curated voice list shown to users in the UI dropdown. We hand-pick from the
// dozens Google offers because:
//   1. Not every advertised voice works for every language (per Google's
//      voice-removal incidents — see deploy doc)
//   2. Showing 50 options paralyses users; 6 is enough to find a favorite
//   3. We can label each with friendly Thai descriptions
//
// The 8 Chirp3-HD voices (Aoede/Kore/Leda/Zephyr female + Puck/Charon/Fenrir/Orus
// male) are language-agnostic neural personas — they speak whatever languageCode
// you pass, so the same voice name works for th-TH and en-US.
const CURATED_VOICES_TH = [
    { id: 'th-TH-Chirp3-HD-Aoede',  label: 'หญิง — Aoede (อบอุ่น, แนะนำ)',  gender: 'female', tier: 'chirp3-hd' },
    { id: 'th-TH-Chirp3-HD-Kore',   label: 'หญิง — Kore (มืออาชีพ)',        gender: 'female', tier: 'chirp3-hd' },
    { id: 'th-TH-Chirp3-HD-Leda',   label: 'หญิง — Leda (ใส, อ่อนเยาว์)',   gender: 'female', tier: 'chirp3-hd' },
    { id: 'th-TH-Chirp3-HD-Charon', label: 'ชาย — Charon (เสียงทุ้ม, นิ่ง)', gender: 'male',   tier: 'chirp3-hd' },
    { id: 'th-TH-Chirp3-HD-Puck',   label: 'ชาย — Puck (มีพลัง, เป็นกันเอง)', gender: 'male',   tier: 'chirp3-hd' },
    { id: 'th-TH-Neural2-C',        label: 'หญิง — Neural2-C (รุ่นเก่า, สำรอง)', gender: 'female', tier: 'neural2' },
];

const CURATED_VOICES_EN = [
    { id: 'en-US-Chirp3-HD-Aoede',  label: 'Female — Aoede (warm, recommended)', gender: 'female', tier: 'chirp3-hd' },
    { id: 'en-US-Chirp3-HD-Kore',   label: 'Female — Kore (professional)',       gender: 'female', tier: 'chirp3-hd' },
    { id: 'en-US-Chirp3-HD-Charon', label: 'Male — Charon (deep, calm)',         gender: 'male',   tier: 'chirp3-hd' },
    { id: 'en-US-Chirp3-HD-Puck',   label: 'Male — Puck (energetic, friendly)',  gender: 'male',   tier: 'chirp3-hd' },
    { id: 'en-US-Neural2-C',        label: 'Female — Neural2-C (legacy fallback)', gender: 'female', tier: 'neural2' },
];

function getCuratedVoices(lang = 'th') {
    return lang === 'en' ? CURATED_VOICES_EN.slice() : CURATED_VOICES_TH.slice();
}

/**
 * In-memory LRU cache. Keys are SHA-256 hashes of `${lang}|${voice}|${rate}|${text}`,
 * values are base64-encoded MP3 buffers. A tiny Map-based LRU is enough — we
 * don't expect more than a few hundred unique strings per server process and
 * each MP3 is ~10–40 KB, so worst case <10 MB resident.
 */
const _cache = new Map();
function _cacheGet(key) {
    if (!_cache.has(key)) return null;
    const value = _cache.get(key);
    // Bump to most-recently-used by re-inserting.
    _cache.delete(key);
    _cache.set(key, value);
    return value;
}
function _cacheSet(key, value) {
    if (_cache.has(key)) _cache.delete(key);
    _cache.set(key, value);
    while (_cache.size > CACHE_MAX) {
        const firstKey = _cache.keys().next().value;
        _cache.delete(firstKey);
    }
}

function _hashKey({ text, lang, voice, rate }) {
    return crypto
        .createHash('sha256')
        .update(`${lang}|${voice}|${rate}|${text}`)
        .digest('hex');
}

function isAvailable() {
    return Boolean(process.env.GOOGLE_TTS_API_KEY);
}

function _resolveVoice(lang, requestedVoice) {
    if (requestedVoice && typeof requestedVoice === 'string') return requestedVoice;
    return lang === 'th' ? DEFAULT_VOICE_TH : DEFAULT_VOICE_EN;
}

function _resolveLanguageCode(voiceName, lang) {
    // Voice names are formatted like 'th-TH-Neural2-C' → take the locale prefix.
    const match = /^([a-z]{2}-[A-Z]{2})/.exec(voiceName || '');
    if (match) return match[1];
    return lang === 'th' ? 'th-TH' : 'en-US';
}

/**
 * Synthesize text → MP3 audio buffer.
 *
 * @param {object} args
 * @param {string} args.text   Text to speak (≤ MAX_TEXT_LEN chars).
 * @param {'th'|'en'} args.lang Language hint.
 * @param {string} [args.voice] Override voice name (e.g. 'th-TH-Neural2-C').
 * @param {number} [args.rate] Speaking rate (0.25–4.0). Default 1.0.
 * @returns {Promise<{audio: Buffer, mime: 'audio/mpeg', cached: boolean, voice: string}>}
 */
async function synthesize({ text, lang = 'th', voice, rate = 1.0 } = {}) {
    if (!isAvailable()) {
        const err = new Error('TTS_NOT_CONFIGURED');
        err.code = 'TTS_NOT_CONFIGURED';
        throw err;
    }
    if (typeof text !== 'string') {
        const err = new Error('TTS_INVALID_TEXT');
        err.code = 'TTS_INVALID_TEXT';
        throw err;
    }
    const trimmed = text.trim();
    if (!trimmed) {
        const err = new Error('TTS_EMPTY_TEXT');
        err.code = 'TTS_EMPTY_TEXT';
        throw err;
    }
    if (trimmed.length > MAX_TEXT_LEN) {
        const err = new Error(`TTS_TEXT_TOO_LONG (>${MAX_TEXT_LEN})`);
        err.code = 'TTS_TEXT_TOO_LONG';
        throw err;
    }

    const normLang = lang === 'en' ? 'en' : 'th';
    const resolvedVoice = _resolveVoice(normLang, voice);
    const safeRate = Math.min(4.0, Math.max(0.25, Number(rate) || 1.0));
    const cacheKey = _hashKey({ text: trimmed, lang: normLang, voice: resolvedVoice, rate: safeRate });

    const cached = _cacheGet(cacheKey);
    if (cached) {
        return { audio: cached, mime: 'audio/mpeg', cached: true, voice: resolvedVoice };
    }

    // Try the requested voice first. If the project doesn't have Chirp3-HD access
    // yet (or the voice was silently removed by Google), fall back to Neural2-C
    // automatically so the user never hears silence. This is a recovery path —
    // first call still throws if it fails, but only after we've tried fallback.
    const fallbackVoice = normLang === 'en' ? 'en-US-Neural2-C' : 'th-TH-Neural2-C';
    let result;
    try {
        result = await _synthesizeOnce({ text: trimmed, voiceName: resolvedVoice, lang: normLang, rate: safeRate });
    } catch (err) {
        // Only retry on "voice not found" type errors (4xx, not network/5xx).
        // For 5xx, network timeouts, etc. we surface the original error so the
        // caller knows there's an infra issue, not just a voice misconfiguration.
        const upstream = String(err.upstream || '').toLowerCase();
        const isVoiceError = err.status >= 400 && err.status < 500
            && (upstream.includes('voice') || upstream.includes('not found') || upstream.includes('does not exist') || upstream.includes('invalid'));
        if (isVoiceError && resolvedVoice !== fallbackVoice) {
            console.warn(`[tts] requested voice "${resolvedVoice}" failed (${err.upstream}); retrying with "${fallbackVoice}"`);
            result = await _synthesizeOnce({ text: trimmed, voiceName: fallbackVoice, lang: normLang, rate: safeRate });
            // Cache under the FALLBACK voice key so subsequent identical requests
            // skip the failing first call entirely.
            const fallbackCacheKey = _hashKey({ text: trimmed, lang: normLang, voice: fallbackVoice, rate: safeRate });
            _cacheSet(fallbackCacheKey, result.buf);
            return { audio: result.buf, mime: 'audio/mpeg', cached: false, voice: fallbackVoice };
        }
        throw err;
    }

    _cacheSet(cacheKey, result.buf);
    return { audio: result.buf, mime: 'audio/mpeg', cached: false, voice: resolvedVoice };
}

/**
 * Low-level: do ONE synthesize call against Google's REST endpoint.
 * Returns { buf } on success, throws structured error on failure.
 *
 * Pitch handling: Chirp3-HD voices REJECT non-zero pitch (returns 400 with
 * "pitch is not supported for the voice"). Neural2/WaveNet accept it. We detect
 * the tier by voice name and skip pitch for Chirp3.
 */
async function _synthesizeOnce({ text, voiceName, lang, rate }) {
    const isChirp3 = /Chirp3-HD/i.test(voiceName);
    const languageCode = _resolveLanguageCode(voiceName, lang);
    const audioConfig = {
        audioEncoding: 'MP3',
        speakingRate: rate,
    };
    if (!isChirp3) {
        // Neural2 Thai sounds flat without a small pitch lift. Chirp3 already
        // has natural intonation built into the model.
        audioConfig.pitch = lang === 'th' ? 0.5 : 0;
    }
    const payload = {
        input: { text },
        voice: { languageCode, name: voiceName },
        audioConfig,
    };

    let response;
    try {
        response = await axios.post(
            `${TTS_ENDPOINT}?key=${encodeURIComponent(process.env.GOOGLE_TTS_API_KEY)}`,
            payload,
            { timeout: REQUEST_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' } }
        );
    } catch (e) {
        const err = new Error('TTS_UPSTREAM_FAILED');
        err.code = 'TTS_UPSTREAM_FAILED';
        err.upstream = e?.response?.data?.error?.message || e.message;
        err.status = e?.response?.status || 502;
        throw err;
    }

    const b64 = response?.data?.audioContent;
    if (!b64 || typeof b64 !== 'string') {
        const err = new Error('TTS_EMPTY_RESPONSE');
        err.code = 'TTS_EMPTY_RESPONSE';
        throw err;
    }
    return { buf: Buffer.from(b64, 'base64') };
}

function _cacheStats() {
    return { size: _cache.size, max: CACHE_MAX };
}

function _cacheClear() {
    _cache.clear();
}

module.exports = {
    synthesize,
    isAvailable,
    getCuratedVoices,
    DEFAULT_VOICE_TH,
    DEFAULT_VOICE_EN,
    MAX_TEXT_LEN,
    _cacheStats,
    _cacheClear,
};
