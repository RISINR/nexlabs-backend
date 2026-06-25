const UserLog = require('../models/UserLog');
const { resolveUserIdFromRequest } = require('./auth');

function shouldSkipHttpActivityLog(req) {
    const path = String(req.path || '');
    if (!path.startsWith('/api/')) return true;
    if (path === '/api/cors-config') return true;
    if (path === '/api/admin/activity-logs') return true;
    return false;
}

/**
 * Middleware: log every /api/* request ลง UserLog (ยกเว้น path ที่ skip)
 * ทำหลังจาก res.finish เพื่อจับ statusCode + duration จริง
 */
function activityLogger(req, res, next) {
    if (shouldSkipHttpActivityLog(req)) return next();

    const startedAt = Date.now();
    const userId = resolveUserIdFromRequest(req);

    res.on('finish', async () => {
        try {
            await UserLog.create({
                userId,
                action: 'http_request',
                aiTokensUsed: 0,
                aiCostEstimate: 0,
                metadata: {
                    method: req.method,
                    path: req.originalUrl,
                    statusCode: res.statusCode,
                    durationMs: Date.now() - startedAt,
                    ip: req.ip,
                    userAgent: req.headers['user-agent'] || ''
                }
            });
        } catch (error) {
            console.error('Activity log write failed:', error.message);
        }
    });

    next();
}

module.exports = { activityLogger, shouldSkipHttpActivityLog };
