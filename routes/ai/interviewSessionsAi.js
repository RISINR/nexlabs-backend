const express = require('express');
const router = express.Router();
const Resume = require('../../models/Resume');
const InterviewSessionRecord = require('../../models/InterviewSessionRecord');
const { requireAuth } = require('../../middleware/auth');

router.get('/me/resume-context/:resumeId', requireAuth, async (req, res) => {
    try {
        const resume = await Resume.findOne({ _id: req.params.resumeId, userId: req.userId }).lean();
        if (!resume) return res.status(404).json({ success: false, message: 'Resume not found' });

        const lines = [];
        if (resume.basicInfo) {
            const b = resume.basicInfo;
            lines.push(`ชื่อ: ${b.fullName || `${b.firstName || ''} ${b.lastName || ''}`.trim()}`);
            if (b.professionalTitle) lines.push(`ตำแหน่ง: ${b.professionalTitle}`);
            if (b.futureGoal) lines.push(`เป้าหมาย: ${b.futureGoal}`);
        }
        if (resume.education && resume.education.university) {
            const e = resume.education;
            lines.push(`การศึกษา: ${e.degree || ''} ${e.major || ''} @ ${e.university || ''} (${e.graduationYear || ''}, GPA ${e.gpax || '-'})`);
        }
        if (resume.professionalSummary && resume.professionalSummary.description) {
            lines.push(`สรุป: ${resume.professionalSummary.description}`);
        }
        if (Array.isArray(resume.experiences) && resume.experiences.length) {
            lines.push('ประสบการณ์:');
            resume.experiences.slice(0, 5).forEach((x) => {
                lines.push(`- [${x.type}] ${x.title} @ ${x.organization || x.role || ''} (${x.startDate}-${x.endDate}): ${x.action || ''}`.trim());
            });
        }
        if (Array.isArray(resume.professionalSummary?.skills) && resume.professionalSummary.skills.length) {
            lines.push(`ทักษะ: ${resume.professionalSummary.skills.join(', ')}`);
        }
        if (Array.isArray(resume.interests) && resume.interests.length) {
            lines.push(`ความสนใจ: ${resume.interests.join(', ')}`);
        }

        const text = lines.join('\n').slice(0, 3000);
        res.json({
            success: true,
            data: {
                resumeId: resume._id,
                resumeName: resume.resumeName,
                text,
                jobTitle: resume.basicInfo?.professionalTitle || null
            }
        });
    } catch (err) {
        console.error('resume-context error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/me/interview-sessions', requireAuth, async (req, res) => {
    try {
        const body = req.body || {};
        if (!body.jobTitle) {
            return res.status(400).json({ success: false, message: 'jobTitle required' });
        }
        const doc = await InterviewSessionRecord.create({
            userId: req.userId,
            jobTitle: String(body.jobTitle).trim(),
            difficulty: body.difficulty || 'intermediate',
            language: body.language === 'en' ? 'en' : 'th',
            resumeId: body.resumeId || null,
            resumeName: body.resumeName || '',
            questionsTotal: body.questionsTotal || (Array.isArray(body.answers) ? body.answers.length : 0),
            questionsAnswered: body.questionsAnswered || (Array.isArray(body.answers) ? body.answers.filter((a) => a.answered).length : 0),
            overallScore: body.overallScore || 0,
            categoryScores: body.categoryScores || {},
            summary: body.summary || '',
            strengths: Array.isArray(body.strengths) ? body.strengths : [],
            weaknesses: Array.isArray(body.weaknesses) ? body.weaknesses : [],
            improvementPlan: Array.isArray(body.improvementPlan) ? body.improvementPlan : [],
            answers: Array.isArray(body.answers) ? body.answers : [],
            completedAt: new Date()
        });
        res.status(201).json({ success: true, data: { id: doc._id } });
    } catch (err) {
        console.error('save interview session error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get('/me/interview-sessions', requireAuth, async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
        const skip = Math.max(parseInt(req.query.skip || '0', 10), 0);

        const [items, total] = await Promise.all([
            InterviewSessionRecord.find({ userId: req.userId })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .select('jobTitle difficulty language overallScore categoryScores questionsTotal questionsAnswered resumeId resumeName completedAt createdAt')
                .lean(),
            InterviewSessionRecord.countDocuments({ userId: req.userId })
        ]);

        res.json({ success: true, data: { items, total, limit, skip } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get('/me/interview-sessions/:id', requireAuth, async (req, res) => {
    try {
        const doc = await InterviewSessionRecord.findOne({ _id: req.params.id, userId: req.userId }).lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Session not found' });
        res.json({ success: true, data: doc });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.delete('/me/interview-sessions/:id', requireAuth, async (req, res) => {
    try {
        const doc = await InterviewSessionRecord.findOneAndDelete({ _id: req.params.id, userId: req.userId });
        if (!doc) return res.status(404).json({ success: false, message: 'Session not found' });
        res.json({ success: true, data: { deletedId: doc._id } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
