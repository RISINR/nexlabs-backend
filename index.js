require('dotenv').config();

// ─── Keep server alive even when a promise rejects without a .catch() ────────
// Node.js v15+ crashes the process on unhandled rejections by default.
process.on('unhandledRejection', (reason) => {
    console.error('⚠️  Unhandled Rejection (server kept alive):', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
    console.error('⚠️  Uncaught Exception (server kept alive):', err.message);
});
// ─────────────────────────────────────────────────────────────────────────────

const express = require('express');
const cors = require('cors');
const http = require('http');

// --- Config ---
const { corsOptions, allowedOrigins } = require('./config/cors');
const { connectDB } = require('./config/db');

// --- Middleware ---
const { activityLogger } = require('./middleware/activityLogger');
const { errorHandler } = require('./middleware/errorHandler');
const { requireAuth, requireRole } = require('./middleware/auth');

// --- Services ---
const { scheduleBiasAuditIfEnabled } = require('./services/biasAuditScheduler');

// --- Routes ---
const healthRoutes = require('./routes/healthRoutes');
const dashboardRoute = require('./routes/dashboardRoute');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const universityRoutes = require('./routes/universityRoutes');
const communityRoutes = require('./routes/communityRoutes');
const chatRoutes = require('./routes/chatRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const aiRoutes = require('./routes/aiRoutes');
const resumeRoutes = require('./routes/resumeRoutes');
const resumeAiRoutes = require('./routes/resumeAiRoutes');
const interviewRoutes = require('./routes/interviewRoutes');
const diagnosticsRoute = require('./routes/diagnosticsRoute');

// --- Socket ---
const { createSocketServer } = require('./socket');

// ─────────────────────────────────────────────────────────────────────────────
// Build Express app
const app = express();
app.set('trust proxy', 1);

// ── Disable automatic ETag generation ───────────────────────────────────────
// อาการที่เจอ: POST /ai/admin/auto-answer ตอบกลับ 304 Not Modified
// (frontend จึงคิดว่า request fail → autoAnswerCurrent คืน null → คะแนน 0)
//
// Root cause: Express 5 ยัง compute ETag จาก response body โดยอัตโนมัติ ถ้ามี
// middleware/reverse-proxy (Render.com edge) ใส่ If-None-Match กลับมา หรือ
// browser/service-worker เก็บ ETag ของ POST → จะเกิด 304 บน POST ได้
//
// AI endpoints คืน JSON ที่ "ดูเหมือนเดิม" (เช่นกด preset เดิม 2 ครั้งติด) จึงเสี่ยง
// ที่ ETag จะตรงกันแล้ว Express ส่ง 304 มา → frontend อ่าน body ไม่ได้ → fail
// ปิด etag global ปลอดภัยกว่า — APIs ไม่ต้องการ HTTP caching อยู่แล้ว
app.disable('etag');

app.use(cors(corsOptions));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));
app.use(activityLogger);
app.use(express.static('public'));

// ── Cache-Control middleware สำหรับ AI routes ────────────────────────────────
// บังคับ no-store ห้าม cache ที่ browser / proxy / CDN เด็ดขาด — AI response
// เป็น dynamic ทุกครั้ง (Gemini อาจตอบคนละแบบแม้ prompt เหมือนกัน) จึงไม่ควร
// reuse ของเก่า. ตัด 304 ที่ระดับ HTTP protocol ตรงนี้ด้วย
app.use('/api/ai', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
});

// Health & meta
app.use(healthRoutes);
app.use('/dashboard', dashboardRoute);

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api', universityRoutes); // /api/universities, /api/programs, /api/university-students, /api/university/*
app.use('/api/community', communityRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', requireAuth, requireRole('admin'), adminRoutes);

// AI / Resume routes (existing — kept as-is)
app.use('/api/ai', aiRoutes);
app.use('/api/resume', requireAuth, (req, res, next) => {
    req.user = { id: req.userId };
    next();
}, resumeRoutes);
app.use('/api/resume-ai', requireAuth, (req, res, next) => {
    req.user = { id: req.userId };
    next();
}, resumeAiRoutes);
app.use('/api/interview', interviewRoutes);

// Diagnostics — admin-only (JWT + role=admin)
app.use('/api/admin/diagnostics', diagnosticsRoute);

// Global error handler (last)
app.use(errorHandler);

// ─────────────────────────────────────────────────────────────────────────────
// Start server
const PORT = process.env.PORT || 5000;
const server = http.createServer(app);

const io = createSocketServer(server, allowedOrigins);
app.set('io', io);

connectDB({ onConnected: scheduleBiasAuditIfEnabled })
    .catch((err) => {
        console.error('Startup aborted: DB connection failed.', err.message);
        // ไม่ exit เพราะใน prod อยากให้ /health ตอบกลับได้แม้ DB ล่ม
    });

server.listen(PORT, () => {
    console.log(`\n🚀 Backend running on port ${PORT}`);
    console.log(`📍 Test: http://localhost:${PORT}/health`);
    console.log(`\n🔐 CORS Configuration:`);
    console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`   Allowed Origins: ${allowedOrigins.join(', ')}`);
    console.log(`   Dev Mode: Allow any localhost ✅\n`);
});

module.exports = { app, server };
