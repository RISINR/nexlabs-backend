const test = require('node:test');
const assert = require('node:assert/strict');

// Set env BEFORE require so cors.js picks it up
process.env.CORS_ORIGIN = 'http://localhost:3000,https://nexlabs-star.netlify.app';
process.env.NODE_ENV = 'production';

// Reset module cache so changes to env take effect
delete require.cache[require.resolve('../../config/cors')];
const { corsOptions, allowedOrigins } = require('../../config/cors');

test('allowedOrigins parsed from CORS_ORIGIN env', () => {
    assert.deepEqual(allowedOrigins, [
        'http://localhost:3000',
        'https://nexlabs-star.netlify.app'
    ]);
});

test('origin: allows whitelisted origin', (t, done) => {
    corsOptions.origin('https://nexlabs-star.netlify.app', (err, ok) => {
        assert.equal(err, null);
        assert.equal(ok, true);
        done();
    });
});

test('origin: blocks non-whitelisted origin in production', (t, done) => {
    corsOptions.origin('https://evil.example.com', (err, ok) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /Not allowed by CORS/);
        done();
    });
});

test('origin: allows requests with no origin header (e.g. mobile, curl)', (t, done) => {
    corsOptions.origin(undefined, (err, ok) => {
        assert.equal(err, null);
        assert.equal(ok, true);
        done();
    });
});

test('credentials and methods are configured', () => {
    assert.equal(corsOptions.credentials, true);
    assert.ok(corsOptions.methods.includes('GET'));
    assert.ok(corsOptions.methods.includes('POST'));
    assert.ok(corsOptions.methods.includes('OPTIONS'));
});
