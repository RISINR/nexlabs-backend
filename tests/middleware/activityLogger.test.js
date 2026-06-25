const test = require('node:test');
const assert = require('node:assert/strict');

const { shouldSkipHttpActivityLog } = require('../../middleware/activityLogger');

test('skips non-API paths', () => {
    assert.equal(shouldSkipHttpActivityLog({ path: '/dashboard' }), true);
    assert.equal(shouldSkipHttpActivityLog({ path: '/health' }), true);
    assert.equal(shouldSkipHttpActivityLog({ path: '/' }), true);
});

test('skips CORS debug endpoint', () => {
    assert.equal(shouldSkipHttpActivityLog({ path: '/api/cors-config' }), true);
});

test('skips activity-logs endpoint to prevent recursion', () => {
    assert.equal(shouldSkipHttpActivityLog({ path: '/api/admin/activity-logs' }), true);
});

test('logs other /api/* paths', () => {
    assert.equal(shouldSkipHttpActivityLog({ path: '/api/auth/login' }), false);
    assert.equal(shouldSkipHttpActivityLog({ path: '/api/community' }), false);
    assert.equal(shouldSkipHttpActivityLog({ path: '/api/admin/users' }), false);
});

test('handles missing path gracefully', () => {
    assert.equal(shouldSkipHttpActivityLog({}), true);
    assert.equal(shouldSkipHttpActivityLog({ path: null }), true);
});
