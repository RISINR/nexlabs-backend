const User = require('../models/User');
const UserLog = require('../models/UserLog');
const ResumeAnalysis = require('../models/ResumeAnalysis');
const AICache = require('../models/AICache');
const WeightMatrix = require('../models/WeightMatrix');
const AIMonitorLog = require('../models/AIMonitorLog');
const AIGovernanceLog = require('../models/AIGovernanceLog');
const InterviewSession = require('../models/InterviewSession');
const InterviewAnswer = require('../models/InterviewAnswer');
const InterviewReport = require('../models/InterviewReport');
const InterviewSessionRecord = require('../models/InterviewSessionRecord');
const Question = require('../models/Question');
const CommunityPost = require('../models/CommunityPost');
const University = require('../models/Universities');
const { pingGemini, resetModel } = require('./interviewAIService');

async function getUsers() {
    const users = await User.find().select('-password');
    const stats = {
        totalUsers: users.length,
        roles: users.reduce((acc, u) => {
            acc[u.role] = (acc[u.role] || 0) + 1;
            return acc;
        }, {}),
        createdToday: users.filter((u) => {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            return new Date(u.createdAt) >= today;
        }).length
    };
    return { stats, users };
}

async function getActivityLogs(options) {
    const { limit = 50, skip = 0, search = '', action = '', statusCode } = options;
    const query = {};
    if (action) query.action = action;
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

    return { logs, total, limit, skip, hasMore: skip + logs.length < total };
}

async function getAiOverview(days = 7) {
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [summary] = await UserLog.aggregate([
        { $match: { createdAt: { $gte: fromDate } } },
        { $group: { _id: null, totalLogs: { $sum: 1 }, totalTokens: { $sum: '$aiTokensUsed' }, totalCost: { $sum: '$aiCostEstimate' } } }
    ]);

    const [analysisStats] = await ResumeAnalysis.aggregate([
        { $match: { createdAt: { $gte: fromDate } } },
        {
            $group: {
                _id: null,
                totalAnalyses: { $sum: 1 },
                avgScore: { $avg: '$finalOutput.overallScore' },
                failedCount: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } }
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
                errorCount: { $sum: { $cond: [{ $eq: ['$metadata.stepStatus', 'error'] }, 1, 0] } }
            }
        },
        { $sort: { count: -1 } }
    ]);

    return {
        rangeDays: days,
        summary: summary || { totalLogs: 0, totalTokens: 0, totalCost: 0 },
        analysisStats: analysisStats || { totalAnalyses: 0, avgScore: 0, failedCount: 0 },
        topActions,
        stepBreakdown
    };
}

async function getDailyMetrics(days = 14) {
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const rows = await UserLog.aggregate([
        { $match: { createdAt: { $gte: fromDate } } },
        {
            $group: {
                _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' }, d: { $dayOfMonth: '$createdAt' } },
                totalTokens: { $sum: '$aiTokensUsed' },
                totalCost: { $sum: '$aiCostEstimate' },
                totalLogs: { $sum: 1 },
                errorLogs: {
                    $sum: { $cond: [{ $regexMatch: { input: '$action', regex: /failed|error|rejected/i } }, 1, 0] }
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

    return { rangeDays: days, points };
}

async function getAiInfra() {
    const [cacheCount, weightCount, monitorCount, governanceCount, recentMonitor, recentGovernance] = await Promise.all([
        AICache.countDocuments({}),
        WeightMatrix.countDocuments({}),
        AIMonitorLog.countDocuments({}),
        AIGovernanceLog.countDocuments({}),
        AIMonitorLog.find().sort({ createdAt: -1 }).limit(6).lean(),
        AIGovernanceLog.find().sort({ createdAt: -1 }).limit(6).lean()
    ]);

    return {
        counts: { cacheCount, weightCount, monitorCount, governanceCount },
        recentMonitor,
        recentGovernance
    };
}

async function assignRole(email, role) {
    const validRoles = ['user', 'student', 'university', 'admin', 'GoogleUser'];
    if (!validRoles.includes(role)) {
        throw new Error('Invalid role. Valid roles: ' + validRoles.join(', '));
    }

    const user = await User.findOne({ email });
    if (!user) throw new Error('User not found');

    const previousRole = user.role;
    user.role = role;
    await user.save();

    await UserLog.create({
        userId: user._id,
        action: 'admin_assign_role',
        metadata: { email: user.email, previousRole, newRole: role, source: 'dashboard_assign_role' }
    });

    return { id: user._id, email: user.email, role: user.role };
}

async function getDashboardOverview(days = 7) {
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
        totalUsers, newUsers24h,
        totalSessions, sessions24h, completedSessions,
        totalAnalyses, analyses24h,
        totalPosts, totalUniversities,
        recentLogs
    ] = await Promise.all([
        User.countDocuments({}),
        User.countDocuments({ createdAt: { $gte: last24h } }),
        InterviewSession.countDocuments({}),
        InterviewSession.countDocuments({ createdAt: { $gte: last24h } }),
        InterviewSession.countDocuments({ status: 'completed' }),
        ResumeAnalysis.countDocuments({}),
        ResumeAnalysis.countDocuments({ createdAt: { $gte: last24h } }),
        CommunityPost.countDocuments({}),
        University.countDocuments({}),
        UserLog.find({ createdAt: { $gte: fromDate } })
            .sort({ createdAt: -1 })
            .limit(10)
            .populate('userId', 'displayName email role')
            .lean()
    ]);

    const [costAgg] = await UserLog.aggregate([
        { $match: { createdAt: { $gte: fromDate } } },
        { $group: { _id: null, tokens: { $sum: '$aiTokensUsed' }, cost: { $sum: '$aiCostEstimate' } } }
    ]);

    return {
        rangeDays: days,
        kpis: {
            totalUsers, newUsers24h,
            totalSessions, sessions24h, completedSessions,
            totalAnalyses, analyses24h,
            totalPosts, totalUniversities,
            totalAiTokens: costAgg?.tokens || 0,
            totalAiCost: Number((costAgg?.cost || 0).toFixed(6))
        },
        recentLogs
    };
}

async function getInterviewSessions(options) {
    const { limit = 25, skip = 0, status = '', jobTitle = '', questionMode = '' } = options;

    const buildQuestionsFromAnswers = (answers = []) =>
        answers.map((answer, index) => ({
            id: String(answer.questionId || index),
            questionId: String(answer.questionId || index),
            question: answer.questionText || '',
            questionMode: answer.questionMode || '',
            evaluationMode: answer.evaluationMode || '',
            expectedSignals: answer.expectedSignals || [],
            strategicQuestionEligible: Boolean(answer.strategicQuestionEligible),
        }));

    const normalizeRecordSession = (record) => ({
        _id: record._id,
        userId: record.userId,
        jobTitle: record.jobTitle,
        difficulty: record.difficulty,
        status: 'completed',
        questions: buildQuestionsFromAnswers(record.answers || []),
        createdAt: record.createdAt,
        completedAt: record.completedAt,
    });

    if (status && status !== 'completed') {
        return { sessions: [], total: 0, limit, skip };
    }

    const query = {};
    if (jobTitle) query.jobTitle = { $regex: jobTitle, $options: 'i' };
    if (questionMode) query.answers = { $elemMatch: { questionMode } };

    const [records, total] = await Promise.all([
        InterviewSessionRecord.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('userId', 'displayName email role')
            .lean(),
        InterviewSessionRecord.countDocuments(query)
    ]);

    return {
        sessions: records.map(normalizeRecordSession),
        total,
        limit,
        skip,
    };
}

async function getInterviewSessionCsv(id) {
    let session = await InterviewSession.findById(id).populate('userId', 'displayName email role').lean();
    let answers = [];
    if (session) {
        answers = await InterviewAnswer.find({ sessionId: session._id }).sort({ createdAt: 1 }).lean();
    } else {
        const record = await InterviewSessionRecord.findById(id).populate('userId', 'displayName email role').lean();
        if (!record) throw new Error('Not found');
        session = {
            _id: record._id,
            userId: record.userId,
            jobTitle: record.jobTitle,
            difficulty: record.difficulty,
            questions: (record.answers || []).map((answer, index) => ({
                id: String(answer.questionId || index),
                questionId: String(answer.questionId || index),
                questionMode: answer.questionMode || '',
                evaluationMode: answer.evaluationMode || '',
            })),
        };
        answers = record.answers || [];
    }

    const qById = (session.questions || []).reduce((acc, q) => {
        acc[String(q.id || q.questionId || q._id)] = q;
        return acc;
    }, {});

    const rows = [[
        'index', 'candidate', 'email', 'jobTitle', 'difficulty', 'questionMode', 'evaluationMode', 'question', 'transcript',
        'overall', 'quality', 'communication', 'personality', 'strategicQuestioning', 'edgeCaseFlags', 'nextAction', 'feedback'
    ]];

    const csvEscape = (value) => `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;

    answers.forEach((answer, index) => {
        const q = qById[String(answer.questionId)] || {};
        const p = answer.scoringProfile || {};
        rows.push([
            index + 1,
            session.userId?.displayName || session.userId?.email || '',
            session.userId?.email || '',
            session.jobTitle || '',
            session.difficulty || '',
            q.questionMode || '',
            q.evaluationMode || '',
            answer.questionText || '',
            answer.transcript || '',
            answer.overallScore || 0,
            p.quality || 0,
            p.communication || 0,
            p.personality || 0,
            p.strategicQuestioning || 0,
            (answer.edgeCaseFlags || []).join('|'),
            answer.nextAction || '',
            answer.feedback || '',
        ]);
    });

    const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
    return { csv, sessionId: session._id };
}

async function getInterviewSessionDetails(id) {
    let session = await InterviewSession.findById(id)
        .populate('userId', 'displayName email role')
        .lean();
    if (session) {
        const [answers, report] = await Promise.all([
            InterviewAnswer.find({ sessionId: session._id }).sort({ createdAt: 1 }).lean(),
            InterviewReport.findOne({ sessionId: session._id }).lean()
        ]);
        return { session, answers, report };
    }

    const record = await InterviewSessionRecord.findById(id)
        .populate('userId', 'displayName email role')
        .lean();
    if (!record) throw new Error('Not found');

    const questions = (record.answers || []).map((answer, index) => ({
        id: String(answer.questionId || index),
        questionId: String(answer.questionId || index),
        question: answer.questionText || '',
        questionMode: answer.questionMode || '',
        evaluationMode: answer.evaluationMode || '',
        expectedSignals: answer.expectedSignals || [],
        strategicQuestionEligible: Boolean(answer.strategicQuestionEligible),
    }));

    session = {
        _id: record._id,
        userId: record.userId,
        jobTitle: record.jobTitle,
        difficulty: record.difficulty,
        status: 'completed',
        questions,
        createdAt: record.createdAt,
        completedAt: record.completedAt,
    };

    return { session, answers: record.answers || [], report: null };
}

async function getResumeAnalyses(options) {
    const { limit = 25, skip = 0, status = '' } = options;
    const query = {};
    if (status) query.status = status;

    const [analyses, total] = await Promise.all([
        ResumeAnalysis.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('userId', 'displayName email role')
            .lean(),
        ResumeAnalysis.countDocuments(query)
    ]);

    return { analyses, total, limit, skip };
}

async function getBiasReports(limit = 20) {
    const reports = await AIGovernanceLog.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
    return { reports };
}

async function getQuestions(options) {
    const { category = '', jobTitle = '' } = options;
    const query = { isActive: true };
    if (category) query.category = category;
    if (jobTitle) query.jobTitles = jobTitle;

    const items = await Question.find(query).sort({ category: 1, tier: 1 }).lean();
    const counts = await Question.aggregate([
        { $group: { _id: { category: '$category', tier: '$tier' }, count: { $sum: 1 } } }
    ]);
    return { items, counts };
}

function getSystemInfo() {
    return {
        nodeVersion: process.version,
        uptime: Math.round(process.uptime()),
        memoryUsage: process.memoryUsage(),
        env: process.env.NODE_ENV || 'development',
        geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        biasAuditEnabled: String(process.env.BIAS_AUDIT_ENABLED || 'true').toLowerCase() !== 'false'
    };
}

module.exports = {
    getUsers,
    getActivityLogs,
    getAiOverview,
    getDailyMetrics,
    getAiInfra,
    assignRole,
    getDashboardOverview,
    getInterviewSessions,
    getInterviewSessionCsv,
    getInterviewSessionDetails,
    getResumeAnalyses,
    getBiasReports,
    getQuestions,
    getSystemInfo,
    pingGemini,
    resetModel
};
