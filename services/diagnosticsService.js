const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

function maskValue(value, keepLast = 4) {
    if (!value) return null;
    const str = String(value);
    if (str.length <= keepLast) return '*'.repeat(str.length);
    return '*'.repeat(Math.max(0, str.length - keepLast)) + str.slice(-keepLast);
}

function asBool(envVar, def = false) {
    if (envVar === undefined) return def;
    return String(envVar).toLowerCase() !== 'false';
}

const REQUIRED_ENV = [
    { name: 'MONGO_URI',          group: 'database',  critical: true  },
    { name: 'JWT_SECRET',         group: 'auth',      critical: true  },
    { name: 'GEMINI_API_KEY',     group: 'ai',        critical: true  },
    { name: 'GEMINI_MODEL',       group: 'ai',        critical: false },
    { name: 'GOOGLE_CLIENT_ID',   group: 'oauth',     critical: false },
    { name: 'GOOGLE_TTS_API_KEY', group: 'tts',       critical: false },
    { name: 'CORS_ORIGIN',        group: 'http',      critical: false },
    { name: 'PORT',               group: 'http',      critical: false },
    { name: 'NODE_ENV',           group: 'http',      critical: false },
    { name: 'BIAS_AUDIT_ENABLED', group: 'scheduler', critical: false },
];

function checkEnv() {
    const vars = REQUIRED_ENV.map((v) => {
        const raw = process.env[v.name];
        const present = Boolean(raw && String(raw).trim().length > 0);
        return {
            name: v.name,
            group: v.group,
            critical: v.critical,
            present,
            preview: present
                ? (v.critical || /KEY|SECRET|TOKEN|URI/i.test(v.name)
                    ? maskValue(raw, 4)
                    : raw)
                : null,
        };
    });

    const missingCritical = vars.filter((v) => v.critical && !v.present);
    return {
        ok: missingCritical.length === 0,
        nodeVersion: process.version,
        platform: process.platform,
        uptimeSec: Math.round(process.uptime()),
        vars,
        missingCriticalCount: missingCritical.length,
        missingCritical: missingCritical.map((v) => v.name),
    };
}

async function checkMongo() {
    const state = mongoose.connection.readyState;
    const stateLabel = ['disconnected', 'connected', 'connecting', 'disconnecting'][state] || 'unknown';

    if (state !== 1) {
        return {
            ok: false,
            readyState: state,
            stateLabel,
            host: null,
            collections: null,
            ping: null,
            message: 'MongoDB is not connected — check MONGO_URI and restart server',
        };
    }

    const db = mongoose.connection.db;
    const pingStart = Date.now();
    const pingResult = await db.admin().ping();
    const pingMs = Date.now() - pingStart;

    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map((c) => c.name).sort();

    return {
        ok: true,
        readyState: state,
        stateLabel,
        host: mongoose.connection.host,
        dbName: mongoose.connection.name,
        ping: pingResult,
        pingMs,
        collectionCount: collectionNames.length,
        collections: collectionNames,
    };
}

function parseGeminiHint(msg) {
    const lower = String(msg || '').toLowerCase();
    if (lower.includes('api key') || lower.includes('api_key') || lower.includes('invalid')) {
        return 'GEMINI_API_KEY ผิด/หมดอายุ — สร้างคีย์ใหม่จาก https://aistudio.google.com/apikey';
    }
    if (lower.includes('quota') || lower.includes('429') || lower.includes('rate')) {
        return 'Quota หมด/rate limit — เปลี่ยน tier หรือรอ 24 ชม.';
    }
    if (lower.includes('not found') || lower.includes('model')) {
        return 'GEMINI_MODEL ผิด — ลอง gemini-2.5-flash หรือ gemini-1.5-flash';
    }
    if (lower.includes('timeout')) {
        return 'Gemini ตอบช้า — เพิ่ม AI_TIMEOUT_MS ใน .env';
    }
    return 'ตรวจ network + คีย์ของ Google AI Studio';
}

async function checkGemini() {
    if (!process.env.GEMINI_API_KEY) {
        return {
            ok: false,
            configured: false,
            message: 'GEMINI_API_KEY ยังไม่ตั้งใน .env',
        };
    }

    const { runPrompt } = require('./geminiAI');
    const probe = 'ตอบกลับด้วยคำเดียวว่า "OK"';

    const startedAt = Date.now();
    try {
        const text = await runPrompt(probe, { maxOutputTokens: 16, temperature: 0 });
        const latencyMs = Date.now() - startedAt;
        return {
            ok: true,
            configured: true,
            model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
            latencyMs,
            sampleResponse: (text || '').slice(0, 200),
        };
    } catch (err) {
        return {
            ok: false,
            configured: true,
            model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
            latencyMs: Date.now() - startedAt,
            error: err.message,
            hint: parseGeminiHint(err.message),
        };
    }
}

async function checkTts() {
    const tts = require('./textToSpeech');
    const available = tts.isAvailable();
    if (!available) {
        return {
            ok: false,
            available: false,
            message: 'GOOGLE_TTS_API_KEY ยังไม่ตั้ง — ใช้ browser SpeechSynthesis แทน',
        };
    }

    const startedAt = Date.now();
    try {
        const result = await tts.synthesize({ text: 'สวัสดี', lang: 'th' });
        return {
            ok: true,
            available: true,
            latencyMs: Date.now() - startedAt,
            voice: result.voice,
            mime: result.mime,
            audioBytes: result.audio?.length || 0,
            cached: Boolean(result.cached),
        };
    } catch (err) {
        return {
            ok: false,
            available: true,
            latencyMs: Date.now() - startedAt,
            error: err.message,
            code: err.code,
            upstream: err.upstream,
        };
    }
}

function checkJwt() {
    if (!process.env.JWT_SECRET) {
        return { ok: false, configured: false, message: 'JWT_SECRET ยังไม่ตั้ง' };
    }
    const secret = process.env.JWT_SECRET;
    const payload = { sub: 'diagnostic-test', iat: Math.floor(Date.now() / 1000) };
    const token = jwt.sign(payload, secret, { expiresIn: '1m' });
    const decoded = jwt.verify(token, secret);
    return {
        ok: decoded.sub === payload.sub,
        configured: true,
        secretLength: secret.length,
        algorithm: 'HS256',
        sampleClaim: decoded.sub,
        signed: true,
        verified: true,
    };
}

function checkOAuth() {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
        return { ok: false, configured: false, message: 'GOOGLE_CLIENT_ID ยังไม่ตั้ง' };
    }
    const validFormat = /^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId);
    return {
        ok: validFormat,
        configured: true,
        clientIdPreview: maskValue(clientId, 16),
        validFormat,
        message: validFormat
            ? 'Client ID มี format ถูกต้อง — ทดสอบ login จริงได้ผ่านหน้า /sso-login'
            : 'Client ID format ผิด — ต้องลงท้ายด้วย .apps.googleusercontent.com',
    };
}

function checkCors() {
    const { corsOptions, allowedOrigins } = require('../config/cors');
    return {
        ok: allowedOrigins.length > 0,
        nodeEnv: process.env.NODE_ENV || 'development',
        allowedOrigins,
        methods: corsOptions.methods,
        allowedHeaders: corsOptions.allowedHeaders,
        credentials: corsOptions.credentials,
        note: 'Dev mode อนุญาต localhost ทุก port โดยอัตโนมัติ',
    };
}

function checkScheduler() {
    const enabled = asBool(process.env.BIAS_AUDIT_ENABLED, true);
    const intervalMs = Math.max(
        parseInt(process.env.BIAS_AUDIT_INTERVAL_MS || String(24 * 60 * 60 * 1000), 10),
        60 * 1000
    );
    const windowDays = Math.min(parseInt(process.env.BIAS_AUDIT_WINDOW_DAYS || '30', 10), 180);
    return {
        ok: true,
        enabled,
        intervalMs,
        intervalHours: Math.round(intervalMs / 3_600_000),
        windowDays,
        message: enabled
            ? `รัน bias audit ทุก ${Math.round(intervalMs / 3_600_000)} ชม. (window=${windowDays} วัน)`
            : 'scheduler ปิดอยู่ — ตั้ง BIAS_AUDIT_ENABLED=true แล้ว restart',
    };
}

function buildDbWarnings(stats) {
    const warnings = [];
    if ((stats.interviewquestions || 0) < 3) {
        warnings.push('interviewquestions มี ' + (stats.interviewquestions || 0)
            + ' ข้อ < 3 → frontend จะ fallback ใช้ mock pool client-side (รัน seed script ก่อน)');
    }
    if ((stats.interviewactivitylogs || 0) === 0) {
        warnings.push('interviewactivitylogs ยังว่าง → ยังไม่มี AI call ลง DB เลย ถ้าใช้งาน interview ไปแล้วต้องเช็คว่า analyze-audio ทำงานหรือเปล่า');
    }
    if ((stats.users || 0) === 0) {
        warnings.push('users ว่าง → ยังไม่มีคนสมัครเลย — JWT auth จะใช้ไม่ได้');
    }
    return warnings;
}

async function checkDbStats() {
    if (mongoose.connection.readyState !== 1) {
        return { ok: false, message: 'MongoDB ยังไม่ connect — เช็ค /mongo' };
    }

    const targets = [
        'users',
        'interviewsessionrecords',
        'interviewactivitylogs',
        'interviewsessions',
        'interviewanswers',
        'interviewreports',
        'interviewquestions',
        'resumes',
        'resumeanalyses',
        'aigovernancelogs',
        'aimonitorlogs',
        'userlogs',
    ];

    const db = mongoose.connection.db;
    const stats = {};
    for (const name of targets) {
        try {
            stats[name] = await db.collection(name).countDocuments();
        } catch (err) {
            stats[name] = { error: err.message };
        }
    }
    return {
        ok: true,
        dbName: mongoose.connection.name,
        collections: stats,
        warnings: buildDbWarnings(stats),
    };
}

async function getRecentActivity(limitParam) {
    if (mongoose.connection.readyState !== 1) {
        return { ok: false, message: 'MongoDB ยังไม่ connect' };
    }
    const InterviewActivityLog = require('../models/InterviewActivityLog');
    const limit = Math.min(parseInt(limitParam || '20', 10), 100);
    const items = await InterviewActivityLog.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('source status overallScore scores jobTitle question transcript aiLatencyMs errorDetail userEmail createdAt')
        .lean();
    return {
        ok: true,
        limit,
        total: items.length,
        items: items.map((it) => ({
            _id: it._id,
            createdAt: it.createdAt,
            source: it.source,
            status: it.status,
            overallScore: it.overallScore,
            jobTitle: it.jobTitle,
            question: (it.question || '').slice(0, 100),
            transcriptPreview: (it.transcript || '').slice(0, 120),
            wordCount: it.wordCount || 0,
            aiLatencyMs: it.aiLatencyMs,
            userEmail: it.userEmail || '(anon)',
            errorDetail: it.errorDetail || '',
        })),
    };
}

module.exports = {
    checkEnv,
    checkMongo,
    checkGemini,
    checkTts,
    checkJwt,
    checkOAuth,
    checkCors,
    checkScheduler,
    checkDbStats,
    getRecentActivity
};
