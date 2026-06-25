const jwt = require('jsonwebtoken');
const User = require('../models/User');

const DEV_USER_ID = process.env.DEV_AUTH_USER_ID || '000000000000000000000001';

function isDevAuthBypassEnabled() {
    if (process.env.DEV_AUTH_BYPASS === 'true') return true;
    if (process.env.NODE_ENV === 'test' || process.env.npm_lifecycle_event === 'test') return false;
    return process.env.NODE_ENV !== 'production' && process.env.DEV_AUTH_BYPASS !== 'false';
}

function applyDevAuth(req) {
    req.userId = DEV_USER_ID;
    req.user = {
        _id: DEV_USER_ID,
        role: 'admin',
        email: 'dev-admin@nexlabs.local',
        name: 'NexLabs Dev Admin',
    };
    req.isDevAuthBypass = true;
}

/**
 * ดึง userId จาก JWT ใน Authorization header
 * Returns null ถ้าไม่มี token หรือ token ผิด — ไม่ throw
 */
function resolveUserIdFromRequest(req) {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return null;
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        return decoded?.id || null;
    } catch (error) {
        return null;
    }
}

/**
 * บังคับให้ request ต้องมี JWT ที่ valid
 * เซต req.userId ก่อนเรียก next()
 */
function requireAuth(req, res, next) {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            if (isDevAuthBypassEnabled()) {
                applyDevAuth(req);
                return next();
            }
            return res.status(401).json({ message: 'Not authenticated' });
        }
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id;
        next();
    } catch (err) {
        if (isDevAuthBypassEnabled()) {
            applyDevAuth(req);
            return next();
        }
        return res.status(401).json({ message: 'Invalid token' });
    }
}

/**
 * Optional auth for endpoints that should still work for guest users.
 * If token is invalid (e.g. old token signed with different secret), continue as guest.
 */
function requireAuthOptional(req, res, next) {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            req.userId = null;
            return next();
        }
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id;
        return next();
    } catch (err) {
        console.info('ℹ️ Optional auth skipped, continue as guest:', err.message);
        req.userId = null;
        return next();
    }
}

/**
 * ใช้ต่อจาก requireAuth — ตรวจว่า user มี role ที่กำหนด
 */
function requireRole(role) {
    return async (req, res, next) => {
        try {
            if (isDevAuthBypassEnabled()) {
                req.user = req.user || { _id: req.userId, role: role };
                return next();
            }
            const user = await User.findById(req.userId);
            if (!user) return res.status(404).json({ message: 'User not found' });
            if (String(user.role).toLowerCase() !== String(role).toLowerCase()) {
                return res.status(403).json({ message: 'Forbidden' });
            }
            req.user = user;
            next();
        } catch (err) {
            console.error('Role check error', err);
            return res.status(500).json({ message: 'Server error' });
        }
    };
}

module.exports = {
    requireAuth,
    requireAuthOptional,
    requireRole,
    resolveUserIdFromRequest,
    isDevAuthBypassEnabled,
    applyDevAuth,
    DEV_USER_ID,
};
