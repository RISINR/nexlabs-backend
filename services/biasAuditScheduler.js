const { runBiasAudit } = require('./biasAuditService');

let biasAuditTimer = null;

async function runBiasAuditSafely(trigger) {
    try {
        const windowDays = Math.min(
            parseInt(process.env.BIAS_AUDIT_WINDOW_DAYS || '30', 10),
            180
        );
        const report = await runBiasAudit({ windowDays });
        console.log(
            `🛡 Bias audit (${trigger}) completed: analyses=${report.totalAnalyses || 0}, jobs=${report.jobs?.length || 0}`
        );
    } catch (error) {
        console.error(`❌ Bias audit (${trigger}) failed:`, error.message);
    }
}

/**
 * เริ่ม scheduler ตาม env: BIAS_AUDIT_ENABLED (default true)
 * ทำงานแรกตอน startup แล้ววนซ้ำทุก BIAS_AUDIT_INTERVAL_MS (default 24h)
 */
function scheduleBiasAuditIfEnabled() {
    const enabled = String(process.env.BIAS_AUDIT_ENABLED || 'true').toLowerCase() !== 'false';
    if (!enabled) {
        console.log('ℹ️ Bias audit scheduler is disabled by env');
        return;
    }

    const intervalMs = Math.max(
        parseInt(process.env.BIAS_AUDIT_INTERVAL_MS || String(24 * 60 * 60 * 1000), 10),
        60 * 1000
    );

    runBiasAuditSafely('startup');

    if (biasAuditTimer) {
        clearInterval(biasAuditTimer);
    }

    biasAuditTimer = setInterval(() => {
        runBiasAuditSafely('schedule');
    }, intervalMs);

    console.log(`🕒 Bias audit scheduler enabled every ${intervalMs} ms`);
}

function stopBiasAuditScheduler() {
    if (biasAuditTimer) {
        clearInterval(biasAuditTimer);
        biasAuditTimer = null;
    }
}

module.exports = { scheduleBiasAuditIfEnabled, runBiasAuditSafely, stopBiasAuditScheduler };
