const { GoogleGenerativeAI } = require('@google/generative-ai');
const aiCacheService = require('../aiCacheService');

// ─── Gemini setup ──────────────────────────────────────────────────────────
// We instantiate locally so the audio prompt can run with bigger maxOutputTokens
// and we can mock it cleanly in tests.

const AI_TIMEOUT_MS = parseInt(process.env.AI_AUDIO_TIMEOUT_MS || '30000', 10);
const AI_MAX_OUTPUT_TOKENS = parseInt(process.env.AI_MAX_OUTPUT_TOKENS || '4096', 10);
const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

// Key-aware singleton: rebuild the model instance whenever GEMINI_API_KEY changes
// (so admins can rotate keys via env reload + nodemon restart, or via `resetModel()`).
let _modelInstance = null;
let _modelInstanceKey = null;

function getModel() {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
        throw new Error('GEMINI_API_KEY not configured');
    }
    if (_modelInstance && _modelInstanceKey === key) {
        return _modelInstance;
    }
    const genAI = new GoogleGenerativeAI(key);
    _modelInstance = genAI.getGenerativeModel({ model: modelName });
    _modelInstanceKey = key;
    return _modelInstance;
}

function resetModel() {
    _modelInstance = null;
    _modelInstanceKey = null;
}

function withTimeout(promise, timeoutMs, message) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function extractJsonFromResponse(text) {
    if (!text) return {};
    const trimmed = String(text).trim().replace(/^\uFEFF/, '');
    const candidates = [trimmed];
    const md = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (md?.[1]) candidates.push(md[1].trim());
    const obj = trimmed.match(/\{[\s\S]*\}/);
    if (obj?.[0]) candidates.push(obj[0]);
    for (const c of candidates) {
        try {
            return JSON.parse(c);
        } catch {
            // Common Gemini glitch: trailing commas before } or ]
            const repaired = c
                .replace(/,\s*([}\]])/g, '$1')
                .replace(/([{,]\s*)'([^']+)'(\s*:)/g, '$1"$2"$3')
                .replace(/:\s*'([^']*)'/g, ': "$1"');
            try {
                return JSON.parse(repaired);
            } catch {
                /* keep trying */
            }
        }
    }
    return { raw: text };
}

async function generateCachedContent(model, request, timeoutMs, timeoutMsg) {
    const cacheKey = aiCacheService.generateCacheKey({ step: 'interview.geminiClient', request });
    const cached = await aiCacheService.getCachedResult(cacheKey);
    if (cached) return cached;

    const result = await withTimeout(model.generateContent(request), timeoutMs, timeoutMsg);
    const response = await withTimeout(result.response, timeoutMs, timeoutMsg);
    const text = response.text();
    
    await aiCacheService.setCachedResult(cacheKey, text, { stepName: 'interview.geminiClient' }).catch(err => {
        console.error('Failed to set interview AI cache:', err);
    });
    return text;
}

module.exports = {
    AI_TIMEOUT_MS,
    AI_MAX_OUTPUT_TOKENS,
    modelName,
    getModel,
    resetModel,
    withTimeout,
    extractJsonFromResponse,
    generateCachedContent
};
