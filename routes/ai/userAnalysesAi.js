const express = require('express');
const router = express.Router();
const JobDescription = require('../../models/JobDescription');
const ResumeAnalysis = require('../../models/ResumeAnalysis');
const { requireAuth } = require('../../middleware/auth');
const { createAuditLog } = require('../../utils/resumeRouteHelpers');

router.get('/job-descriptions', async (req, res) => {
    try {
        const jobs = await JobDescription.find({ isActive: true })
            .select('jobId jobTitle description requiredSkills optionalSkills level industry')
            .sort({ jobTitle: 1 })
            .lean();

        res.json({
            success: true,
            data: jobs
        });
    } catch (error) {
        console.error('Fetch job descriptions error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึงข้อมูลตำแหน่งงานได้'
        });
    }
});

router.get('/analysis/:id', requireAuth, async (req, res) => {
    try {
        const analysis = await ResumeAnalysis.findById(req.params.id).lean();

        if (!analysis) {
            return res.status(404).json({
                success: false,
                message: 'ไม่พบผลวิเคราะห์'
            });
        }

        if (!analysis.userId || String(analysis.userId) !== String(req.userId)) {
            return res.status(403).json({
                success: false,
                message: 'ไม่มีสิทธิ์เข้าถึงผลวิเคราะห์นี้'
            });
        }

        res.json({
            success: true,
            data: analysis
        });
    } catch (error) {
        console.error('Fetch analysis error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึงข้อมูลผลวิเคราะห์ได้'
        });
    }
});

// Get user's analysis history
router.get('/user/analyses', requireAuth, async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
        const skip = Math.max(parseInt(req.query.skip || '0', 10), 0);

        const query = { userId: req.userId };

        const analyses = await ResumeAnalysis.find(query)
            .select('_id resumeId fileName fileType createdAt finalOutput.overallScore finalOutput.readiness finalOutput.displayedReadiness finalOutput.jobMatch finalOutput.displayedJobMatch finalOutput.roleFit finalOutput.displayedRoleFit jobIds resumeFingerprint source')
            .sort({ createdAt: -1 })
            .limit(limit)
            .skip(skip)
            .lean();

        const total = await ResumeAnalysis.countDocuments(query);

        const firstFiniteNumber = (...values) => {
            for (const value of values) {
                const numeric = Number(value);
                if (Number.isFinite(numeric)) return numeric;
            }
            return 0;
        };

        const formatted = analyses.map(doc => ({
            analysisId: doc._id,
            resumeId: doc.resumeId || '',
            fileName: doc.fileName,
            fileType: doc.fileType,
            analyzedAt: doc.createdAt,
            overallScore: firstFiniteNumber(
                doc.finalOutput?.displayedReadiness,
                doc.finalOutput?.readiness,
                doc.finalOutput?.overallScore
            ),
            readiness: firstFiniteNumber(
                doc.finalOutput?.displayedReadiness,
                doc.finalOutput?.readiness,
                doc.finalOutput?.overallScore
            ),
            jobMatch: firstFiniteNumber(
                doc.finalOutput?.displayedJobMatch,
                doc.finalOutput?.jobMatch
            ),
            roleFit: firstFiniteNumber(
                doc.finalOutput?.displayedRoleFit,
                doc.finalOutput?.roleFit
            ),
            resumeFingerprint: doc.resumeFingerprint || '',
            source: doc.source || '',
            jobIds: doc.jobIds || []
        }));

        res.json({
            success: true,
            data: {
                histories: formatted,
                total,
                limit,
                skip,
                hasMore: skip + limit < total
            }
        });
    } catch (error) {
        console.error('Fetch user analyses error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถดึงข้อมูลประวัติการวิเคราะห์ได้'
        });
    }
});

router.delete('/user/analyses', requireAuth, async (req, res) => {
    try {
        const result = await ResumeAnalysis.deleteMany({ userId: req.userId });

        await createAuditLog({
            userId: req.userId,
            action: 'resume_analysis_bulk_deleted',
            metadata: {
                deletedCount: result.deletedCount || 0
            }
        });

        res.json({
            success: true,
            data: {
                deletedCount: result.deletedCount || 0
            },
            message: 'ล้างประวัติการวิเคราะห์สำเร็จ'
        });
    } catch (error) {
        console.error('Bulk delete analyses error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถล้างประวัติการวิเคราะห์ได้'
        });
    }
});

// Delete user's analysis
router.delete('/analysis/:id', requireAuth, async (req, res) => {
    try {
        const analysis = await ResumeAnalysis.findById(req.params.id);

        if (!analysis) {
            return res.status(404).json({
                success: false,
                message: 'ไม่พบผลวิเคราะห์'
            });
        }

        if (String(analysis.userId) !== String(req.userId)) {
            return res.status(403).json({
                success: false,
                message: 'ไม่มีสิทธิ์ลบผลวิเคราะห์นี้'
            });
        }

        await ResumeAnalysis.findByIdAndDelete(req.params.id);

        await createAuditLog({
            userId: req.userId,
            action: 'resume_analysis_deleted',
            metadata: {
                analysisId: req.params.id,
                fileName: analysis.fileName
            }
        });

        res.json({
            success: true,
            message: 'ลบผลวิเคราะห์สำเร็จ'
        });
    } catch (error) {
        console.error('Delete analysis error:', error);
        res.status(500).json({
            success: false,
            message: 'ไม่สามารถลบผลวิเคราะห์ได้'
        });
    }
});

module.exports = router;
