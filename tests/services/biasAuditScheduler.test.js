const test = require('node:test');
const assert = require('node:assert/strict');

// Mock biasAuditService BEFORE requiring scheduler
const path = require('path');
const biasAuditPath = path.resolve(__dirname, '../../services/biasAuditService.js');
require.cache[biasAuditPath] = {
    id: biasAuditPath,
    filename: biasAuditPath,
    loaded: true,
    exports: {
        runBiasAudit: async () => ({ totalAnalyses: 0, jobs: [] })
    }
};

delete require.cache[require.resolve('../../services/biasAuditScheduler')];
const {
    scheduleBiasAuditIfEnabled,
    stopBiasAuditScheduler
} = require('../../services/biasAuditScheduler');

test('scheduleBiasAuditIfEnabled: skips when BIAS_AUDIT_ENABLED=false', () => {
    process.env.BIAS_AUDIT_ENABLED = 'false';
    // Should not throw, no timer set
    assert.doesNotThrow(() => scheduleBiasAuditIfEnabled());
    stopBiasAuditScheduler();
});

test('scheduleBiasAuditIfEnabled: runs when enabled (no throw)', () => {
    process.env.BIAS_AUDIT_ENABLED = 'true';
    process.env.BIAS_AUDIT_INTERVAL_MS = '60000';
    assert.doesNotThrow(() => scheduleBiasAuditIfEnabled());
    stopBiasAuditScheduler();
});

test('stopBiasAuditScheduler: idempotent — safe to call multiple times', () => {
    assert.doesNotThrow(() => stopBiasAuditScheduler());
    assert.doesNotThrow(() => stopBiasAuditScheduler());
});
