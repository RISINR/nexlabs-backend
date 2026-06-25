/**
 * Diagnostics Route — ระบบเทสทุก subsystem ของ backend
 *
 * Protected: requireAuth + admin role.
 */

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const diagnosticsService = require('../services/diagnosticsService');

const router = express.Router();

router.use(requireAuth, requireRole('admin'));

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function runCheck(label, fn) {
    const startedAt = Date.now();
    try {
        const details = await fn();
        return {
            ok: details?.ok !== false,
            label,
            durationMs: Date.now() - startedAt,
            details,
        };
    } catch (err) {
        return {
            ok: false,
            label,
            durationMs: Date.now() - startedAt,
            details: null,
            error: err?.message || String(err),
        };
    }
}

function runCheckSync(label, fn) {
    const startedAt = Date.now();
    try {
        const details = fn();
        return { ok: details?.ok !== false, label, durationMs: Date.now() - startedAt, details };
    } catch (err) {
        return { ok: false, label, durationMs: Date.now() - startedAt, details: null, error: err?.message };
    }
}

// ─── 1. Environment variables check ──────────────────────────────────────────

router.get('/env', (req, res) => res.json(runCheckSync('env', diagnosticsService.checkEnv)));

// ─── 2. MongoDB check ────────────────────────────────────────────────────────

router.get('/mongo', async (req, res) => res.json(await runCheck('mongo', diagnosticsService.checkMongo)));

// ─── 3. Gemini AI check ──────────────────────────────────────────────────────

router.get('/gemini', async (req, res) => res.json(await runCheck('gemini', diagnosticsService.checkGemini)));

// ─── 4. Google TTS check ─────────────────────────────────────────────────────

router.get('/tts', async (req, res) => res.json(await runCheck('tts', diagnosticsService.checkTts)));

// ─── 5. JWT check ────────────────────────────────────────────────────────────

router.get('/jwt', (req, res) => res.json(runCheckSync('jwt', diagnosticsService.checkJwt)));

// ─── 6. Google OAuth config check ────────────────────────────────────────────

router.get('/oauth', (req, res) => res.json(runCheckSync('oauth', diagnosticsService.checkOAuth)));

// ─── 7. CORS config dump ─────────────────────────────────────────────────────

router.get('/cors', (req, res) => res.json(runCheckSync('cors', diagnosticsService.checkCors)));

// ─── 8. Bias audit scheduler check ───────────────────────────────────────────

router.get('/scheduler', (req, res) => res.json(runCheckSync('scheduler', diagnosticsService.checkScheduler)));

// ─── 9. HTTP headers / cache config check ────────────────────────────────────

router.get('/http-headers', (req, res) => {
    const startedAt = Date.now();
    res.json({
        ok: true,
        label: 'http-headers',
        durationMs: Date.now() - startedAt,
        details: {
            cacheControl: res.getHeader('Cache-Control'),
            pragma: res.getHeader('Pragma'),
            expires: res.getHeader('Expires'),
            etagEnabled: req.app.get('etag') !== false,
            note: 'หาก etagEnabled=true ใน prod ให้เช็คว่า app.disable("etag") ทำงานก่อน mount route',
        },
    });
});

// ─── 10. Interview E2E — autoAnswer pipeline ─────────────────────────────────

router.post('/interview-e2e', async (req, res) => {
    const transcript = (req.body && req.body.transcript) ||
        'ตอนทำงานที่บริษัทเดิม ผมรับโปรเจกต์ปรับ checkout flow ใหม่ พบว่า drop-off ที่หน้า payment อยู่ที่ 40% ' +
        'จึงลดขั้นตอนจาก 5 หน้าเหลือ 3 หน้า แล้ว A/B test กับ 20% ผลคือ conversion เพิ่มจาก 1.2% เป็น 2.3% ' +
        'ภายใน 8 สัปดาห์ ทำรายได้เพิ่ม 18% สิ่งที่เรียนรู้คือต้อง validate ด้วย data ก่อนเสนอ';
    const question = (req.body && req.body.question) ||
        'เล่าโปรเจกต์ที่ภาคภูมิใจที่สุด — เป้าหมาย ความท้าทาย และผลลัพธ์';

    res.json(await runCheck('interview-e2e', async () => {
        const { analyzeTextAnswer } = require('../services/interviewAIService');
        const startedAt = Date.now();
        const result = await analyzeTextAnswer({
            transcript,
            question,
            jobTitle: 'Software Engineer',
            isStructured: true,
            durationMs: 30000,
        });
        return {
            ok: result.status === 'scored',
            latencyMs: Date.now() - startedAt,
            status: result.status,
            overallScore: result.overallScore,
            scores: result.scores,
            wordCount: result.wordCount,
            wpm: result.wpm,
            feedbackPreview: (result.feedback || '').slice(0, 200),
            strengthsCount: result.strengths?.length || 0,
            suggestionsCount: result.suggestions?.length || 0,
            probeSuggested: result.probe?.shouldProbe || false,
            errorDetail: result.errorDetail || null,
        };
    }));
});

// ─── 11. Resume E2E ──────────────────────────────────────────────────────────

router.post('/resume-e2e', async (req, res) => {
    const resumeText = (req.body && req.body.resumeText) ||
        `John Doe — Software Engineer
        Email: john@example.com | Phone: 081-234-5678

        EDUCATION
        Bachelor of Computer Science, Chulalongkorn University, 2020-2024
        GPA: 3.65

        EXPERIENCE
        Frontend Developer Intern at Acme Co., Jun-Aug 2023
        - Built React dashboard reducing page load time by 30%
        - Wrote unit tests with Jest, achieved 80% coverage

        SKILLS
        JavaScript, TypeScript, React, Node.js, MongoDB, Git, Docker`;

    res.json(await runCheck('resume-e2e', async () => {
        const { analyzeResume } = require('../services/resumeAIService');
        const startedAt = Date.now();
        const result = await analyzeResume(resumeText, 'Frontend Developer');
        return {
            ok: Boolean(result && (result.overall_score || result.score || result.summary)),
            latencyMs: Date.now() - startedAt,
            sample: JSON.stringify(result).slice(0, 600),
            hasScore: Boolean(result?.overall_score || result?.score),
            hasSuggestions: Array.isArray(result?.suggestions),
            keys: Object.keys(result || {}).slice(0, 12),
        };
    }));
});

// ─── 12. Aggregate /health endpoint ──────────────────────────────────────────

router.get('/health', async (req, res) => {
    const startedAt = Date.now();
    const checks = await Promise.all([
        runCheck('env',         async () => diagnosticsService.checkEnv()),
        runCheck('mongo',       diagnosticsService.checkMongo),
        runCheck('gemini',      diagnosticsService.checkGemini),
        runCheck('tts',         diagnosticsService.checkTts),
        runCheck('jwt',         async () => diagnosticsService.checkJwt()),
        runCheck('oauth',       async () => diagnosticsService.checkOAuth()),
        runCheck('cors',        async () => diagnosticsService.checkCors()),
        runCheck('scheduler',   async () => diagnosticsService.checkScheduler()),
    ]);

    const summary = {
        totalChecks: checks.length,
        passed: checks.filter((c) => c.ok).length,
        failed: checks.filter((c) => !c.ok).length,
        totalDurationMs: Date.now() - startedAt,
    };

    res.json({
        ok: summary.failed === 0,
        label: 'health',
        durationMs: summary.totalDurationMs,
        summary,
        checks,
        timestamp: new Date().toISOString(),
    });
});

// ─── 13. DB stats ────────────────────────────────────────────────────────────

router.get('/db-stats', async (req, res) => res.json(await runCheck('db-stats', diagnosticsService.checkDbStats)));

// ─── 14. Recent activity log ─────────────────────────────────────────────────

router.get('/recent-activity', async (req, res) => {
    res.json(await runCheck('recent-activity', () => diagnosticsService.getRecentActivity(req.query.limit)));
});

// ─── 15. Index / discovery ───────────────────────────────────────────────────

router.get('/', (req, res) => {
    res.json({
        service: 'NexLabs Diagnostics',
        version: '1.0.0',
        endpoints: [
            { method: 'GET',  path: '/api/admin/diagnostics/health',        desc: 'รัน checks ทุกตัว (parallel)' },
            { method: 'GET',  path: '/api/admin/diagnostics/env',           desc: 'ตรวจ env vars' },
            { method: 'GET',  path: '/api/admin/diagnostics/mongo',         desc: 'MongoDB ping + collections' },
            { method: 'GET',  path: '/api/admin/diagnostics/gemini',        desc: 'Gemini API ping' },
            { method: 'GET',  path: '/api/admin/diagnostics/tts',           desc: 'Google TTS' },
            { method: 'GET',  path: '/api/admin/diagnostics/jwt',           desc: 'JWT sign/verify' },
            { method: 'GET',  path: '/api/admin/diagnostics/oauth',         desc: 'Google OAuth config' },
            { method: 'GET',  path: '/api/admin/diagnostics/cors',          desc: 'CORS config dump' },
            { method: 'GET',  path: '/api/admin/diagnostics/scheduler',     desc: 'Bias audit scheduler' },
            { method: 'GET',  path: '/api/admin/diagnostics/http-headers',  desc: 'Cache-Control + ETag headers' },
            { method: 'POST', path: '/api/admin/diagnostics/interview-e2e', desc: 'รัน analyzeTextAnswer ครบ pipeline' },
            { method: 'POST', path: '/api/admin/diagnostics/resume-e2e',    desc: 'รัน analyzeResume ครบ pipeline' },
            { method: 'GET',  path: '/api/admin/diagnostics/db-stats',      desc: 'นับเอกสารใน collection ที่สำคัญ + warnings' },
            { method: 'GET',  path: '/api/admin/diagnostics/recent-activity', desc: '20 AI call ล่าสุด (ดูว่าระบบทำงานจริงไหม)' },
        ],
        warning: 'ตอนนี้ public — เปิดให้ทุกคนเข้าได้ ก่อน deploy prod ให้ใส่ requireAuth+requireAdmin',
    });
});

module.exports = router;
