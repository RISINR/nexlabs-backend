const express = require('express');
const User = require('../models/User');
const Resume = require('../models/Resume');
const ResumeAnalysis = require('../models/ResumeAnalysis');
const InterviewReport = require('../models/InterviewReport');

const router = express.Router();

function toScore(value) {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

function extractResumeScore(analysis) {
    if (!analysis || !analysis.finalOutput) return null;
    return toScore(analysis.finalOutput.overallScore);
}

function extractInterviewScore(report) {
    if (!report) return null;
    return toScore(report.overallScore);
}

// Public users list
router.get('/public', async (req, res) => {
    try {
        const users = await User.find({ publicEnabled: true })
            .select('displayName firstName lastName avatar position bio tools featuredResume templatePreview views location');
        res.json({ success: true, data: users });
    } catch (err) {
        console.error('Get public users error', err);
        res.status(500).json({ success: false, message: 'Could not load public users' });
    }
});

// Public users with normalized shape for member cards
router.get('/public-full', async (req, res) => {
    try {
        const users = await User.find({ publicEnabled: true })
            .select('displayName firstName lastName avatar position bio tools featuredResume templatePreview views location');

        const results = await Promise.all(users.map(async (u) => {
            const resume = await Resume.findOne({ userId: u._id }).sort({ updatedAt: -1 }).select('selectedTemplate templateColor headingFont bodyFont sectionFontSizes basicInfo education experiences professionalSummary certifications languages awards interests').lean();
            return {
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
                resume: resume ? {
                    selectedTemplate: resume.selectedTemplate,
                    templateColor: resume.templateColor,
                    headingFont: resume.headingFont,
                    bodyFont: resume.bodyFont,
                    sectionFontSizes: resume.sectionFontSizes,
                    basicInfo: resume.basicInfo,
                    education: resume.education,
                    experiences: resume.experiences,
                    professionalSummary: resume.professionalSummary,
                    certifications: resume.certifications,
                    languages: resume.languages,
                    awards: resume.awards,
                    interests: resume.interests,
                } : null,
            };
        }));

        res.json({ success: true, data: results });
    } catch (err) {
        console.error('Get public users full error', err);
        res.status(500).json({ success: false, message: 'Could not load public users (full)' });
    }
});

// Homepage leaderboard (opt-in users only)
router.get('/leaderboard', async (req, res) => {
    try {
        const requestedSort = String(req.query.sort || 'resume').toLowerCase();
        const sort = requestedSort === 'interview' || requestedSort === 'average' ? requestedSort : 'resume';
        const limit = Math.max(3, Math.min(parseInt(req.query.limit || '12', 10), 50));

        const users = await User.find({ leaderboardOptIn: true })
            .select('displayName firstName lastName avatar position tools location leaderboardOptIn publicEnabled')
            .lean();

        const userIds = users.map((u) => String(u._id)).filter(Boolean);
        if (!userIds.length) {
            return res.json({ success: true, data: [] });
        }

        const [resumeAnalyses, interviewReports] = await Promise.all([
            ResumeAnalysis.find({ userId: { $in: userIds }, status: 'completed' })
                .select('userId finalOutput createdAt')
                .sort({ createdAt: -1 })
                .lean(),
            InterviewReport.find({ userId: { $in: userIds } })
                .select('userId overallScore createdAt')
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        const latestResumeByUser = new Map();
        for (const analysis of resumeAnalyses) {
            const userId = String(analysis.userId || '');
            if (!userId || latestResumeByUser.has(userId)) continue;
            const score = extractResumeScore(analysis);
            if (score !== null) latestResumeByUser.set(userId, { score, createdAt: analysis.createdAt });
        }

        const latestInterviewByUser = new Map();
        for (const report of interviewReports) {
            const userId = String(report.userId || '');
            if (!userId || latestInterviewByUser.has(userId)) continue;
            const score = extractInterviewScore(report);
            if (score !== null) latestInterviewByUser.set(userId, { score, createdAt: report.createdAt });
        }

        const rows = users.map((user) => {
            const userId = String(user._id);
            const resume = latestResumeByUser.get(userId) || null;
            const interview = latestInterviewByUser.get(userId) || null;
            const resumeScore = resume?.score ?? null;
            const interviewScore = interview?.score ?? null;
            const averageScore = resumeScore !== null && interviewScore !== null
                ? Math.round(((resumeScore + interviewScore) / 2) * 10) / 10
                : (resumeScore ?? interviewScore ?? 0);

            return {
                id: userId,
                displayName: user.displayName || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Student',
                role: user.position || 'Student',
                location: user.location || '',
                avatar: user.avatar || '',
                tools: Array.isArray(user.tools) ? user.tools.slice(0, 3) : [],
                resumeScore,
                interviewScore,
                averageScore,
                latestResumeAt: resume?.createdAt || null,
                latestInterviewAt: interview?.createdAt || null,
            };
        })
        .filter((row) => row.resumeScore !== null || row.interviewScore !== null);

        const sorted = rows.sort((a, b) => {
            const left = sort === 'resume'
                ? (a.resumeScore ?? -1)
                : sort === 'interview'
                    ? (a.interviewScore ?? -1)
                    : a.averageScore;
            const right = sort === 'resume'
                ? (b.resumeScore ?? -1)
                : sort === 'interview'
                    ? (b.interviewScore ?? -1)
                    : b.averageScore;
            return right - left;
        });

        res.json({
            success: true,
            data: sorted.slice(0, limit),
        });
    } catch (err) {
        console.error('Get leaderboard error', err);
        res.status(500).json({ success: false, message: 'Could not load leaderboard' });
    }
});

// Public trust metrics for homepage badge
router.get('/trust-metrics', async (req, res) => {
    try {
        const [totalUsers, usersWithAvatars] = await Promise.all([
            User.countDocuments({}),
            User.find({ avatar: { $exists: true, $nin: ['', null] } }).select('avatar').lean(),
        ]);

        const avatars = usersWithAvatars.map((u) => String(u.avatar || '').trim()).filter(Boolean);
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
            data: { totalUsers, avatars: uniqueAvatars.slice(0, 12) },
        });
    } catch (err) {
        console.error('Get trust metrics error', err);
        res.status(500).json({ success: false, message: 'Could not load trust metrics' });
    }
});

// Increment user profile views (public)
router.post('/:id/view', async (req, res) => {
    try {
        const { id } = req.params;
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
router.get('/:id', async (req, res) => {
    try {
        const u = await User.findById(req.params.id)
            .select('displayName firstName lastName avatar position bio tools featuredResume templatePreview views location');
        if (!u) return res.status(404).json({ success: false, message: 'User not found' });
        res.json({ success: true, data: u });
    } catch (err) {
        console.error('Get user error', err);
        res.status(500).json({ success: false, message: 'Could not load user' });
    }
});

module.exports = router;
