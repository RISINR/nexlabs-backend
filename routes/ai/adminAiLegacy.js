const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../../middleware/auth');
const UserLog = require('../../models/UserLog');
const ResumeAnalysis = require('../../models/ResumeAnalysis');
const BiasThreshold = require('../../models/BiasThreshold');
const { runBiasAudit, getLatestBiasReports, getBiasDailySeries } = require('../../services/biasAuditService');
const { createAuditLog } = require('../../utils/resumeRouteHelpers'); // Assuming we use the same audit log helper
const requireAdmin = requireRole('admin'); // Re-using our requireRole helper

router.get('/audit-dashboard', requireAuth, requireAdmin, async (req, res) => {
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

        const topActions = await UserLog.aggregate([
            { $match: { createdAt: { $gte: fromDate } } },
            { $group: { _id: '$action', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 10 }
        ]);

        const stepBreakdown = await UserLog.aggregate([
            {
                $match: {
                    createdAt: { $gte: fromDate },
                    action: 'resume_pipeline_step'
                }
            },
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

        const analysisStats = await ResumeAnalysis.aggregate([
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

        res.json({
            success: true,
            data: {
                rangeDays: days,
                summary: summary || { totalLogs: 0, totalTokens: 0, totalCost: 0 },
                topActions,
                stepBreakdown,
                analysisStats: analysisStats[0] || { totalAnalyses: 0, avgScore: 0, failedCount: 0 }
            }
        });
    } catch (error) {
        console.error('Audit dashboard error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึงข้อมูล dashboard ได้'
        });
    }
});

router.post('/bias-audit/run', requireAuth, requireAdmin, async (req, res) => {
    try {
        const windowDays = Math.min(parseInt(req.body?.windowDays || req.query?.windowDays || '30', 10), 180);
        const report = await runBiasAudit({ windowDays });

        await createAuditLog({
            userId: req.userId,
            action: 'bias_audit_run',
            metadata: {
                windowDays,
                jobs: report.jobs?.length || 0,
                totalAnalyses: report.totalAnalyses || 0
            }
        });

        res.json({
            success: true,
            data: report
        });
    } catch (error) {
        console.error('Bias audit run error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถรัน bias audit ได้'
        });
    }
});

router.get('/bias-audit/latest', requireAuth, requireAdmin, async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
        const reports = await getLatestBiasReports({ limit });

        res.json({
            success: true,
            data: reports
        });
    } catch (error) {
        console.error('Bias audit report error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึง bias audit report ได้'
        });
    }
});

router.get('/bias-audit/daily-series', requireAuth, requireAdmin, async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '30', 10), 365);
        const jobIds = String(req.query.jobIds || '')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);

        const data = await getBiasDailySeries({ days, jobIds });

        res.json({
            success: true,
            data
        });
    } catch (error) {
        console.error('Bias daily series error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึง bias daily series ได้'
        });
    }
});

router.get('/bias-thresholds', requireAuth, requireAdmin, async (req, res) => {
    try {
        const thresholds = await BiasThreshold.find({}).sort({ jobId: 1 }).lean();
        res.json({
            success: true,
            data: thresholds
        });
    } catch (error) {
        console.error('Bias thresholds list error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึง threshold config ได้'
        });
    }
});

router.put('/bias-thresholds/:jobId', requireAuth, requireAdmin, async (req, res) => {
    try {
        const jobId = String(req.params.jobId || '').trim();
        if (!jobId) {
            return res.status(400).json({
                success: false,
                message: 'ต้องระบุ jobId'
            });
        }

        const payload = {
            sdThreshold: Number(req.body?.sdThreshold),
            deltaThreshold: Number(req.body?.deltaThreshold),
            residualThreshold: Number(req.body?.residualThreshold),
            fairnessMinThreshold: Number(req.body?.fairnessMinThreshold),
            enabled: req.body?.enabled !== false,
            updatedBy: req.userId
        };

        const sanitized = {
            enabled: payload.enabled,
            updatedBy: payload.updatedBy
        };

        if (Number.isFinite(payload.sdThreshold) && payload.sdThreshold > 0) {
            sanitized.sdThreshold = payload.sdThreshold;
        }
        if (Number.isFinite(payload.deltaThreshold) && payload.deltaThreshold > 0) {
            sanitized.deltaThreshold = payload.deltaThreshold;
        }
        if (Number.isFinite(payload.residualThreshold) && payload.residualThreshold > 0) {
            sanitized.residualThreshold = payload.residualThreshold;
        }
        if (Number.isFinite(payload.fairnessMinThreshold) && payload.fairnessMinThreshold >= 0 && payload.fairnessMinThreshold <= 1) {
            sanitized.fairnessMinThreshold = payload.fairnessMinThreshold;
        }

        const doc = await BiasThreshold.findOneAndUpdate(
            { jobId },
            { $set: sanitized, $setOnInsert: { jobId } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();

        await createAuditLog({
            userId: req.userId,
            action: 'bias_threshold_updated',
            metadata: {
                jobId,
                updatedFields: Object.keys(sanitized)
            }
        });

        res.json({
            success: true,
            data: doc
        });
    } catch (error) {
        console.error('Bias threshold update error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถอัปเดต threshold config ได้'
        });
    }
});

router.get('/audit-daily-metrics', requireAuth, requireAdmin, async (req, res) => {
    try {
        const days = Math.min(parseInt(req.query.days || '14', 10), 180);
        const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const daily = await UserLog.aggregate([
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

        const points = daily.map((row) => {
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

        res.json({
            success: true,
            data: {
                rangeDays: days,
                points
            }
        });
    } catch (error) {
        console.error('Daily metrics error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึง daily metrics ได้'
        });
    }
});

module.exports = router;
