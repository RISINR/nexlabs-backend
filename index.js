require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const axios = require('axios');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('./models/User');
const Chat = require('./models/Chat');
const Notification = require('./models/Notification');
const CommunityPost = require('./models/CommunityPost');
const University = require('./models/Universities');
const Program = require('./models/Program');
const UniversityStudent = require('./models/UniversityStudent');
const UserLog = require('./models/UserLog');
const ResumeAnalysis = require('./models/ResumeAnalysis');
const AICache = require('./models/AICache');
const WeightMatrix = require('./models/WeightMatrix');
const AIMonitorLog = require('./models/AIMonitorLog');
const AIGovernanceLog = require('./models/AIGovernanceLog');
const { runBiasAudit } = require('./services/biasAuditService');
const { OAuth2Client } = require('google-auth-library');
const aiRoutes = require('./routes/aiRoutes');
const resumeRoutes = require('./routes/resumeRoutes');
const resumeAiRoutes = require('./routes/resumeAiRoutes');
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const app = express();

let biasAuditTimer = null;

async function runBiasAuditSafely(trigger) {
    try {
        const windowDays = Math.min(parseInt(process.env.BIAS_AUDIT_WINDOW_DAYS || '30', 10), 180);
        const report = await runBiasAudit({ windowDays });
        console.log(`🛡 Bias audit (${trigger}) completed: analyses=${report.totalAnalyses || 0}, jobs=${report.jobs?.length || 0}`);
    } catch (error) {
        console.error(`❌ Bias audit (${trigger}) failed:`, error.message);
    }
}

function scheduleBiasAuditIfEnabled() {
    const enabled = String(process.env.BIAS_AUDIT_ENABLED || 'true').toLowerCase() !== 'false';
    if (!enabled) {
        console.log('ℹ️ Bias audit scheduler is disabled by env');
        return;
    }

    const intervalMs = Math.max(parseInt(process.env.BIAS_AUDIT_INTERVAL_MS || String(24 * 60 * 60 * 1000), 10), 60 * 1000);

    runBiasAuditSafely('startup');

    if (biasAuditTimer) {
        clearInterval(biasAuditTimer);
    }

    biasAuditTimer = setInterval(() => {
        runBiasAuditSafely('schedule');
    }, intervalMs);

    console.log(`🕒 Bias audit scheduler enabled every ${intervalMs} ms`);
}

// --- Auth middlewares ---
function requireAuth(req, res, next) {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'Not authenticated' });
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id;
        next();
    } catch (err) {
        return res.status(401).json({ message: 'Invalid token' });
    }
}

function requireRole(role) {
    return async (req, res, next) => {
        try {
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

// CORS config - รองรับหลาย origins
const corsOriginEnv = process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:5173,https://nexlabs-star.netlify.app';
const allowedOrigins = corsOriginEnv.split(',').map(origin => origin.trim());

app.use(cors({
    origin: function (origin, callback) {
        // ในโหมด development ให้อนุญาต localhost ใดๆ
        if (process.env.NODE_ENV === 'development') {
            if (!origin || origin.includes('localhost') || origin.includes('127.0.0.1')) {
                callback(null, true);
                return;
            }
        }
        
        // ในโหมด production ตรวจสอบ allowedOrigins
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            console.warn(`🚫 CORS blocked from origin: ${origin}`);
            console.warn(`   Allowed origins: ${allowedOrigins.join(', ')}`);
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));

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

function shouldSkipHttpActivityLog(req) {
    const path = String(req.path || '');
    if (!path.startsWith('/api/')) return true;
    if (path === '/api/cors-config') return true;
    if (path === '/api/admin/activity-logs') return true;
    return false;
}

app.use((req, res, next) => {
    if (shouldSkipHttpActivityLog(req)) {
        return next();
    }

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
});

app.use(express.static('public'));

// Health Check Endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'Backend is running ✅' });
});

// CORS Debug Endpoint
app.get('/api/cors-config', (req, res) => {
    res.json({
        status: 'CORS Configuration',
        node_env: process.env.NODE_ENV,
        allowed_origins: allowedOrigins,
        request_origin: req.get('origin') || 'no origin header',
        timestamp: new Date().toISOString()
    });
});

// Dashboard API - Get all users data
app.get('/api/admin/users', async (req, res) => {
    try {
        const users = await User.find().select('-password');
        const stats = {
            totalUsers: users.length,
            roles: users.reduce((acc, u) => {
                acc[u.role] = (acc[u.role] || 0) + 1;
                return acc;
            }, {}),
            createdToday: users.filter(u => {
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                return new Date(u.createdAt) >= today;
            }).length
        };
        res.json({ success: true, stats, users });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/admin/activity-logs', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
        const skip = Math.max(parseInt(req.query.skip || '0', 10), 0);
        const search = String(req.query.search || '').trim();
        const action = String(req.query.action || '').trim();
        const statusCode = parseInt(req.query.statusCode || '', 10);

        const query = {};
        if (action) {
            query.action = action;
        }
        if (search) {
            query.$or = [
                { action: { $regex: search, $options: 'i' } },
                { 'metadata.path': { $regex: search, $options: 'i' } },
                { 'metadata.method': { $regex: search, $options: 'i' } }
            ];
        }
        if (Number.isFinite(statusCode)) {
            query['metadata.statusCode'] = statusCode;
        }

        const [logs, total] = await Promise.all([
            UserLog.find(query)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate('userId', 'displayName name email role')
                .lean(),
            UserLog.countDocuments(query)
        ]);

        res.json({
            success: true,
            data: {
                logs,
                total,
                limit,
                skip,
                hasMore: skip + logs.length < total
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/admin/ai/overview', async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '7', 10), 90);
        const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const [summary] = await UserLog.aggregate([
            { $match: { createdAt: { $gte: fromDate } } },
            {
                $group: {
                    _id: null,
                    totalLogs: { $sum: 1 },
                    totalTokens: { $sum: '$aiTokensUsed' },
                    totalCost: { $sum: '$aiCostEstimate' }
                }
            }
        ]);

        const [analysisStats] = await ResumeAnalysis.aggregate([
            { $match: { createdAt: { $gte: fromDate } } },
            {
                $group: {
                    _id: null,
                    totalAnalyses: { $sum: 1 },
                    avgScore: { $avg: '$finalOutput.overallScore' },
                    failedCount: {
                        $sum: {
                            $cond: [{ $eq: ['$status', 'failed'] }, 1, 0]
                        }
                    }
                }
            }
        ]);

        const topActions = await UserLog.aggregate([
            { $match: { createdAt: { $gte: fromDate } } },
            { $group: { _id: '$action', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 8 }
        ]);

        const stepBreakdown = await UserLog.aggregate([
            { $match: { createdAt: { $gte: fromDate }, action: 'resume_pipeline_step' } },
            {
                $group: {
                    _id: '$metadata.stepName',
                    count: { $sum: 1 },
                    avgDurationMs: { $avg: '$metadata.durationMs' },
                    errorCount: {
                        $sum: {
                            $cond: [{ $eq: ['$metadata.stepStatus', 'error'] }, 1, 0]
                        }
                    }
                }
            },
            { $sort: { count: -1 } }
        ]);

        res.json({
            success: true,
            data: {
                rangeDays: days,
                summary: summary || { totalLogs: 0, totalTokens: 0, totalCost: 0 },
                analysisStats: analysisStats || { totalAnalyses: 0, avgScore: 0, failedCount: 0 },
                topActions,
                stepBreakdown
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/admin/ai/daily-metrics', async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '14', 10), 180);
        const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const rows = await UserLog.aggregate([
            { $match: { createdAt: { $gte: fromDate } } },
            {
                $group: {
                    _id: {
                        y: { $year: '$createdAt' },
                        m: { $month: '$createdAt' },
                        d: { $dayOfMonth: '$createdAt' }
                    },
                    totalTokens: { $sum: '$aiTokensUsed' },
                    totalCost: { $sum: '$aiCostEstimate' },
                    totalLogs: { $sum: 1 },
                    errorLogs: {
                        $sum: {
                            $cond: [
                                { $regexMatch: { input: '$action', regex: /failed|error|rejected/i } },
                                1,
                                0
                            ]
                        }
                    }
                }
            },
            { $sort: { '_id.y': 1, '_id.m': 1, '_id.d': 1 } }
        ]);

        const points = rows.map((row) => {
            const date = `${row._id.y}-${String(row._id.m).padStart(2, '0')}-${String(row._id.d).padStart(2, '0')}`;
            const errorRate = row.totalLogs ? Number(((row.errorLogs / row.totalLogs) * 100).toFixed(2)) : 0;
            return {
                date,
                totalTokens: row.totalTokens,
                totalCost: Number((row.totalCost || 0).toFixed(6)),
                totalLogs: row.totalLogs,
                errorLogs: row.errorLogs,
                errorRate
            };
        });

        res.json({ success: true, data: { rangeDays: days, points } });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/admin/ai/infra', async (req, res) => {
    try {
        const [cacheCount, weightCount, monitorCount, governanceCount, recentMonitor, recentGovernance] = await Promise.all([
            AICache.countDocuments({}),
            WeightMatrix.countDocuments({}),
            AIMonitorLog.countDocuments({}),
            AIGovernanceLog.countDocuments({}),
            AIMonitorLog.find().sort({ createdAt: -1 }).limit(6).lean(),
            AIGovernanceLog.find().sort({ createdAt: -1 }).limit(6).lean()
        ]);

        res.json({
            success: true,
            data: {
                counts: {
                    cacheCount,
                    weightCount,
                    monitorCount,
                    governanceCount
                },
                recentMonitor,
                recentGovernance
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Dashboard HTML Page
app.get('/dashboard', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <link rel="icon" type="image/x-icon" href="/favicon.png">
        <title>NexLabsDashboard</title>
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
                background: linear-gradient(135deg, #f9fafb 0%, #ffffff 100%);
                color: #111827;
                display: flex;
            }
            .sidebar {
                width: 280px;
                background: linear-gradient(180deg, #ffffff 0%, #f9fafb 100%);
                border-right: 2px solid #e5e7eb;
                padding: 2rem 1.5rem;
                height: 100vh;
                overflow-y: auto;
                position: fixed;
                left: 0;
                top: 0;
            }
            .sidebar h1 {
                font-size: 1.5rem;
                margin-bottom: 2rem;
                color: #111827;
                font-weight: 800;
                letter-spacing: -0.02em;
            }
            .nav-item {
                padding: 0.75rem 1rem;
                margin-bottom: 0.5rem;
                border-radius: 0.75rem;
                cursor: pointer;
                transition: all 0.2s;
                font-weight: 600;
                border: 2px solid transparent;
            }
            .nav-item:hover {
                background: #f3f4f6;
                border-color: #e5e7eb;
            }
            .nav-item.active {
                background: #111827;
                color: white;
                border-color: #111827;
            }
            .main-content {
                margin-left: 280px;
                padding: 2rem;
                width: calc(100% - 280px);
                height: 100vh;
                overflow-y: auto;
            }
            .page-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 2rem;
                padding-bottom: 1.5rem;
                border-bottom: 2px solid #f3f4f6;
            }
            .page-header h2 {
                font-size: 2rem;
                font-weight: 800;
                letter-spacing: -0.02em;
            }
            .header-actions {
                display: flex;
                gap: 1rem;
            }
            .search-box {
                padding: 0.75rem 1.25rem;
                border: 2px solid #e5e7eb;
                border-radius: 0.75rem;
                font-size: 0.9rem;
                width: 250px;
                transition: all 0.2s;
            }
            .search-box:focus {
                outline: none;
                border-color: #111827;
                box-shadow: 0 0 0 3px rgba(17, 24, 39, 0.1);
            }
            .btn {
                padding: 0.75rem 1.5rem;
                border: none;
                border-radius: 0.75rem;
                cursor: pointer;
                font-weight: 700;
                transition: all 0.3s;
                font-size: 0.9rem;
                letter-spacing: 0.3px;
            }
            .btn-primary {
                background: linear-gradient(135deg, #111827 0%, #374151 100%);
                color: white;
                box-shadow: 0 2px 8px rgba(17, 24, 39, 0.2);
            }
            .btn-primary:hover {
                transform: translateY(-2px);
                box-shadow: 0 8px 16px rgba(17, 24, 39, 0.25);
            }
            .stats-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
                gap: 1.5rem;
                margin-bottom: 3rem;
            }
            .stat-card {
                background: white;
                border: 2px solid #e5e7eb;
                border-radius: 1rem;
                padding: 2rem;
                position: relative;
                overflow: hidden;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
                transition: all 0.3s;
            }
            .stat-card::before {
                content: '';
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                height: 4px;
                background: linear-gradient(90deg, #111827 0%, #374151 100%);
            }
            .stat-card:hover {
                transform: translateY(-4px);
                box-shadow: 0 12px 24px rgba(0, 0, 0, 0.12);
            }
            .stat-label {
                color: #6b7280;
                font-size: 0.75rem;
                text-transform: uppercase;
                letter-spacing: 0.1em;
                margin-bottom: 0.75rem;
                font-weight: 700;
            }
            .stat-value {
                font-size: 2.5rem;
                font-weight: 800;
                color: #111827;
            }
            .stat-card.green::before { background: linear-gradient(90deg, #059669 0%, #10b981 100%); }
            .stat-card.orange::before { background: linear-gradient(90deg, #d97706 0%, #f59e0b 100%); }
            .stat-card.purple::before { background: linear-gradient(90deg, #7c3aed 0%, #a855f7 100%); }
            .table-container {
                background: white;
                border-radius: 1rem;
                border: 2px solid #e5e7eb;
                overflow: hidden;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
            }
            .table {
                width: 100%;
                border-collapse: collapse;
            }
            .table thead {
                background: #f9fafb;
                border-bottom: 2px solid #e5e7eb;
            }
            .table th {
                padding: 1rem 1.5rem;
                text-align: left;
                font-weight: 700;
                font-size: 0.875rem;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: #6b7280;
            }
            .table td {
                padding: 1rem 1.5rem;
                border-bottom: 1px solid #f3f4f6;
                font-size: 0.9rem;
            }
            .table tbody tr:hover {
                background: #f9fafb;
            }
            .badge {
                display: inline-block;
                padding: 0.5rem 1rem;
                border-radius: 0.625rem;
                font-size: 0.8rem;
                font-weight: 700;
                letter-spacing: 0.3px;
            }
            .badge-admin { background: linear-gradient(135deg, #fee2e2 0%, #fecaca 100%); color: #7f1d1d; }
            .badge-user { background: linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%); color: #0c2d6b; }
            .badge-student { background: linear-gradient(135deg, #dcfce7 0%, #bbf7d0 100%); color: #0c4a1f; }
            .badge-university { background: linear-gradient(135deg, #f3e8ff 0%, #e9d5ff 100%); color: #4c1d95; }
            .badge-googleuser { background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%); color: #78350f; }
            .btn-sm {
                padding: 0.5rem 1rem;
                font-size: 0.8rem;
                border-radius: 0.5rem;
                transition: all 0.2s;
            }
            .btn-edit {
                background: #dbeafe;
                color: #0c2d6b;
                border: none;
                cursor: pointer;
                font-weight: 600;
            }
            .btn-edit:hover {
                background: #bfdbfe;
            }
            .btn-delete {
                background: #fee2e2;
                color: #7f1d1d;
                border: none;
                cursor: pointer;
                font-weight: 600;
            }
            .btn-delete:hover {
                background: #fecaca;
            }
            .section {
                margin-bottom: 3rem;
            }
            .section-title {
                font-size: 1.5rem;
                font-weight: 700;
                margin-bottom: 1.5rem;
                color: #111827;
                display: flex;
                align-items: center;
                gap: 0.75rem;
            }
            .modal {
                display: none;
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: rgba(0, 0, 0, 0.5);
                z-index: 1000;
                align-items: center;
                justify-content: center;
            }
            .modal.active {
                display: flex;
            }
            .modal-content {
                background: white;
                border-radius: 1rem;
                padding: 2rem;
                max-width: 500px;
                width: 90%;
                box-shadow: 0 20px 40px rgba(0, 0, 0, 0.2);
            }
            .form-group {
                margin-bottom: 1.5rem;
            }
            .form-group label {
                display: block;
                margin-bottom: 0.5rem;
                font-weight: 700;
                color: #111827;
                font-size: 0.9rem;
            }
            .form-group input,
            .form-group select {
                width: 100%;
                padding: 0.75rem 1rem;
                border: 2px solid #e5e7eb;
                border-radius: 0.5rem;
                font-size: 0.9rem;
                transition: all 0.2s;
            }
            .form-group input:focus,
            .form-group select:focus {
                outline: none;
                border-color: #111827;
                box-shadow: 0 0 0 3px rgba(17, 24, 39, 0.1);
            }
            .alert {
                padding: 1rem 1.5rem;
                border-radius: 0.75rem;
                margin-bottom: 1.5rem;
                display: none;
                animation: slideDown 0.3s ease-out;
            }
            .alert.success {
                background: linear-gradient(135deg, #dcfce7 0%, #bbf7d0 100%);
                border: 2px solid #86efac;
                color: #0c4a1f;
                font-weight: 600;
            }
            .alert.error {
                background: linear-gradient(135deg, #fee2e2 0%, #fecaca 100%);
                border: 2px solid #fca5a5;
                color: #7f1d1d;
                font-weight: 600;
            }
            .alert.show {
                display: block;
            }
            @keyframes slideDown {
                from { opacity: 0; transform: translateY(-20px); }
                to { opacity: 1; transform: translateY(0); }
            }
            .tabs {
                display: flex;
                gap: 1rem;
                margin-bottom: 2rem;
                border-bottom: 2px solid #e5e7eb;
            }
            .tab-btn {
                padding: 1rem 1.5rem;
                background: transparent;
                border: none;
                cursor: pointer;
                font-weight: 700;
                color: #6b7280;
                border-bottom: 3px solid transparent;
                transition: all 0.2s;
                font-size: 0.95rem;
            }
            .tab-btn:hover {
                color: #111827;
            }
            .tab-btn.active {
                color: #111827;
                border-bottom-color: #111827;
            }
            .tab-content {
                display: none;
            }
            .tab-content.active {
                display: block;
            }
            .mini-chart {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
                gap: 0.75rem;
            }
            .mini-chart .bar-wrap {
                background: #f8fafc;
                border: 1px solid #e2e8f0;
                border-radius: 0.75rem;
                padding: 0.75rem;
            }
            .mini-chart .bar {
                height: 10px;
                border-radius: 999px;
                background: #2563eb;
                margin-bottom: 0.4rem;
            }
            .filter-row {
                display: grid;
                grid-template-columns: 1.2fr 0.8fr 0.8fr auto auto;
                gap: 0.75rem;
                margin-bottom: 1rem;
            }
            .select-box {
                width: 100%;
                padding: 0.75rem 1rem;
                border: 2px solid #e5e7eb;
                border-radius: 0.75rem;
                font-size: 0.9rem;
                background: #fff;
            }
            .activity-meta {
                color: #64748b;
                font-size: 0.82rem;
                margin: 0.4rem 0 1rem 0;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 1rem;
            }
            .activity-auto {
                display: inline-flex;
                align-items: center;
                gap: 0.35rem;
                padding: 0.25rem 0.65rem;
                border-radius: 999px;
                font-size: 0.76rem;
                border: 1px solid #bfdbfe;
                color: #1d4ed8;
                background: #eff6ff;
            }
            .insight-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
                gap: 1rem;
                margin-bottom: 1.5rem;
            }
            .insight-card {
                background: #fff;
                border: 2px solid #e5e7eb;
                border-radius: 1rem;
                padding: 1rem;
            }
            .insight-card h4 {
                margin: 0 0 0.75rem 0;
                font-size: 0.96rem;
                color: #111827;
            }
            .metric-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
                gap: 1rem;
                margin-bottom: 1rem;
            }
            .metric-box {
                background: #ffffff;
                border: 2px solid #e5e7eb;
                border-radius: 0.85rem;
                padding: 1rem;
            }
            .metric-box .k {
                color: #64748b;
                font-size: 0.8rem;
                margin-bottom: 0.35rem;
            }
            .metric-box .v {
                color: #0f172a;
                font-size: 1.5rem;
                font-weight: 800;
            }
            @media (max-width: 1024px) {
                .sidebar {
                    width: 240px;
                    padding: 1.5rem 1rem;
                }
                .main-content {
                    margin-left: 240px;
                    width: calc(100% - 240px);
                    padding: 1.5rem;
                }
                .stats-grid {
                    grid-template-columns: repeat(2, 1fr);
                }
            }
            @media (max-width: 768px) {
                .sidebar {
                    width: 100%;
                    height: auto;
                    border-right: none;
                    border-bottom: 2px solid #e5e7eb;
                    padding: 1rem;
                    position: relative;
                }
                .main-content {
                    margin-left: 0;
                    width: 100%;
                    padding: 1rem;
                }
                .stats-grid {
                    grid-template-columns: 1fr;
                }
                .header-actions {
                    flex-direction: column;
                }
                .search-box {
                    width: 100%;
                }
                .filter-row {
                    grid-template-columns: 1fr;
                }
            }
        </style>
    </head>
    <body>
        <div class="sidebar">
            <h1>NexLabs</h1>
            <div class="nav-item active" onclick="switchTab('overview')">◻ Dashboard</div>
            <div class="nav-item" onclick="switchTab('users')">◯ User Management</div>
            <div class="nav-item" onclick="switchTab('activity')">◆ Activity Log</div>
            <div class="nav-item" onclick="switchTab('aiAudit')">⬢ AI Audit</div>
            <div class="nav-item" onclick="switchTab('aiTrends')">◈ AI Daily Trends</div>
            <div class="nav-item" onclick="switchTab('aiInfra')">⬡ AI Infrastructure</div>
            <div class="nav-item" onclick="switchTab('settings')">◊ Settings</div>
        </div>

        <div class="main-content">
            <div class="alert success" id="successAlert"></div>
            <div class="alert error" id="errorAlert"></div>

            <!-- Dashboard Tab -->
            <div id="overview" class="tab-content active">
                <div class="page-header">
                    <h2>Dashboard</h2>
                    <div class="header-actions">
                        <button class="btn btn-primary" onclick="loadDashboard()">↻ Refresh</button>
                    </div>
                </div>

                <div class="stats-grid" id="statsGrid">
                    <div style="text-align: center; color: #6b7280; padding: 2rem;">Loading...</div>
                </div>

                <div class="section">
                    <div class="section-title">≡ Recent Users</div>
                    <div class="table-container">
                        <table class="table" id="recentTable">
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Email</th>
                                    <th>Role</th>
                                    <th>Joined</th>
                                </tr>
                            </thead>
                            <tbody id="recentTableBody"></tbody>
                        </table>
                    </div>
                </div>

                <div class="section">
                    <div class="section-title">◉ System Insights</div>
                    <div class="insight-grid">
                        <div class="insight-card">
                            <h4>User Role Distribution</h4>
                            <div class="mini-chart" id="overviewRoleChart"></div>
                        </div>
                        <div class="insight-card">
                            <h4>Activity Action Distribution</h4>
                            <div class="mini-chart" id="overviewActionChart"></div>
                        </div>
                        <div class="insight-card">
                            <h4>HTTP Status Distribution</h4>
                            <div class="mini-chart" id="overviewStatusChart"></div>
                        </div>
                        <div class="insight-card">
                            <h4>AI Infrastructure Counts</h4>
                            <div class="mini-chart" id="overviewInfraChart"></div>
                        </div>
                        <div class="insight-card">
                            <h4>Daily Log Volume (14 days)</h4>
                            <div class="mini-chart" id="overviewDailyLogChart"></div>
                        </div>
                        <div class="insight-card">
                            <h4>Pipeline Step Snapshot</h4>
                            <div class="table-container">
                                <table class="table">
                                    <thead>
                                        <tr>
                                            <th>Step</th>
                                            <th>Count</th>
                                            <th>Err</th>
                                        </tr>
                                    </thead>
                                    <tbody id="overviewStepTableBody"></tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- User Management Tab -->
            <div id="users" class="tab-content">
                <div class="page-header">
                    <h2>User Management</h2>
                    <div class="header-actions">
                        <input type="text" class="search-box" id="userSearch" placeholder="Search users..." onkeyup="filterUsers()">
                        <button class="btn btn-primary" onclick="openAddUserModal()">+ Add User</button>
                    </div>
                </div>

                <div class="table-container">
                    <table class="table">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Email</th>
                                <th>Role</th>
                                <th>Status</th>
                                <th>Joined</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="usersTableBody"></tbody>
                    </table>
                </div>
            </div>

            <!-- Activity Log Tab -->
            <div id="activity" class="tab-content">
                <div class="page-header">
                    <h2>Activity Log</h2>
                    <div class="header-actions">
                        <button class="btn btn-primary" onclick="loadActivityLog()">↻ Refresh</button>
                    </div>
                </div>

                <div class="filter-row">
                    <input type="text" class="search-box" id="activitySearch" placeholder="Search by action/method/path...">
                    <select class="select-box" id="activityAction">
                        <option value="">All Actions</option>
                        <option value="http_request">http_request</option>
                        <option value="admin_assign_role">admin_assign_role</option>
                        <option value="resume_analysis_requested">resume_analysis_requested</option>
                        <option value="resume_analysis_completed">resume_analysis_completed</option>
                        <option value="resume_analysis_rejected">resume_analysis_rejected</option>
                        <option value="resume_analysis_failed">resume_analysis_failed</option>
                        <option value="resume_pipeline_step">resume_pipeline_step</option>
                    </select>
                    <select class="select-box" id="activityStatus">
                        <option value="">All Status</option>
                        <option value="2xx">2xx</option>
                        <option value="4xx">4xx</option>
                        <option value="5xx">5xx</option>
                        <option value="200">200</option>
                        <option value="400">400</option>
                        <option value="401">401</option>
                        <option value="403">403</option>
                        <option value="404">404</option>
                        <option value="429">429</option>
                        <option value="500">500</option>
                    </select>
                    <button class="btn btn-primary" onclick="loadActivityLog()">Apply</button>
                    <button class="btn" style="background:#e5e7eb;color:#111827;" onclick="resetActivityFilters()">Reset</button>
                </div>

                <div class="activity-meta">
                    <span id="activitySummaryText">Loading activity logs...</span>
                    <span class="activity-auto" id="activityAutoRefreshIndicator">Auto-refresh: off</span>
                </div>

                <div class="table-container">
                    <table class="table">
                        <thead>
                            <tr>
                                <th>User</th>
                                <th>Action</th>
                                <th>Timestamp</th>
                                <th>Details</th>
                            </tr>
                        </thead>
                        <tbody id="activityTableBody">
                            <tr><td colspan="4" style="text-align: center; color: #6b7280; padding: 2rem;">No activity logged yet</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Settings Tab -->
            <div id="settings" class="tab-content">
                <div class="page-header">
                    <h2>Settings</h2>
                </div>

                <div style="background: white; border-radius: 1rem; border: 2px solid #e5e7eb; padding: 2rem;">
                    <div style="margin-bottom: 2rem;">
                        <h3 style="margin-bottom: 1rem; color: #111827;">System Configuration</h3>
                        <div class="form-group">
                            <label>Auto-refresh Interval (seconds)</label>
                            <input type="number" id="refreshInterval" value="30" min="5" max="300">
                        </div>
                    </div>

                    <div style="border-top: 2px solid #f3f4f6; padding-top: 2rem;">
                        <h3 style="margin-bottom: 1rem; color: #111827;">Database</h3>
                        <button class="btn btn-primary" onclick="exportData()">⬇ Export Data</button>
                        <button class="btn btn-primary" style="background: #dc2626; margin-left: 1rem;" onclick="clearCache()">⊘ Clear Cache</button>
                    </div>
                </div>
            </div>

            <!-- AI Audit Tab -->
            <div id="aiAudit" class="tab-content">
                <div class="page-header">
                    <h2>AI Audit Dashboard</h2>
                    <div class="header-actions">
                        <button class="btn btn-primary" onclick="loadAIAudit()">↻ Refresh</button>
                    </div>
                </div>

                <div class="metric-grid" id="aiAuditMetrics">
                    <div class="metric-box"><div class="k">Loading...</div><div class="v">...</div></div>
                </div>

                <div class="section">
                    <div class="section-title">⚙ Step Performance</div>
                    <div class="table-container">
                        <table class="table">
                            <thead>
                                <tr>
                                    <th>Step</th>
                                    <th>Count</th>
                                    <th>Avg Duration (ms)</th>
                                    <th>Errors</th>
                                </tr>
                            </thead>
                            <tbody id="aiStepTableBody"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- AI Trends Tab -->
            <div id="aiTrends" class="tab-content">
                <div class="page-header">
                    <h2>AI Daily Trends</h2>
                    <div class="header-actions">
                        <button class="btn btn-primary" onclick="loadAITrends()">↻ Refresh</button>
                    </div>
                </div>

                <div class="section">
                    <div class="section-title">📈 Token / Cost / Error Rate</div>
                    <div class="mini-chart" id="dailyTrendChart"></div>
                </div>

                <div class="table-container">
                    <table class="table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Tokens</th>
                                <th>Cost (USD)</th>
                                <th>Logs</th>
                                <th>Error Rate</th>
                            </tr>
                        </thead>
                        <tbody id="dailyMetricsBody"></tbody>
                    </table>
                </div>
            </div>

            <!-- AI Infra Tab -->
            <div id="aiInfra" class="tab-content">
                <div class="page-header">
                    <h2>AI Infrastructure</h2>
                    <div class="header-actions">
                        <button class="btn btn-primary" onclick="loadAIInfra()">↻ Refresh</button>
                    </div>
                </div>

                <div class="metric-grid" id="aiInfraMetrics">
                    <div class="metric-box"><div class="k">Loading...</div><div class="v">...</div></div>
                </div>

                <div class="section">
                    <div class="section-title">🛰 Recent Monitor Logs</div>
                    <div class="table-container">
                        <table class="table">
                            <thead>
                                <tr>
                                    <th>Job</th>
                                    <th>Variance</th>
                                    <th>Drift</th>
                                    <th>Created</th>
                                </tr>
                            </thead>
                            <tbody id="aiMonitorBody"></tbody>
                        </table>
                    </div>
                </div>

                <div class="section">
                    <div class="section-title">🛡 Governance Logs</div>
                    <div class="table-container">
                        <table class="table">
                            <thead>
                                <tr>
                                    <th>Job</th>
                                    <th>Avg Score</th>
                                    <th>Fairness</th>
                                    <th>Drift</th>
                                </tr>
                            </thead>
                            <tbody id="aiGovernanceBody"></tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>

        <!-- Edit User Modal -->
        <div class="modal" id="editModal">
            <div class="modal-content">
                <h3 style="margin-bottom: 1.5rem;">Edit User</h3>
                <div class="form-group">
                    <label>Name</label>
                    <input type="text" id="editName" readonly>
                </div>
                <div class="form-group">
                    <label>Email</label>
                    <input type="email" id="editEmail" readonly>
                </div>
                <div class="form-group">
                    <label>Role</label>
                    <select id="editRole">
                        <option value="user">User</option>
                        <option value="student">Student</option>
                        <option value="university">University</option>
                        <option value="admin">Admin</option>
                    </select>
                </div>
                <div style="display: flex; gap: 1rem;">
                    <button class="btn btn-primary" style="flex: 1;" onclick="saveUserChanges()">Save Changes</button>
                    <button class="btn" style="flex: 1; background: #e5e7eb; color: #111827;" onclick="closeEditModal()">Cancel</button>
                </div>
            </div>
        </div>

        <script>
            let allUsers = [];
            let currentPage = 'overview';
            let activityAutoRefreshTimer = null;
            const ACTIVITY_REFRESH_INTERVAL_MS = 12000;

            function escapeHtml(value) {
                return String(value || '')
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#039;');
            }

            function renderMiniBars(containerId, items, valueFormatter) {
                const container = document.getElementById(containerId);
                if (!container) return;

                const safeItems = (items || []).filter((item) => Number(item.value || 0) >= 0).slice(0, 8);
                if (!safeItems.length) {
                    container.innerHTML = '<div style="color:#64748b;">No data</div>';
                    return;
                }

                const maxValue = Math.max(1, ...safeItems.map((item) => Number(item.value || 0)));
                container.innerHTML = safeItems.map((item) => {
                    const width = Math.max(6, Math.round((Number(item.value || 0) / maxValue) * 100));
                    const label = escapeHtml(item.label || '-');
                    const valueText = valueFormatter ? valueFormatter(item.value) : Number(item.value || 0).toLocaleString();
                    return '<div class="bar-wrap">' +
                        '<div style="font-size:0.78rem;color:#64748b;margin-bottom:0.3rem;">' + label + '</div>' +
                        '<div class="bar" style="width:' + width + '%"></div>' +
                        '<div style="font-size:0.78rem;color:#0f172a;">' + valueText + '</div>' +
                        '</div>';
                }).join('');
            }

            function setActivityAutoRefreshIndicator(active) {
                const indicator = document.getElementById('activityAutoRefreshIndicator');
                if (!indicator) return;
                indicator.textContent = active ? 'Auto-refresh: every 12s' : 'Auto-refresh: off';
            }

            function startActivityAutoRefresh() {
                if (activityAutoRefreshTimer) return;
                setActivityAutoRefreshIndicator(true);
                activityAutoRefreshTimer = setInterval(() => {
                    if (currentPage === 'activity') {
                        loadActivityLog(true);
                    }
                }, ACTIVITY_REFRESH_INTERVAL_MS);
            }

            function stopActivityAutoRefresh() {
                if (activityAutoRefreshTimer) {
                    clearInterval(activityAutoRefreshTimer);
                    activityAutoRefreshTimer = null;
                }
                setActivityAutoRefreshIndicator(false);
            }

            async function loadOverviewInsights(stats) {
                try {
                    const [overviewRes, trendRes, infraRes, activityRes] = await Promise.all([
                        fetch('/api/admin/ai/overview?days=14'),
                        fetch('/api/admin/ai/daily-metrics?days=14'),
                        fetch('/api/admin/ai/infra'),
                        fetch('/api/admin/activity-logs?limit=200')
                    ]);

                    const [overview, trends, infra, activity] = await Promise.all([
                        overviewRes.json(),
                        trendRes.json(),
                        infraRes.json(),
                        activityRes.json()
                    ]);

                    const roleItems = Object.entries((stats && stats.roles) || {}).map(([label, value]) => ({ label, value }));
                    renderMiniBars('overviewRoleChart', roleItems);

                    const actionItems = ((overview.data && overview.data.topActions) || []).map((row) => ({
                        label: row._id || '-',
                        value: row.count || 0
                    }));
                    renderMiniBars('overviewActionChart', actionItems);

                    const statusMap = {};
                    (((activity.data || {}).logs) || []).forEach((log) => {
                        const code = Number(log && log.metadata && log.metadata.statusCode);
                        if (!Number.isFinite(code)) return;
                        const key = String(code);
                        statusMap[key] = (statusMap[key] || 0) + 1;
                    });
                    const statusItems = Object.entries(statusMap)
                        .sort((a, b) => Number(a[0]) - Number(b[0]))
                        .map(([label, value]) => ({ label, value }));
                    renderMiniBars('overviewStatusChart', statusItems);

                    const infraCounts = (((infra.data || {}).counts) || {});
                    const infraItems = [
                        { label: 'cache', value: infraCounts.cacheCount || 0 },
                        { label: 'weights', value: infraCounts.weightCount || 0 },
                        { label: 'monitor', value: infraCounts.monitorCount || 0 },
                        { label: 'governance', value: infraCounts.governanceCount || 0 }
                    ];
                    renderMiniBars('overviewInfraChart', infraItems);

                    const dailyItems = (((trends.data || {}).points) || []).map((point) => ({
                        label: point.date,
                        value: point.totalLogs || 0
                    }));
                    renderMiniBars('overviewDailyLogChart', dailyItems);

                    const stepRows = (((overview.data || {}).stepBreakdown) || []).slice(0, 8).map((row) =>
                        '<tr>' +
                        '<td><strong>' + escapeHtml(row._id || '-') + '</strong></td>' +
                        '<td>' + Number(row.count || 0) + '</td>' +
                        '<td>' + Number(row.errorCount || 0) + '</td>' +
                        '</tr>'
                    ).join('') || '<tr><td colspan="3" style="text-align:center;color:#64748b;">No step data</td></tr>';

                    document.getElementById('overviewStepTableBody').innerHTML = stepRows;
                } catch (error) {
                    ['overviewRoleChart', 'overviewActionChart', 'overviewStatusChart', 'overviewInfraChart', 'overviewDailyLogChart']
                        .forEach((id) => {
                            const node = document.getElementById(id);
                            if (node) node.innerHTML = '<div style="color:#b91c1c;">Failed to load</div>';
                        });
                    document.getElementById('overviewStepTableBody').innerHTML = '<tr><td colspan="3" style="text-align:center;color:#b91c1c;">Failed to load</td></tr>';
                }
            }

            function switchTab(tab) {
                document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
                document.getElementById(tab).classList.add('active');
                document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
                event.target.closest('.nav-item').classList.add('active');
                currentPage = tab;

                if (tab === 'activity') startActivityAutoRefresh();
                else stopActivityAutoRefresh();

                if (tab === 'overview') loadDashboard();
                else if (tab === 'users') loadUsersList();
                else if (tab === 'activity') loadActivityLog();
                else if (tab === 'aiAudit') loadAIAudit();
                else if (tab === 'aiTrends') loadAITrends();
                else if (tab === 'aiInfra') loadAIInfra();
            }

            async function loadDashboard() {
                try {
                    const response = await fetch('/api/admin/users');
                    const data = await response.json();

                    if (!data.success) throw new Error(data.error);

                    allUsers = data.users;
                    
                    const stats = data.stats;
                    const html = \`
                        <div class="stat-card">
                            <div class="stat-label">Total Users</div>
                            <div class="stat-value">\${stats.totalUsers}</div>
                        </div>
                        <div class="stat-card green">
                            <div class="stat-label">Created Today</div>
                            <div class="stat-value">\${stats.createdToday}</div>
                        </div>
                        <div class="stat-card orange">
                            <div class="stat-label">User Roles</div>
                            <div class="stat-value">\${Object.keys(stats.roles).length}</div>
                        </div>
                        <div class="stat-card purple">
                            <div class="stat-label">System Status</div>
                            <div class="stat-value">✓ Online</div>
                        </div>
                    \`;
                    document.getElementById('statsGrid').innerHTML = html;

                    // Recent Users
                    const recentHtml = data.users.slice(0, 5).map(user => \`
                        <tr>
                            <td><strong>\${user.displayName || user.name}</strong></td>
                            <td>\${user.email}</td>
                            <td><span class="badge badge-\${user.role.toLowerCase()}">\${user.role}</span></td>
                            <td>\${new Date(user.createdAt).toLocaleDateString()}</td>
                        </tr>
                    \`).join('');
                    document.getElementById('recentTableBody').innerHTML = recentHtml;
                    await loadOverviewInsights(stats);
                } catch (error) {
                    showAlert('error', 'Failed to load dashboard: ' + error.message);
                }
            }

            async function loadUsersList() {
                try {
                    const response = await fetch('/api/admin/users');
                    const data = await response.json();

                    allUsers = data.users;
                    displayUsersTable(allUsers);
                } catch (error) {
                    showAlert('error', 'Failed to load users: ' + error.message);
                }
            }

            function displayUsersTable(users) {
                const html = users.map(user => \`
                    <tr>
                        <td><strong>\${user.displayName || user.name}</strong></td>
                        <td>\${user.email}</td>
                        <td><span class="badge badge-\${user.role.toLowerCase()}">\${user.role}</span></td>
                        <td><span style="color: #059669; font-weight: 600;">Active</span></td>
                        <td>\${new Date(user.createdAt).toLocaleDateString()}</td>
                        <td>
                            <button class="btn btn-sm btn-edit" onclick="openEditModal('\${user.email}', '\${user.displayName || user.name}', '\${user.role}')">Edit</button>
                        </td>
                    </tr>
                \`).join('');
                document.getElementById('usersTableBody').innerHTML = html;
            }

            function filterUsers() {
                const search = document.getElementById('userSearch').value.toLowerCase();
                const filtered = allUsers.filter(user => 
                    user.email.toLowerCase().includes(search) || 
                    user.displayName.toLowerCase().includes(search)
                );
                displayUsersTable(filtered);
            }

            function openEditModal(email, name, role) {
                document.getElementById('editEmail').value = email;
                document.getElementById('editName').value = name;
                document.getElementById('editRole').value = role;
                document.getElementById('editModal').classList.add('active');
            }

            function closeEditModal() {
                document.getElementById('editModal').classList.remove('active');
            }

            async function saveUserChanges() {
                const email = document.getElementById('editEmail').value;
                const role = document.getElementById('editRole').value;

                try {
                    const response = await fetch('/api/admin/assign-role', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ email, role })
                    });

                    const result = await response.json();
                    if (!response.ok) throw new Error(result.message);

                    showAlert('success', 'User role updated successfully');
                    closeEditModal();
                    loadUsersList();
                } catch (error) {
                    showAlert('error', 'Failed to update user: ' + error.message);
                }
            }

            function openAddUserModal() {
                showAlert('success', 'User management features coming soon!');
            }

            function resetActivityFilters() {
                document.getElementById('activitySearch').value = '';
                document.getElementById('activityAction').value = '';
                document.getElementById('activityStatus').value = '';
                loadActivityLog();
            }

            async function loadActivityLog(isAutoRefresh = false) {
                try {
                    const search = document.getElementById('activitySearch')?.value?.trim() || '';
                    const actionFilter = document.getElementById('activityAction')?.value || '';
                    const statusFilter = document.getElementById('activityStatus')?.value || '';

                    const params = new URLSearchParams();
                    params.set('limit', '150');
                    if (search) params.set('search', search);
                    if (actionFilter) params.set('action', actionFilter);
                    if (/^\d{3}$/.test(statusFilter)) params.set('statusCode', statusFilter);

                    const response = await fetch('/api/admin/activity-logs?' + params.toString());
                    const data = await response.json();
                    if (!data.success) throw new Error(data.error || 'Unable to load activity logs');

                    let logs = data.data?.logs || [];

                    if (statusFilter === '2xx') {
                        logs = logs.filter((log) => {
                            const code = Number(log?.metadata?.statusCode);
                            return Number.isFinite(code) && code >= 200 && code < 300;
                        });
                    } else if (statusFilter === '4xx') {
                        logs = logs.filter((log) => {
                            const code = Number(log?.metadata?.statusCode);
                            return Number.isFinite(code) && code >= 400 && code < 500;
                        });
                    } else if (statusFilter === '5xx') {
                        logs = logs.filter((log) => {
                            const code = Number(log?.metadata?.statusCode);
                            return Number.isFinite(code) && code >= 500 && code < 600;
                        });
                    }

                    const rows = logs.map((log) => {
                        const user = log.userId || {};
                        const userLabel = user.displayName || user.name || user.email || 'System/Guest';
                        const action = log.action || '-';
                        const timestamp = log.createdAt ? new Date(log.createdAt).toLocaleString() : '-';
                        const details = log.metadata?.method && log.metadata?.path
                            ? (log.metadata.method + ' ' + log.metadata.path + ' · ' + (log.metadata.statusCode || '-'))
                            : JSON.stringify(log.metadata || {}).slice(0, 120);

                        return '<tr>' +
                            '<td><strong>' + userLabel + '</strong></td>' +
                            '<td>' + action + '</td>' +
                            '<td>' + timestamp + '</td>' +
                            '<td>' + details + '</td>' +
                            '</tr>';
                    }).join('') || '<tr><td colspan="4" style="text-align: center; color: #6b7280; padding: 2rem;">No activity logs</td></tr>';

                    document.getElementById('activityTableBody').innerHTML = rows;

                    const total = Number(data.data?.total || logs.length);
                    const summaryText = 'Showing ' + logs.length + ' logs' + (total ? ' (total ' + total + ')' : '');
                    const lastUpdated = new Date().toLocaleTimeString();
                    document.getElementById('activitySummaryText').textContent = summaryText + ' · Last updated ' + lastUpdated;

                    if (!isAutoRefresh) {
                        setActivityAutoRefreshIndicator(currentPage === 'activity');
                    }
                } catch (error) {
                    showAlert('error', 'Failed to load activity logs: ' + error.message);
                }
            }

            async function loadAIAudit() {
                try {
                    const response = await fetch('/api/admin/ai/overview?days=7');
                    const data = await response.json();
                    if (!data.success) throw new Error(data.error || 'Unable to load AI audit data');

                    const d = data.data;
                    document.getElementById('aiAuditMetrics').innerHTML = 
                        '<div class="metric-box"><div class="k">Total Logs</div><div class="v">' + (d.summary.totalLogs || 0) + '</div></div>' +
                        '<div class="metric-box"><div class="k">Total Tokens</div><div class="v">' + (d.summary.totalTokens || 0).toLocaleString() + '</div></div>' +
                        '<div class="metric-box"><div class="k">Total Cost</div><div class="v">$' + Number(d.summary.totalCost || 0).toFixed(4) + '</div></div>' +
                        '<div class="metric-box"><div class="k">Avg Score</div><div class="v">' + Number((d.analysisStats.avgScore || 0)).toFixed(1) + '</div></div>';

                    const stepRows = (d.stepBreakdown || []).map((row) =>
                        '<tr>' +
                        '<td><strong>' + (row._id || '-') + '</strong></td>' +
                        '<td>' + (row.count || 0) + '</td>' +
                        '<td>' + Math.round(row.avgDurationMs || 0) + '</td>' +
                        '<td>' + (row.errorCount || 0) + '</td>' +
                        '</tr>'
                    ).join('') || '<tr><td colspan="4" style="text-align:center;color:#64748b;">No step logs</td></tr>';

                    document.getElementById('aiStepTableBody').innerHTML = stepRows;
                } catch (error) {
                    showAlert('error', 'Failed to load AI audit: ' + error.message);
                }
            }

            async function loadAITrends() {
                try {
                    const response = await fetch('/api/admin/ai/daily-metrics?days=14');
                    const data = await response.json();
                    if (!data.success) throw new Error(data.error || 'Unable to load AI trends');

                    const points = data.data.points || [];
                    const maxTokens = Math.max(1, ...points.map((p) => p.totalTokens || 0));

                    const chartHtml = points.map((p) => {
                        const tokenWidth = Math.max(5, Math.round(((p.totalTokens || 0) / maxTokens) * 100));
                        return '<div class="bar-wrap">' +
                            '<div style="font-size:0.78rem;color:#64748b;margin-bottom:0.3rem;">' + p.date + '</div>' +
                            '<div class="bar" style="width:' + tokenWidth + '%"></div>' +
                            '<div style="font-size:0.78rem;color:#0f172a;">T ' + (p.totalTokens || 0) + ' | $' + Number(p.totalCost || 0).toFixed(4) + ' | E ' + Number(p.errorRate || 0).toFixed(1) + '%</div>' +
                            '</div>';
                    }).join('') || '<div style="color:#64748b;">No daily data</div>';

                    document.getElementById('dailyTrendChart').innerHTML = chartHtml;

                    const bodyHtml = points.map((p) =>
                        '<tr>' +
                        '<td><strong>' + p.date + '</strong></td>' +
                        '<td>' + (p.totalTokens || 0).toLocaleString() + '</td>' +
                        '<td>$' + Number(p.totalCost || 0).toFixed(6) + '</td>' +
                        '<td>' + (p.totalLogs || 0) + '</td>' +
                        '<td>' + Number(p.errorRate || 0).toFixed(2) + '%</td>' +
                        '</tr>'
                    ).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748b;">No daily metrics</td></tr>';

                    document.getElementById('dailyMetricsBody').innerHTML = bodyHtml;
                } catch (error) {
                    showAlert('error', 'Failed to load AI trends: ' + error.message);
                }
            }

            async function loadAIInfra() {
                try {
                    const response = await fetch('/api/admin/ai/infra');
                    const data = await response.json();
                    if (!data.success) throw new Error(data.error || 'Unable to load AI infra');

                    const d = data.data;
                    document.getElementById('aiInfraMetrics').innerHTML = 
                        '<div class="metric-box"><div class="k">AI Cache Entries</div><div class="v">' + (d.counts.cacheCount || 0) + '</div></div>' +
                        '<div class="metric-box"><div class="k">Weight Matrices</div><div class="v">' + (d.counts.weightCount || 0) + '</div></div>' +
                        '<div class="metric-box"><div class="k">Monitor Logs</div><div class="v">' + (d.counts.monitorCount || 0) + '</div></div>' +
                        '<div class="metric-box"><div class="k">Governance Logs</div><div class="v">' + (d.counts.governanceCount || 0) + '</div></div>';

                    document.getElementById('aiMonitorBody').innerHTML = (d.recentMonitor || []).map((r) =>
                        '<tr>' +
                        '<td><strong>' + r.jobId + '</strong></td>' +
                        '<td>' + Number(r.variance || 0).toFixed(2) + '</td>' +
                        '<td>' + (r.driftFlag ? '⚠ Drift' : '✓ Normal') + '</td>' +
                        '<td>' + new Date(r.createdAt).toLocaleString() + '</td>' +
                        '</tr>'
                    ).join('') || '<tr><td colspan="4" style="text-align:center;color:#64748b;">No monitor logs</td></tr>';

                    document.getElementById('aiGovernanceBody').innerHTML = (d.recentGovernance || []).map((r) =>
                        '<tr>' +
                        '<td><strong>' + r.jobId + '</strong></td>' +
                        '<td>' + Number(r.avgScore || 0).toFixed(2) + '</td>' +
                        '<td>' + Number(r.fairnessIndex || 0).toFixed(2) + '</td>' +
                        '<td>' + (r.driftFlag ? '⚠ Drift' : '✓ Normal') + '</td>' +
                        '</tr>'
                    ).join('') || '<tr><td colspan="4" style="text-align:center;color:#64748b;">No governance logs</td></tr>';
                } catch (error) {
                    showAlert('error', 'Failed to load AI infra: ' + error.message);
                }
            }

            function exportData() {
                showAlert('success', 'Data export feature coming soon!');
            }

            function clearCache() {
                showAlert('success', 'Cache cleared successfully');
            }

            function showAlert(type, message) {
                const alert = document.getElementById(type === 'success' ? 'successAlert' : 'errorAlert');
                alert.textContent = message;
                alert.classList.add('show');
                setTimeout(() => alert.classList.remove('show'), 4000);
            }

            // Load on page load
            loadDashboard();
            setActivityAutoRefreshIndicator(false);
            // Auto-refresh
            setInterval(() => {
                if (currentPage === 'overview') {
                    loadDashboard();
                }
            }, 30000);
        </script>
    </body>
    </html>
    `);
});

// Connect MongoDB Local
mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log('✅ MongoDB Local Connected');
        scheduleBiasAuditIfEnabled();
    })
    .catch(err => console.log('❌ MongoDB Error:', err.message));

// --- API ROUTES ---

// 1. Register API
app.post('/api/auth/register', async (req, res) => {
    try {
        const { firstName, lastName, email, password, displayName } = req.body;
        
        const existingUser = await User.findOne({ email });
        if (existingUser) return res.status(400).json({ message: "อีเมลนี้ถูกใช้งานแล้ว" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const combinedName = `${(firstName || '').trim()} ${(lastName || '').trim()}`.trim();
        const newUser = await User.create({ 
            firstName: firstName || '',
            lastName: lastName || '',
            name: combinedName || email.split('@')[0],
            displayName: displayName || combinedName || email.split('@')[0],
            email, 
            password: hashedPassword 
        });

        res.status(201).json({ message: "สมัครสมาชิกสำเร็จ", user: { id: newUser._id, name: newUser.name, displayName: newUser.displayName, firstName: newUser.firstName, lastName: newUser.lastName, email: newUser.email } });
    } catch (error) {
        res.status(500).json({ message: "เกิดข้อผิดพลาดในการสมัครสมาชิก", error: error.message });
    }
});

// 2. Login API
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        
        const user = await User.findOne({ email });
        if (!user) return res.status(404).json({ message: "ไม่พบผู้ใช้งานนี้" });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ message: "รหัสผ่านไม่ถูกต้อง" });

        const token = jwt.sign({ id: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });

        res.json({ 
            message: "เข้าสู่ระบบสำเร็จ", 
            token,
            user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role, avatar: user.avatar } 
        });
    } catch (error) {
        res.status(500).json({ message: "เกิดข้อผิดพลาดในการเข้าสู่ระบบ" });
    }
});

// 3. SSO Login API
app.post('/api/auth/sso-login', async (req, res) => {
    try {
        const { email } = req.body;
        
        let user = await User.findOne({ email });
        
        if (!user) {
            const prefix = email.split('@')[0];
            user = await User.create({ 
                firstName: prefix,
                lastName: '',
                name: prefix,
                displayName: prefix,
                email,
                password: await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10), 
                role: 'student'
            });
        }

        const token = jwt.sign({ id: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });

        res.json({ 
            message: "SSO เข้าสู่ระบบสำเร็จ", 
            token,
            user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role } 
        });
    } catch (error) {
        res.status(500).json({ message: "เกิดข้อผิดพลาดใน SSO" });
    }
});

// 4. Verify Token API
app.get('/api/auth/verify', (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: "ไม่พบ token" });

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        res.json({ valid: true, user: decoded });
    } catch (error) {
        res.status(401).json({ message: "Token ไม่ถูกต้อง" });
    }
});

// 4b. Get current user (from token)
app.get('/api/auth/me', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'Not authenticated' });
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select('-password');
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json({ success: true, user });
    } catch (err) {
        console.error('Get current user error', err);
        res.status(401).json({ message: 'Invalid token' });
    }
});

// 6. Update Profile (protected)
app.put('/api/auth/profile', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'Not authenticated' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const userId = decoded.id;
        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const { firstName, lastName, displayName, position, avatar, publicEnabled, bio, tools, featuredResume, templatePreview, location } = req.body;

        if (firstName !== undefined) user.firstName = firstName;
        if (lastName !== undefined) user.lastName = lastName;
        if (displayName !== undefined) user.displayName = displayName;
        if (position !== undefined) user.position = position;
        if (avatar !== undefined) user.avatar = avatar;
        if (publicEnabled !== undefined) user.publicEnabled = !!publicEnabled;
        if (bio !== undefined) user.bio = bio;
        if (tools !== undefined) user.tools = Array.isArray(tools) ? tools : (typeof tools === 'string' ? tools.split(',').map((s) => s.trim()).filter(Boolean) : []);
        if (featuredResume !== undefined) user.featuredResume = featuredResume;
        if (templatePreview !== undefined) user.templatePreview = templatePreview;
        if (location !== undefined) user.location = location;

        if ((firstName || lastName) && !(displayName && displayName.trim())) {
            user.name = `${(firstName || user.firstName || '').trim()} ${(lastName || user.lastName || '').trim()}`.trim();
        }

        await user.save();

        res.json({ message: 'Profile updated', user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, avatar: user.avatar, position: user.position, role: user.role, bio: user.bio, tools: user.tools, featuredResume: user.featuredResume, templatePreview: user.templatePreview, publicEnabled: user.publicEnabled, views: user.views, location: user.location } });
    } catch (error) {
        console.error('Profile Update Error:', error);
        res.status(401).json({ message: 'Could not update profile' });
    }
});

// 5. Google Login API
app.post('/api/auth/google-login', async (req, res) => {
    try {
        const { token } = req.body; 

        const googleRes = await axios.get(`https://www.googleapis.com/oauth2/v3/userinfo`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        
        const { name, email, sub, given_name, family_name } = googleRes.data;

        let user = await User.findOne({ email });
        if (!user) {
            const randomPassword = crypto.randomBytes(16).toString('hex');
            const hashedPassword = await bcrypt.hash(randomPassword, 10);
            const f = (given_name || name || '').split(' ')[0] || '';
            const l = (family_name || (name || '').split(' ').slice(1).join(' ')) || '';
            user = await User.create({
                firstName: f,
                lastName: l,
                name: `${(f || '').trim()} ${(l || '').trim()}`.trim() || name,
                displayName: name || email.split('@')[0],
                email: email,
                password: hashedPassword,
                role: 'GoogleUser'
            });
        }

        const jwtToken = jwt.sign({ id: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });

        res.json({ message: "Success", token: jwtToken, user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role, avatar: user.avatar } });

    } catch (error) {
        console.error("Google Error:", error.response?.data || error.message);
        res.status(401).json({ message: "Invalid Google Token" });
    }
});

// Public users list
app.get('/api/users/public', async (req, res) => {
    try {
        const users = await User.find({ publicEnabled: true }).select('displayName firstName lastName avatar position bio tools featuredResume templatePreview views location');
        res.json({ success: true, data: users });
    } catch (err) {
        console.error('Get public users error', err);
        res.status(500).json({ success: false, message: 'Could not load public users' });
    }
});

// Public users with normalized shape for member cards
app.get('/api/users/public-full', async (req, res) => {
    try {
        const users = await User.find({ publicEnabled: true }).select('displayName firstName lastName avatar position bio tools featuredResume templatePreview views location');
        const results = users.map((u) => ({
            id: u._id,
            displayName: u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim(),
            avatar: u.avatar,
            position: u.position,
            bio: u.bio || '',
            tools: u.tools || [],
            featuredResume: u.featuredResume || '',
            templatePreview: u.templatePreview || '',
            views: u.views || 0,
            location: u.location || '',
            resume: null,
        }));
        res.json({ success: true, data: results });
    } catch (err) {
        console.error('Get public users full error', err);
        res.status(500).json({ success: false, message: 'Could not load public users (full)' });
    }
});

// Public trust metrics for homepage badge
app.get('/api/users/trust-metrics', async (req, res) => {
    try {
        const [totalUsers, usersWithAvatars] = await Promise.all([
            User.countDocuments({}),
            User.find({
                avatar: { $exists: true, $nin: ['', null] },
            })
                .select('avatar')
                .lean(),
        ]);

        const avatars = usersWithAvatars
            .map((u) => String(u.avatar || '').trim())
            .filter(Boolean);

        const uniqueAvatars = [...new Set(avatars)];

        // Fisher-Yates shuffle to randomize avatar order each request.
        for (let i = uniqueAvatars.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            const temp = uniqueAvatars[i];
            uniqueAvatars[i] = uniqueAvatars[j];
            uniqueAvatars[j] = temp;
        }

        res.json({
            success: true,
            data: {
                totalUsers,
                avatars: uniqueAvatars.slice(0, 12),
            },
        });
    } catch (err) {
        console.error('Get trust metrics error', err);
        res.status(500).json({ success: false, message: 'Could not load trust metrics' });
    }
});

// Increment user profile views (public endpoint)
app.post('/api/users/:id/view', async (req, res) => {
    try {
        const id = req.params.id;
        if (!id) return res.status(400).json({ success: false, message: 'User id required' });
        const updated = await User.findByIdAndUpdate(id, { $inc: { views: 1 } }, { new: true }).select('views');
        if (!updated) return res.status(404).json({ success: false, message: 'User not found' });
        res.json({ success: true, views: updated.views });
    } catch (err) {
        console.error('Increment view error', err);
        res.status(500).json({ success: false, message: 'Could not increment view' });
    }
});

// Get single public user
app.get('/api/users/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const u = await User.findById(id).select('displayName firstName lastName avatar position bio tools featuredResume templatePreview views location');
        if (!u) return res.status(404).json({ success: false, message: 'User not found' });
        res.json({ success: true, data: u });
    } catch (err) {
        console.error('Get user error', err);
        res.status(500).json({ success: false, message: 'Could not load user' });
    }
});

// === UNIVERSITY DATA ENDPOINTS ===

// Get all universities
app.get('/api/universities', async (req, res) => {
    try {
        const universities = await University.find({ isActive: true }).sort({ name: 1 }).select('-adminId');
        res.json({ success: true, data: universities });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get single university with stats
app.get('/api/universities/:id', async (req, res) => {
    try {
        const university = await University.findById(req.params.id);
        if (!university) return res.status(404).json({ success: false, error: 'University not found' });

        const programs = await Program.find({ universityId: req.params.id });
        const students = await UniversityStudent.find({ universityId: req.params.id });

        res.json({ 
            success: true, 
            data: {
                ...university.toObject(),
                programs,
                studentCount: students.length,
                programCount: programs.length
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get all programs
app.get('/api/programs', async (req, res) => {
    try {
        const universityId = req.query.universityId;
        const query = universityId ? { universityId } : {};
        const programs = await Program.find(query).populate('universityId', 'name shortName');

        // If a university has no direct program records, generate a fallback list from
        // frequently used faculty/major combinations in the overall database.
        if (universityId && programs.length === 0) {
            const samplePrograms = await Program.find({ isActive: true })
                .select('name code level duration faculty')
                .lean();

            const facultyBuckets = new Map();
            for (const program of samplePrograms) {
                const facultyName = Array.isArray(program.faculty) && program.faculty[0]
                    ? program.faculty[0]
                    : 'General';

                if (!facultyBuckets.has(facultyName)) {
                    facultyBuckets.set(facultyName, new Set());
                }
                facultyBuckets.get(facultyName).add(program.name);
            }

            const fallbackPrograms = [];
            for (const [facultyName, majors] of facultyBuckets.entries()) {
                Array.from(majors)
                    .sort((a, b) => a.localeCompare(b, 'th', { sensitivity: 'base' }))
                    .slice(0, 12)
                    .forEach((majorName, index) => {
                        fallbackPrograms.push({
                            _id: `fallback-${facultyName}-${index}`,
                            name: majorName,
                            code: 'N/A',
                            level: 'Bachelor',
                            duration: 4,
                            faculty: [facultyName],
                            isFallback: true,
                        });
                    });
            }

            return res.json({
                success: true,
                data: fallbackPrograms,
                meta: {
                    fallback: true,
                    message: 'No university-specific programs found. Returning fallback faculty-major data.',
                },
            });
        }

        res.json({ success: true, data: programs });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get university students
app.get('/api/university-students', async (req, res) => {
    try {
        const universityId = req.query.universityId;
        const query = universityId ? { universityId } : {};
        const students = await UniversityStudent.find(query)
            .populate('studentId', 'displayName email')
            .populate('universityId', 'name shortName')
            .populate('programId', 'name code');
        res.json({ success: true, data: students });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get university dashboard data - PUBLIC VERSION (no token required)
app.get('/api/university/dashboard-public', async (req, res) => {
    try {
        const universities = await University.find({ isActive: true });
        const programs = await Program.find();
        const students = await UniversityStudent.find();

        const stats = {
            universityCount: universities.length,
            totalPrograms: programs.length,
            totalStudents: students.length,
            stats: {
                students: students.length,
                activeSessions: Math.floor(Math.random() * 10) + 5,
            }
        };

        const data = {
            welcome: 'Welcome to University Dashboard',
            universities,
            programs,
            students,
            stats,
            metrics: {
                readinessPercent: 85,
                activeUsers: students.length,
                resumesCreated: Math.floor(students.length * 1.5),
                interviews: Math.floor(students.length * 0.7)
            }
        };
        res.json({ message: 'OK', data });
    } catch (err) {
        console.error('University dashboard error', err);
        res.status(500).json({ message: 'Could not load dashboard' });
    }
});

function normalizeFacultyText(value) {
    return String(value || '').trim().toLowerCase();
}

function normalizeSkillLabel(skill) {
    return String(skill || '')
        .trim()
        .toLowerCase()
        .replace(/[+]/g, 'plus')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const SOFT_SKILLS = new Set([
    'communication',
    'tone management',
    'presentation',
    'leadership',
    'teamwork',
    'collaboration',
    'critical thinking',
    'adaptability',
    'problem solving',
    'time management'
]);

function classifySkillType(skill) {
    const normalized = normalizeSkillLabel(skill);
    if (SOFT_SKILLS.has(normalized)) {
        return 'soft';
    }
    return 'hard';
}

function clampScore(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
        return null;
    }
    return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function averageScore(values) {
    if (!values.length) {
        return 0;
    }
    return Math.round((values.reduce((sum, n) => sum + n, 0) / values.length) * 10) / 10;
}

function extractScoreFromFinalOutput(finalOutput) {
    if (!finalOutput || typeof finalOutput !== 'object') {
        return null;
    }

    const directCandidates = [
        finalOutput.overallScore,
        finalOutput.rankingScore,
        finalOutput.matchScore,
        finalOutput.quickMetrics && finalOutput.quickMetrics.readinessScore
    ]
        .map(clampScore)
        .filter((score) => score !== null);

    if (directCandidates.length) {
        return directCandidates[0];
    }

    const collectionCandidates = [
        Array.isArray(finalOutput.jobResults) ? finalOutput.jobResults : [],
        Array.isArray(finalOutput.jobMatches) ? finalOutput.jobMatches : []
    ];

    for (const collection of collectionCandidates) {
        const scores = collection
            .map((item) => clampScore(item && (item.rankingScore || item.matchScore || item.readinessScore)))
            .filter((score) => score !== null);
        if (scores.length) {
            return averageScore(scores);
        }
    }

    return null;
}

function extractMissingSkills(finalOutput) {
    if (!finalOutput || typeof finalOutput !== 'object') {
        return [];
    }

    const collected = [];

    const topLevelArrays = [
        finalOutput.missingRequiredSkills,
        finalOutput.missingOptionalSkills,
        finalOutput.skill_gaps
    ];

    for (const arr of topLevelArrays) {
        if (Array.isArray(arr)) {
            collected.push(...arr);
        }
    }

    if (finalOutput.skillMapping && finalOutput.skillMapping.missing) {
        const missing = finalOutput.skillMapping.missing;
        if (Array.isArray(missing.required)) {
            collected.push(...missing.required);
        }
        if (Array.isArray(missing.optional)) {
            collected.push(...missing.optional);
        }
    }

    const nestedCollections = [
        Array.isArray(finalOutput.jobResults) ? finalOutput.jobResults : [],
        Array.isArray(finalOutput.jobMatches) ? finalOutput.jobMatches : []
    ];

    nestedCollections.forEach((jobs) => {
        jobs.forEach((job) => {
            if (Array.isArray(job && job.missingRequiredSkills)) {
                collected.push(...job.missingRequiredSkills);
            }
            if (Array.isArray(job && job.missingOptionalSkills)) {
                collected.push(...job.missingOptionalSkills);
            }
        });
    });

    return collected
        .map((s) => String(s || '').trim())
        .filter(Boolean);
}

function buildDefaultRadarData() {
    return [
        { skill: 'Docker', type: 'Hard', competent: 68, gap: 32 },
        { skill: 'Cloud AWS', type: 'Hard', competent: 60, gap: 40 },
        { skill: 'CI/CD', type: 'Hard', competent: 58, gap: 42 },
        { skill: 'Communication', type: 'Soft', competent: 72, gap: 28 },
        { skill: 'Tone Management', type: 'Soft', competent: 66, gap: 34 },
        { skill: 'Problem Solving', type: 'Soft', competent: 74, gap: 26 }
    ];
}

function formatMonthLabel(date) {
    return date.toLocaleDateString('en-US', { month: 'short' });
}

// Faculty Career Readiness Dashboard (real data + simulated fallback)
app.get('/api/university/faculty-dashboard', requireAuth, async (req, res) => {
    try {
        const user = await User.findById(req.userId).lean();
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        if (user.role !== 'university' && user.role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Access denied. University or Admin role required.' });
        }

        const requestedFaculty = String(req.query.faculty || 'Information & Communication Technology (ICT)').trim();
        const facultyKey = normalizeFacultyText(requestedFaculty);
        const months = Math.max(4, Math.min(parseInt(req.query.months || '5', 10), 8));

        const scopedUniversities = user.role === 'admin'
            ? await University.find().select('_id').lean()
            : await University.find({ adminId: req.userId }).select('_id').lean();

        const scopedUniversityIds = scopedUniversities.map((u) => u._id);
        const programQuery = scopedUniversityIds.length ? { universityId: { $in: scopedUniversityIds } } : {};
        const programs = await Program.find(programQuery).lean();

        const facultyPrograms = programs.filter((program) => {
            const faculties = Array.isArray(program.faculty) ? program.faculty : [];
            if (!faculties.length) {
                return false;
            }
            return faculties.some((f) => normalizeFacultyText(f).includes(facultyKey) || facultyKey.includes(normalizeFacultyText(f)));
        });

        const facultyProgramIds = new Set(facultyPrograms.map((p) => String(p._id)));
        const studentsQuery = scopedUniversityIds.length ? { universityId: { $in: scopedUniversityIds } } : {};
        const allStudents = await UniversityStudent.find(studentsQuery).lean();

        const facultyStudents = allStudents.filter((student) => {
            const byProgram = student.programId && facultyProgramIds.has(String(student.programId));
            const byMajor = normalizeFacultyText(student.major).includes(facultyKey);
            return Boolean(byProgram || byMajor);
        });

        const scopeStudentIds = Array.from(new Set(allStudents.map((s) => String(s.studentId)).filter(Boolean)));
        const facultyStudentIds = Array.from(new Set(facultyStudents.map((s) => String(s.studentId)).filter(Boolean)));

        const resumeAnalyses = scopeStudentIds.length
            ? await ResumeAnalysis.find({
                userId: { $in: scopeStudentIds },
                status: 'completed'
            })
                .select('userId finalOutput createdAt')
                .sort({ createdAt: -1 })
                .lean()
            : [];

        const latestScoreByUser = new Map();
        for (const analysis of resumeAnalyses) {
            const userId = String(analysis.userId || '');
            if (!userId || latestScoreByUser.has(userId)) {
                continue;
            }
            const score = extractScoreFromFinalOutput(analysis.finalOutput);
            if (score !== null) {
                latestScoreByUser.set(userId, score);
            }
        }

        const facultyScores = facultyStudentIds
            .map((id) => latestScoreByUser.get(id))
            .filter((score) => score !== undefined);
        const universityScores = scopeStudentIds
            .map((id) => latestScoreByUser.get(id))
            .filter((score) => score !== undefined);

        const facultyAverage = facultyScores.length ? averageScore(facultyScores) : 78;
        const universityAverage = universityScores.length ? averageScore(universityScores) : 72;
        const studentsAssessed = facultyScores.length;
        const studentsTotal = facultyStudentIds.length || 450;

        const last14Days = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
        const activeSessions = new Set(
            resumeAnalyses
                .filter((analysis) => facultyStudentIds.includes(String(analysis.userId)) && new Date(analysis.createdAt) >= last14Days)
                .map((analysis) => String(analysis.userId))
        ).size || 12;

        const hardGapFreq = new Map();
        const softGapFreq = new Map();

        for (const analysis of resumeAnalyses) {
            const userId = String(analysis.userId || '');
            if (!facultyStudentIds.includes(userId)) {
                continue;
            }
            const missingSkills = extractMissingSkills(analysis.finalOutput);
            missingSkills.forEach((skillRaw) => {
                const skill = String(skillRaw || '').trim();
                if (!skill) {
                    return;
                }
                const bucket = classifySkillType(skill) === 'soft' ? softGapFreq : hardGapFreq;
                bucket.set(skill, (bucket.get(skill) || 0) + 1);
            });
        }

        const topHardGaps = Array.from(hardGapFreq.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([skill, count]) => ({ skill, count, type: 'Hard' }));
        const topSoftGaps = Array.from(softGapFreq.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([skill, count]) => ({ skill, count, type: 'Soft' }));

        const radarSeed = buildDefaultRadarData();
        const radarData = radarSeed.map((entry) => {
            const source = entry.type === 'Hard' ? hardGapFreq : softGapFreq;
            const gapCount = source.get(entry.skill) || 0;
            const gapPct = studentsAssessed > 0
                ? Math.min(95, Math.max(5, Math.round((gapCount / studentsAssessed) * 100)))
                : entry.gap;
            return {
                skill: entry.skill,
                type: entry.type,
                gap: gapPct,
                competent: 100 - gapPct
            };
        });

        const trend = [];
        const now = new Date();
        for (let i = months - 1; i >= 0; i -= 1) {
            const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const monthEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);

            const monthScores = resumeAnalyses
                .filter((analysis) => {
                    const ts = new Date(analysis.createdAt);
                    return facultyStudentIds.includes(String(analysis.userId)) && ts >= monthStart && ts < monthEnd;
                })
                .map((analysis) => extractScoreFromFinalOutput(analysis.finalOutput))
                .filter((score) => score !== null);

            const postTest = monthScores.length ? averageScore(monthScores) : Math.max(55, Math.min(95, facultyAverage - 2 + (i % 3)));
            const delta = 7 + (i % 4);
            trend.push({
                month: formatMonthLabel(monthStart),
                preTest: Math.max(45, postTest - delta),
                postTest,
                simulated: monthScores.length === 0
            });
        }

        const userProfiles = facultyStudentIds.length
            ? await User.find({ _id: { $in: facultyStudentIds } }).select('name displayName firstName lastName').lean()
            : [];
        const profileMap = new Map(userProfiles.map((profile) => [String(profile._id), profile]));
        const programMap = new Map(programs.map((program) => [String(program._id), program]));

        const topTalent = facultyStudents
            .map((student) => {
                const studentId = String(student.studentId || '');
                const profile = profileMap.get(studentId) || {};
                const program = programMap.get(String(student.programId || '')) || {};
                const baseScore = latestScoreByUser.get(studentId) ?? 70;
                const gpa = Number(student.gpa);
                const gpaScore = Number.isFinite(gpa) ? Math.max(0, Math.min(100, (gpa / 4) * 100)) : 70;
                const overallScore = Math.round((baseScore * 0.8 + gpaScore * 0.2) * 10) / 10;

                const fullName =
                    profile.displayName ||
                    profile.name ||
                    `${profile.firstName || ''} ${profile.lastName || ''}`.trim() ||
                    'Student';

                return {
                    studentId,
                    name: fullName,
                    major: student.major || program.name || 'ICT',
                    overallScore,
                    resumeActionId: studentId,
                    interviewActionId: studentId
                };
            })
            .sort((a, b) => b.overallScore - a.overallScore)
            .slice(0, 5);

        const fallbackTopTalent = [
            { studentId: 'mock-1', name: 'Nicha Vong', major: 'Computer Engineering', overallScore: 94, resumeActionId: 'mock-1', interviewActionId: 'mock-1' },
            { studentId: 'mock-2', name: 'Krit M.', major: 'Information Systems', overallScore: 92, resumeActionId: 'mock-2', interviewActionId: 'mock-2' },
            { studentId: 'mock-3', name: 'Ploy S.', major: 'Software Engineering', overallScore: 90, resumeActionId: 'mock-3', interviewActionId: 'mock-3' },
            { studentId: 'mock-4', name: 'Anan K.', major: 'Data Science', overallScore: 89, resumeActionId: 'mock-4', interviewActionId: 'mock-4' },
            { studentId: 'mock-5', name: 'Fah P.', major: 'Digital Business', overallScore: 88, resumeActionId: 'mock-5', interviewActionId: 'mock-5' }
        ];

        return res.json({
            success: true,
            data: {
                faculty: requestedFaculty,
                summary: {
                    facultyAverage,
                    universityAverage,
                    studentsAssessed,
                    studentsTotal,
                    activeSessions
                },
                skillGaps: {
                    radarData,
                    topMissingSkills: {
                        hard: topHardGaps.length ? topHardGaps : [
                            { skill: 'Cloud AWS', count: 31, type: 'Hard' },
                            { skill: 'Docker', count: 27, type: 'Hard' },
                            { skill: 'CI/CD', count: 23, type: 'Hard' }
                        ],
                        soft: topSoftGaps.length ? topSoftGaps : [
                            { skill: 'Communication', count: 22, type: 'Soft' },
                            { skill: 'Tone Management', count: 19, type: 'Soft' },
                            { skill: 'Problem Solving', count: 15, type: 'Soft' }
                        ]
                    }
                },
                trend,
                topTalent: topTalent.length ? topTalent : fallbackTopTalent,
                dataMode: {
                    usesRealScores: facultyScores.length > 0,
                    usesSimulatedTrend: trend.some((item) => item.simulated),
                    usesFallbackTalent: topTalent.length === 0
                }
            }
        });
    } catch (err) {
        console.error('Faculty dashboard error', err);
        return res.status(500).json({ success: false, message: 'Could not load faculty dashboard' });
    }
});

// Get university dashboard data (Protected - for authenticated users)
app.get('/api/university/dashboard', requireAuth, async (req, res) => {
    try {
        const user = await User.findById(req.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Allow both university and admin roles
        if (user.role !== 'university' && user.role !== 'admin') {
            return res.status(403).json({ message: 'Access denied. University or Admin role required.' });
        }

        // Get universities managed by this user or all universities if admin
        const universities = user.role === 'admin' 
            ? await University.find()
            : await University.find({ adminId: req.userId });

        const programs = await Program.find();
        const students = await UniversityStudent.find();

        const stats = {
            universityCount: universities.length,
            totalPrograms: programs.length,
            totalStudents: students.length,
            stats: {
                students: students.length,
                activeSessions: Math.floor(Math.random() * 10) + 5,
            }
        };

        // Aggregate data
        for (const uni of universities) {
            const uniPrograms = await Program.countDocuments({ universityId: uni._id });
            const uniStudents = await UniversityStudent.countDocuments({ universityId: uni._id });
            stats.totalPrograms += uniPrograms;
            stats.totalStudents += uniStudents;
        }

        const data = {
            welcome: `Hello ${user?.role === 'admin' ? 'Admin' : 'University Admin'} ${user?.displayName || user?.name}`,
            universities,
            programs,
            students,
            stats,
            metrics: {
                readinessPercent: 85,
                activeUsers: students.length,
                resumesCreated: Math.floor(students.length * 1.5),
                interviews: Math.floor(students.length * 0.7)
            }
        };
        res.json({ message: 'OK', data });
    } catch (err) {
        console.error('University dashboard error', err);
        res.status(500).json({ message: 'Could not load dashboard' });
    }
});

// --- Community API ---
app.get('/api/community', async (req, res) => {
    try {
        const posts = await CommunityPost.find({ isPublic: true })
            .sort({ createdAt: -1 })
            .limit(50)
            .populate('authorId', 'displayName firstName lastName avatar')
            .populate('comments.authorId', 'displayName firstName lastName avatar');
        res.json({ success: true, data: posts });
    } catch (err) {
        console.error('Get community feed error', err);
        res.status(500).json({ success: false, message: 'Could not load feed' });
    }
});

app.post('/api/community', requireAuth, async (req, res) => {
    try {
        const { title, body, attachments, isPublic } = req.body;
        const attachmentsArr = Array.isArray(attachments) ? attachments.filter((a) => typeof a === 'string') : [];
        const TOO_LARGE_BYTES = 500 * 1024;
        const oversized = attachmentsArr.find((a) => a.length > TOO_LARGE_BYTES);
        if (oversized) {
            return res.status(413).json({ success: false, message: 'One or more attachments are too large to upload' });
        }

        const post = await CommunityPost.create({ authorId: req.userId, title: title || '', body: body || '', attachments: attachmentsArr, isPublic: isPublic === undefined ? true : !!isPublic });
        const populated = await post.populate('authorId', 'displayName firstName lastName avatar');
        res.status(201).json({ success: true, post: populated });
    } catch (err) {
        console.error('Create community post error', err && err.stack ? err.stack : err);
        res.status(500).json({ success: false, message: 'Could not create post' });
    }
});

app.post('/api/community/:id/like', requireAuth, async (req, res) => {
    try {
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const exists = post.likes.some((l) => String(l) === String(req.userId));
        if (!exists) {
            post.likes.push(req.userId);
            await post.save();
        }
        return res.json({ success: true, likesCount: post.likes.length });
    } catch (err) {
        console.error('Like post error', err);
        return res.status(500).json({ success: false, message: 'Could not like post' });
    }
});

app.post('/api/community/:id/unlike', requireAuth, async (req, res) => {
    try {
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        post.likes = post.likes.filter((l) => String(l) !== String(req.userId));
        await post.save();
        return res.json({ success: true, likesCount: post.likes.length });
    } catch (err) {
        console.error('Unlike post error', err);
        return res.status(500).json({ success: false, message: 'Could not unlike post' });
    }
});

app.post('/api/community/:id/reply', requireAuth, async (req, res) => {
    try {
        const postId = req.params.id;
        const { text } = req.body;
        if (!text || !String(text).trim()) return res.status(400).json({ success: false, message: 'Reply text required' });

        const post = await CommunityPost.findById(postId);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const comment = { authorId: req.userId, text: String(text).trim(), createdAt: new Date() };
        post.comments.push(comment);
        await post.save();

        const author = await User.findById(req.userId).select('displayName firstName lastName avatar');
        const last = post.comments[post.comments.length - 1];
        const respComment = {
            _id: last._id,
            authorId: author,
            text: last.text,
            createdAt: last.createdAt
        };
        return res.json({ success: true, comment: respComment });
    } catch (err) {
        console.error('Reply post error', err);
        return res.status(500).json({ success: false, message: 'Could not add reply' });
    }
});

app.put('/api/community/:id', requireAuth, async (req, res) => {
    try {
        const { title, body, attachments, isPublic } = req.body;
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const user = await User.findById(req.userId).select('role');
        const isAuthor = String(post.authorId) === String(req.userId);
        const isAdmin = user && user.role && String(user.role).toLowerCase() === 'admin';
        if (!isAuthor && !isAdmin) return res.status(403).json({ success: false, message: 'Forbidden' });

        if (typeof title !== 'undefined') post.title = String(title || '');
        if (typeof body !== 'undefined') post.body = String(body || '');
        if (typeof attachments !== 'undefined') post.attachments = Array.isArray(attachments) ? attachments.filter((a) => typeof a === 'string') : [];
        if (typeof isPublic !== 'undefined') post.isPublic = !!isPublic;

        await post.save();
        const populated = await post.populate('authorId', 'displayName firstName lastName avatar');
        return res.json({ success: true, post: populated });
    } catch (err) {
        console.error('Edit post error', err);
        return res.status(500).json({ success: false, message: 'Could not edit post' });
    }
});

app.delete('/api/community/:id', requireAuth, async (req, res) => {
    try {
        const post = await CommunityPost.findById(req.params.id);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

        const user = await User.findById(req.userId).select('role');
        const isAuthor = String(post.authorId) === String(req.userId);
        const isAdmin = user && user.role && String(user.role).toLowerCase() === 'admin';
        if (!isAuthor && !isAdmin) return res.status(403).json({ success: false, message: 'Forbidden' });

        await CommunityPost.deleteOne({ _id: req.params.id });
        return res.json({ success: true, message: 'Post deleted' });
    } catch (err) {
        console.error('Delete post error', err);
        return res.status(500).json({ success: false, message: 'Could not delete post' });
    }
});

// Chat endpoints
app.get('/api/chats/:otherId', requireAuth, async (req, res) => {
    try {
        const otherId = req.params.otherId;
        if (!otherId) return res.status(400).json({ success: false, message: 'otherId required' });

        const convo = await Chat.findOne({ participants: { $all: [req.userId, otherId] } }).populate('messages.sender', 'displayName avatar');
        if (!convo) {
            return res.json({ success: true, data: [] });
        }
        res.json({ success: true, data: convo.messages });
    } catch (err) {
        console.error('Get chat error', err);
        res.status(500).json({ success: false, message: 'Could not load conversation' });
    }
});

app.post('/api/chats/:otherId', requireAuth, async (req, res) => {
    try {
        const otherId = req.params.otherId;
        const { text, parentMessageId } = req.body;
        if (!otherId) return res.status(400).json({ success: false, message: 'otherId required' });
        if (!text || !String(text).trim()) return res.status(400).json({ success: false, message: 'text required' });

        let convo = await Chat.findOne({ participants: { $all: [req.userId, otherId] } });
        if (!convo) {
            convo = new Chat({ participants: [req.userId, otherId], messages: [] });
        }

        const msg = { sender: req.userId, text: String(text).trim(), parentMessageId: parentMessageId || null, createdAt: new Date() };
        convo.messages.push(msg);
        await convo.save();
        const last = convo.messages[convo.messages.length - 1];

        let respMessage = { _id: last._id, sender: last.sender, text: last.text, parentMessageId: last.parentMessageId || null, createdAt: last.createdAt };
        try {
            const sender = await User.findById(req.userId).select('displayName firstName lastName avatar');
            const senderName = (sender && (sender.displayName || `${sender.firstName || ''} ${sender.lastName || ''}`.trim())) || 'Someone';
            const note = await Notification.create({ userId: otherId, fromUserId: req.userId, text: `${senderName} sent you a message`, meta: { chatId: convo._id, messageId: last._id } });
            const io = req.app.get('io');
            if (io) {
                const payload = { _id: note._id, userId: note.userId, fromUserId: { _id: sender._id, displayName: senderName, avatar: sender.avatar }, text: note.text, read: note.read || false, createdAt: note.createdAt };
                io.to(`user:${otherId}`).emit('notification', payload);
                const chatPayload = { chatId: convo._id, message: { _id: last._id, sender: { _id: sender._id, displayName: senderName, avatar: sender.avatar }, text: last.text, createdAt: last.createdAt } };
                io.to(`user:${otherId}`).emit('chat:message', chatPayload);
                io.to(`user:${req.userId}`).emit('chat:message', chatPayload);
            }
            respMessage.sender = { _id: sender._id, displayName: sender.displayName || senderName, avatar: sender.avatar };
        } catch (e) {
            console.warn('Could not create/emit notification', e);
        }

        res.json({ success: true, message: respMessage });
    } catch (err) {
        console.error('Post chat message error', err);
        res.status(500).json({ success: false, message: 'Could not send message' });
    }
});

// Notifications endpoints
app.get('/api/notifications', requireAuth, async (req, res) => {
    try {
        const notes = await Notification.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(50).populate('fromUserId', 'displayName avatar');
        res.json({ success: true, data: notes });
    } catch (e) {
        console.error('Get notifications error', e);
        res.status(500).json({ success: false, message: 'Could not load notifications' });
    }
});

app.post('/api/notifications/:id/read', requireAuth, async (req, res) => {
    try {
        const note = await Notification.findOne({ _id: req.params.id, userId: req.userId });
        if (!note) return res.status(404).json({ success: false, message: 'Notification not found' });
        note.read = true;
        await note.save();
        res.json({ success: true, data: note });
    } catch (e) {
        console.error('Mark notification read error', e);
        res.status(500).json({ success: false, message: 'Could not mark read' });
    }
});

// --- Dev helper: assign role to a user (DEV ONLY) ---
app.post('/api/admin/assign-role', async (req, res) => {
    try {
        const { email, role } = req.body;
        if (!email || !role) return res.status(400).json({ message: 'email and role required' });
        
        // Validate role
        const validRoles = ['user', 'student', 'university', 'admin', 'GoogleUser'];
        if (!validRoles.includes(role)) {
            return res.status(400).json({ message: 'Invalid role. Valid roles: ' + validRoles.join(', ') });
        }
        
        const user = await User.findOne({ email });
        if (!user) return res.status(404).json({ message: 'User not found' });

        const previousRole = user.role;
        user.role = role;
        await user.save();

        await UserLog.create({
            userId: user._id,
            action: 'admin_assign_role',
            metadata: {
                email: user.email,
                previousRole,
                newRole: role,
                source: 'dashboard_assign_role'
            }
        });

        res.json({ message: 'Role updated successfully', user: { id: user._id, email: user.email, role: user.role } });
    } catch (err) {
        console.error('Assign role error', err);
        res.status(500).json({ message: 'Could not assign role' });
    }
});

// AI Routes (Gemini integration)
app.use('/api/ai', aiRoutes);

// Resume Routes (CRUD operations for resumes)
app.use('/api/resume', requireAuth, (req, res, next) => {
    req.user = { id: req.userId };
    next();
}, resumeRoutes);

// Resume AI Routes (AI-powered suggestions for resume)
app.use('/api/resume-ai', requireAuth, (req, res, next) => {
    req.user = { id: req.userId };
    next();
}, resumeAiRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Error:', err);
    res.status(500).json({ message: 'Internal server error' });
});

// Start Server with Socket.IO
const http = require('http');
const { Server } = require('socket.io');
const PORT = process.env.PORT || 5000;
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST']
    }
});

io.use(async (socket, next) => {
    try {
        const token = socket.handshake.query && (socket.handshake.query.token || socket.handshake.query.authToken);
        if (!token) return next(new Error('Authentication error'));
        const decoded = jwt.verify(String(token), process.env.JWT_SECRET);
        socket.data.userId = decoded.id;
        return next();
    } catch (err) {
        return next(new Error('Authentication error'));
    }
});

io.on('connection', (socket) => {
    try {
        const uid = socket.data.userId;
        if (uid) socket.join(`user:${uid}`);

        socket.on('chat:send', async (payload, ack) => {
            try {
                const senderId = socket.data.userId;
                const otherId = payload && (payload.to || payload.otherId || payload.toUserId);
                const text = payload && payload.text ? String(payload.text).trim() : '';
                const parentMessageId = payload && payload.parentMessageId ? payload.parentMessageId : null;
                const tempId = payload && payload.tempId ? payload.tempId : null;
                if (!senderId || !otherId || !text) {
                    if (typeof ack === 'function') ack({ success: false, message: 'Invalid payload' });
                    return;
                }

                let convo = await Chat.findOne({ participants: { $all: [senderId, otherId] } });
                if (!convo) convo = new Chat({ participants: [senderId, otherId], messages: [] });
                const msg = { sender: senderId, text: text, parentMessageId: parentMessageId || null, createdAt: new Date() };
                convo.messages.push(msg);
                await convo.save();
                const last = convo.messages[convo.messages.length - 1];

                let respMessage = { _id: last._id, sender: last.sender, text: last.text, parentMessageId: last.parentMessageId || null, createdAt: last.createdAt, tempId };

                try {
                    const sender = await User.findById(senderId).select('displayName firstName lastName avatar');
                    const senderName = (sender && (sender.displayName || `${sender.firstName || ''} ${sender.lastName || ''}`.trim())) || 'Someone';
                    const note = await Notification.create({ userId: otherId, fromUserId: senderId, text: `${senderName} sent you a message`, meta: { chatId: convo._id, messageId: last._id } });
                    const chatPayload = { chatId: convo._id, message: { _id: last._id, sender: { _id: sender._id, displayName: senderName, avatar: sender.avatar }, text: last.text, createdAt: last.createdAt, parentMessageId: last.parentMessageId || null, tempId } };
                    socket.server.to(`user:${otherId}`).emit('notification', { _id: note._id, userId: note.userId, fromUserId: { _id: sender._id, displayName: senderName, avatar: sender.avatar }, text: note.text, read: note.read || false, createdAt: note.createdAt });
                    socket.server.to(`user:${otherId}`).emit('chat:message', chatPayload);
                    socket.server.to(`user:${senderId}`).emit('chat:message', chatPayload);
                    respMessage.sender = { _id: sender._id, displayName: sender.displayName || senderName, avatar: sender.avatar };
                } catch (e) {
                    console.warn('Could not create notification in socket handler', e);
                }

                if (typeof ack === 'function') {
                    ack({ success: true, message: respMessage });
                } else {
                    try { socket.emit('chat:sent', { success: true, message: respMessage }); } catch (e) { }
                }
            } catch (err) {
                console.error('Socket chat:send error', err);
                if (typeof ack === 'function') ack({ success: false, message: err.message });
            }
        });
    } catch (e) {
        // no-op
    }
});

app.set('io', io);

server.listen(PORT, () => {
    console.log(`\n🚀 Backend running on port ${PORT}`);
    console.log(`📍 Test: http://localhost:${PORT}/health`);
    console.log(`\n🔐 CORS Configuration:`);
    console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`   Allowed Origins: ${allowedOrigins.join(', ')}`);
    console.log(`   Dev Mode: Allow any localhost ✅\n`);
});
