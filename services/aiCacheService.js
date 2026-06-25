const crypto = require('crypto');
const mongoose = require('mongoose');
const AICache = require('../models/AICache');

const AI_CACHE_TTL_HOURS = parseInt(process.env.AI_CACHE_TTL_HOURS || '12', 10);
const CACHE_VERSION = '2026-06-12-v1';

function generateCacheKey(payload) {
    return crypto.createHash('sha256').update(JSON.stringify({
        _cacheVersion: CACHE_VERSION,
        ...payload
    })).digest('hex');
}

async function getCachedResult(cacheId) {
    if (mongoose.connection.readyState !== 1) return null;
    try {
        const cached = await AICache.findById(cacheId).lean();
        if (!cached) {
            return null;
        }
        return cached.result;
    } catch (err) {
        console.warn('AI Cache Read Error:', err.message);
        return null;
    }
}

async function setCachedResult(cacheId, result, cacheMetadata = {}) {
    if (mongoose.connection.readyState !== 1) return;
    try {
        const expiresAt = new Date(Date.now() + (AI_CACHE_TTL_HOURS * 60 * 60 * 1000));
        await AICache.findByIdAndUpdate(
            cacheId,
            {
                _id: cacheId,
                resumeId: cacheMetadata.resumeId || null,
                resumeFingerprint: cacheMetadata.resumeFingerprint || '',
                userId: cacheMetadata.userId || null,
                stepName: cacheMetadata.stepName || '',
                metadata: {
                    ...cacheMetadata.metadata,
                    source: cacheMetadata.source || '',
                    createdBy: 'aiCacheService'
                },
                result,
                expiresAt
            },
            { upsert: true, setDefaultsOnInsert: true }
        );
    } catch (err) {
        console.warn('AI Cache Write Error:', err.message);
    }
}

module.exports = {
    generateCacheKey,
    getCachedResult,
    setCachedResult,
    AI_CACHE_TTL_HOURS,
    CACHE_VERSION
};
