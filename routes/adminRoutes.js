const express = require('express');
const adminService = require('../services/adminService');

const router = express.Router();

router.get('/users', async (req, res) => {
    try {
        const result = await adminService.getUsers();
        res.json({ success: true, ...result });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/activity-logs', async (req, res) => {
    try {
        const options = {
            limit: parseInt(req.query.limit || '50', 10),
            skip: parseInt(req.query.skip || '0', 10),
            search: String(req.query.search || '').trim(),
            action: String(req.query.action || '').trim(),
            statusCode: parseInt(req.query.statusCode || '', 10),
        };
        const result = await adminService.getActivityLogs(options);
        res.json({ success: true, data: result });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/ai/overview', async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '7', 10), 90);
        const result = await adminService.getAiOverview(days);
        res.json({ success: true, data: result });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/ai/daily-metrics', async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '14', 10), 180);
        const result = await adminService.getDailyMetrics(days);
        res.json({ success: true, data: result });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/ai/infra', async (req, res) => {
    try {
        const result = await adminService.getAiInfra();
        res.json({ success: true, data: result });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/assign-role', async (req, res) => {
    try {
        const { email, role } = req.body;
        if (!email || !role) return res.status(400).json({ message: 'email and role required' });

        const user = await adminService.assignRole(email, role);
        res.json({ message: 'Role updated successfully', user });
    } catch (err) {
        console.error('Assign role error', err);
        res.status(err.message === 'User not found' ? 404 : (err.message.includes('Invalid role') ? 400 : 500)).json({ message: err.message || 'Could not assign role' });
    }
});

router.get('/dashboard-overview', async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '7', 10), 90);
        const result = await adminService.getDashboardOverview(days);
        res.json({ success: true, data: result });
    } catch (err) {
        console.error('dashboard-overview error', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/interview-sessions', async (req, res) => {
    try {
        const options = {
            limit: parseInt(req.query.limit || '25', 10),
            skip: parseInt(req.query.skip || '0', 10),
            status: String(req.query.status || '').trim(),
            jobTitle: String(req.query.jobTitle || '').trim(),
            questionMode: String(req.query.questionMode || '').trim(),
        };
        const result = await adminService.getInterviewSessions(options);
        res.json({ success: true, data: result });
    } catch (err) {
        console.error('interview-sessions list error', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/interview-sessions/:id/export.csv', async (req, res) => {
    try {
        const { csv, sessionId } = await adminService.getInterviewSessionCsv(req.params.id);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="interview-scores-${sessionId}.csv"`);
        res.send('\uFEFF' + csv);
    } catch (err) {
        res.status(err.message === 'Not found' ? 404 : 500).json({ success: false, error: err.message });
    }
});

router.get('/interview-sessions/:id', async (req, res) => {
    try {
        const result = await adminService.getInterviewSessionDetails(req.params.id);
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(err.message === 'Not found' ? 404 : 500).json({ success: false, error: err.message });
    }
});

router.get('/resume-analyses', async (req, res) => {
    try {
        const options = {
            limit: parseInt(req.query.limit || '25', 10),
            skip: parseInt(req.query.skip || '0', 10),
            status: String(req.query.status || '').trim(),
        };
        const result = await adminService.getResumeAnalyses(options);
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/bias-reports', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
        const result = await adminService.getBiasReports(limit);
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/questions', async (req, res) => {
    try {
        const options = {
            category: String(req.query.category || '').trim(),
            jobTitle: String(req.query.jobTitle || '').trim(),
        };
        const result = await adminService.getQuestions(options);
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/gemini/test', async (req, res) => {
    const result = await adminService.pingGemini();
    res.json({ success: result.ok, data: result });
});

router.post('/gemini/reset-cache', (req, res) => {
    adminService.resetModel();
    res.json({ success: true, message: 'Model singleton cleared. Next call will rebuild with current GEMINI_API_KEY.' });
});

router.get('/system', (req, res) => {
    res.json({
        success: true,
        data: adminService.getSystemInfo(),
    });
});

module.exports = router;
