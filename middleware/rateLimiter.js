const rateLimit = require('express-rate-limit');

// Use env variables with sensible defaults
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.AI_RATE_LIMIT_WINDOW_MS || '60000', 10);
const RATE_LIMIT_MAX = parseInt(process.env.AI_RATE_LIMIT_MAX || '20', 10);

/**
 * Creates a robust rate limiter for AI routes.
 * Identifies users by authenticated userId, falling back to IP.
 */
const aiRateLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX,
    validate: { ip: false },
    // Use req.userId if authenticated, otherwise fallback to IP
    keyGenerator: (req) => {
        return req.userId || req.ip || 'anonymous';
    },
    handler: (req, res, next) => {
        console.warn(`[RateLimit] Blocked request from ${req.userId || req.ip} to ${req.originalUrl}`);
        res.status(429).json({
            success: false,
            message: 'ส่งคำขอมากเกินไป กรุณารอสักครู่ (Rate limit exceeded)'
        });
    },
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false,  // Disable the `X-RateLimit-*` headers
});

module.exports = {
    aiRateLimiter
};
