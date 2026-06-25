const express = require('express');
const router = express.Router();
const tts = require('../../services/textToSpeech');
const { requireAuth, requireAuthOptional } = require('../../middleware/auth');
const { aiRateLimiter } = require('../../middleware/rateLimiter');

// Used by Interview AI to read questions aloud with consistent, natural
// Thai/English voices — independent of whatever the user's browser ships.
//
// Frontend can opt out (voiceMode='browser') and the page falls back to
// SpeechSynthesis. We keep the route auth-gated to prevent the API key
// from being abused as an unauth'd TTS proxy.

router.get('/status', requireAuthOptional, (_req, res) => {
    res.json({
        available: tts.isAvailable(),
        defaultVoiceTh: tts.DEFAULT_VOICE_TH,
        defaultVoiceEn: tts.DEFAULT_VOICE_EN,
        maxTextLen: tts.MAX_TEXT_LEN,
        cache: tts._cacheStats(),
    });
});

// Curated list of voices the UI offers in the dropdown. Hand-picked rather than
// fetched from Google's voices.list so we can label each one with friendly
// Thai descriptions and guarantee they're available. If a voice is silently
// removed by Google, the server-side auto-fallback in synthesize() will kick in.
router.get('/voices', requireAuthOptional, (req, res) => {
    const lang = req.query.lang === 'en' ? 'en' : 'th';
    res.json({
        lang,
        defaultVoice: lang === 'en' ? tts.DEFAULT_VOICE_EN : tts.DEFAULT_VOICE_TH,
        voices: tts.getCuratedVoices(lang),
    });
});

router.post('/speak', requireAuth, aiRateLimiter, async (req, res) => {
    try {
        if (!tts.isAvailable()) {
            return res.status(503).json({
                message: 'TTS service not configured on server (set GOOGLE_TTS_API_KEY).',
                code: 'TTS_NOT_CONFIGURED',
            });
        }
        const { text, lang, voice, rate } = req.body || {};
        const result = await tts.synthesize({ text, lang, voice, rate });
        res.setHeader('Content-Type', result.mime);
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('X-TTS-Cached', result.cached ? '1' : '0');
        res.setHeader('X-TTS-Voice', result.voice);
        return res.send(result.audio);
    } catch (err) {
        // Map service-level codes to clean HTTP responses. Anything we don't
        // recognise becomes a generic 502 — and we log full detail server-side.
        console.error('[tts/speak] error:', err.code || err.message, err.upstream || '');
        const map = {
            TTS_NOT_CONFIGURED: 503,
            TTS_INVALID_TEXT: 400,
            TTS_EMPTY_TEXT: 400,
            TTS_TEXT_TOO_LONG: 413,
            TTS_EMPTY_RESPONSE: 502,
            TTS_UPSTREAM_FAILED: 502,
        };
        const status = map[err.code] || err.status || 500;
        return res.status(status).json({
            message: err.message,
            code: err.code || 'TTS_UNKNOWN',
            upstream: err.upstream,
        });
    }
});

module.exports = router;
