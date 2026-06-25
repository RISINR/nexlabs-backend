const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret-key';

const { requireAuth, resolveUserIdFromRequest } = require('../../middleware/auth');

function makeReqRes(authHeader) {
    const req = { headers: authHeader ? { authorization: authHeader } : {} };
    let statusCode = 200;
    let body = null;
    const res = {
        status(code) { statusCode = code; return res; },
        json(obj) { body = obj; return res; }
    };
    return { req, res, getStatus: () => statusCode, getBody: () => body };
}

test('requireAuth: rejects when no Authorization header', () => {
    const { req, res, getStatus, getBody } = makeReqRes(null);
    let nextCalled = false;
    requireAuth(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(getStatus(), 401);
    assert.equal(getBody().message, 'Not authenticated');
});

test('requireAuth: rejects when token is malformed', () => {
    const { req, res, getStatus, getBody } = makeReqRes('Bearer not-a-jwt');
    let nextCalled = false;
    requireAuth(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(getStatus(), 401);
    assert.equal(getBody().message, 'Invalid token');
});

test('requireAuth: passes when token is valid + sets req.userId', () => {
    const token = jwt.sign({ id: 'user-123' }, process.env.JWT_SECRET);
    const { req, res } = makeReqRes(`Bearer ${token}`);
    let nextCalled = false;
    requireAuth(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(req.userId, 'user-123');
});

test('resolveUserIdFromRequest: returns null on missing token', () => {
    const id = resolveUserIdFromRequest({ headers: {} });
    assert.equal(id, null);
});

test('resolveUserIdFromRequest: returns null on invalid token (no throw)', () => {
    const id = resolveUserIdFromRequest({ headers: { authorization: 'Bearer bogus' } });
    assert.equal(id, null);
});

test('resolveUserIdFromRequest: returns user id when token valid', () => {
    const token = jwt.sign({ id: 'user-456' }, process.env.JWT_SECRET);
    const id = resolveUserIdFromRequest({ headers: { authorization: `Bearer ${token}` } });
    assert.equal(id, 'user-456');
});
