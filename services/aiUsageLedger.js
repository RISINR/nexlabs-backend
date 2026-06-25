const UserLog = require('../models/UserLog');
const { modelName } = require('./interview/geminiClient');
const mongoose = require('mongoose');

function estimateTokensFromText(text) {
    return Math.max(1, Math.ceil(String(text || '').length / 4));
}

function estimateTokensFromAudioBytes(byteSize) {
    return Math.max(1, Math.ceil((Number(byteSize) || 0) / 24));
}

function estimateCostUSD(tokens) {
    const costPer1k = parseFloat(process.env.AI_COST_PER_1K_TOKENS || '0.0004');
    return Number(((Number(tokens) || 0) / 1000 * costPer1k).toFixed(6));
}

function softLimitForRole(role = 'user') {
    const normalized = String(role || 'user').toLowerCase();
    if (normalized === 'admin') return parseInt(process.env.AI_MONTHLY_SOFT_LIMIT_ADMIN || '1000000', 10);
    if (normalized === 'student') return parseInt(process.env.AI_MONTHLY_SOFT_LIMIT_STUDENT || '200000', 10);
    return parseInt(process.env.AI_MONTHLY_SOFT_LIMIT_FREE || '50000', 10);
}

function monthStart(date = new Date()) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
}

function normalizeUserId(userId) {
    if (!userId) return null;
    if (userId instanceof mongoose.Types.ObjectId) return userId;
    const value = String(userId);
    return mongoose.Types.ObjectId.isValid(value) ? new mongoose.Types.ObjectId(value) : userId;
}

async function monthlyUsedTokens(userId, from = monthStart()) {
    if (!userId) return 0;
    const normalizedUserId = normalizeUserId(userId);
    const [row] = await UserLog.aggregate([
        { $match: { userId: normalizedUserId, createdAt: { $gte: from }, action: /^ai_usage\./ } },
        { $group: { _id: null, tokens: { $sum: '$aiTokensUsed' } } },
    ]);
    return Number(row?.tokens) || 0;
}

async function logAiUsage({
    userId,
    role = 'user',
    action,
    route = '',
    sessionId = '',
    questionId = '',
    model = modelName,
    promptText = '',
    transcript = '',
    responseText = '',
    audioByteSize = 0,
    metadata = {},
} = {}) {
    const inputTokens = estimateTokensFromText(promptText) + estimateTokensFromText(transcript) + estimateTokensFromAudioBytes(audioByteSize);
    const outputTokens = estimateTokensFromText(responseText);
    const estimatedTokens = inputTokens + outputTokens;
    const estimatedCostUsd = estimateCostUSD(estimatedTokens);
    const monthlyBefore = await monthlyUsedTokens(userId);
    const monthlyUsed = monthlyBefore + estimatedTokens;
    const monthlySoftLimit = softLimitForRole(role);
    const exceededSoftLimit = monthlyUsed > monthlySoftLimit;

    const quotaUsage = {
        estimatedTokens,
        estimatedCostUsd,
        monthlyUsed,
        monthlySoftLimit,
        exceededSoftLimit,
    };

    try {
        await UserLog.create({
            userId: userId || null,
            action: `ai_usage.${action || 'unknown'}`,
            aiTokensUsed: estimatedTokens,
            aiCostEstimate: estimatedCostUsd,
            metadata: {
                route,
                sessionId,
                questionId,
                model,
                inputTokens,
                outputTokens,
                audioByteSize: Number(audioByteSize) || 0,
                quotaUsage,
                softLimitWarning: exceededSoftLimit,
                ...metadata,
            },
        });
    } catch (error) {
        console.warn('[ai-usage-ledger] write failed:', error.message);
    }

    return quotaUsage;
}

async function getUsageSummary({ userId, role = 'user', days = 30 } = {}) {
    const from = new Date(Date.now() - Math.max(1, Number(days) || 30) * 24 * 60 * 60 * 1000);
    const match = { createdAt: { $gte: from }, action: /^ai_usage\./ };
    if (userId) match.userId = normalizeUserId(userId);
    const [summary] = await UserLog.aggregate([
        { $match: match },
        {
            $group: {
                _id: null,
                totalCalls: { $sum: 1 },
                totalTokens: { $sum: '$aiTokensUsed' },
                totalCostUsd: { $sum: '$aiCostEstimate' },
                softLimitWarnings: {
                    $sum: { $cond: ['$metadata.softLimitWarning', 1, 0] },
                },
            },
        },
    ]);
    return {
        totalCalls: summary?.totalCalls || 0,
        totalTokens: summary?.totalTokens || 0,
        totalCostUsd: Number((summary?.totalCostUsd || 0).toFixed(6)),
        monthlySoftLimit: softLimitForRole(role),
        softLimitWarnings: summary?.softLimitWarnings || 0,
    };
}

function usageMatch({ userId, from } = {}) {
    const match = { createdAt: { $gte: from }, action: /^ai_usage\./ };
    if (userId) match.userId = normalizeUserId(userId);
    return match;
}

function pct(value, total) {
    if (!total) return 0;
    return Number(((Number(value) || 0) / total * 100).toFixed(1));
}

async function buildUsageDashboard({ userId, role = 'user', days = 30 } = {}) {
    const safeDays = Math.max(1, Math.min(Number(days) || 30, 365));
    const from = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
    const monthlyFrom = monthStart();
    const userMatch = usageMatch({ userId, from });
    const monthlyMatch = usageMatch({ userId, from: monthlyFrom });

    const [windowSummary] = await UserLog.aggregate([
        { $match: userMatch },
        {
            $group: {
                _id: null,
                calls: { $sum: 1 },
                tokens: { $sum: '$aiTokensUsed' },
                costUsd: { $sum: '$aiCostEstimate' },
                softLimitWarnings: { $sum: { $cond: ['$metadata.softLimitWarning', 1, 0] } },
            },
        },
    ]);

    const [monthlySummary] = await UserLog.aggregate([
        { $match: monthlyMatch },
        {
            $group: {
                _id: null,
                calls: { $sum: 1 },
                tokens: { $sum: '$aiTokensUsed' },
                costUsd: { $sum: '$aiCostEstimate' },
                softLimitWarnings: { $sum: { $cond: ['$metadata.softLimitWarning', 1, 0] } },
            },
        },
    ]);

    const [daily, byAction, recent] = await Promise.all([
        UserLog.aggregate([
            { $match: userMatch },
            {
                $group: {
                    _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                    calls: { $sum: 1 },
                    tokens: { $sum: '$aiTokensUsed' },
                    costUsd: { $sum: '$aiCostEstimate' },
                },
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, date: '$_id', calls: 1, tokens: 1, costUsd: { $round: ['$costUsd', 6] } } },
        ]),
        UserLog.aggregate([
            { $match: userMatch },
            {
                $group: {
                    _id: '$action',
                    calls: { $sum: 1 },
                    tokens: { $sum: '$aiTokensUsed' },
                    costUsd: { $sum: '$aiCostEstimate' },
                },
            },
            { $sort: { tokens: -1 } },
            { $limit: 12 },
            { $project: { _id: 0, action: '$_id', calls: 1, tokens: 1, costUsd: { $round: ['$costUsd', 6] } } },
        ]),
        UserLog.find(userMatch)
            .sort({ createdAt: -1 })
            .limit(20)
            .select('action aiTokensUsed aiCostEstimate metadata createdAt')
            .lean(),
    ]);

    const monthlySoftLimit = softLimitForRole(role);
    const monthlyUsed = Number(monthlySummary?.tokens) || 0;
    return {
        generatedAt: new Date().toISOString(),
        period: {
            days: safeDays,
            from: from.toISOString(),
            to: new Date().toISOString(),
            monthlyFrom: monthlyFrom.toISOString(),
        },
        policy: {
            role,
            monthlySoftLimit,
            enforcement: 'soft_limit_monitoring',
            hardLimitEnabled: false,
            note: 'Usage is logged and surfaced for cost governance. Requests are not blocked by this ledger yet.',
        },
        summary: {
            calls: windowSummary?.calls || 0,
            tokens: windowSummary?.tokens || 0,
            costUsd: Number((windowSummary?.costUsd || 0).toFixed(6)),
            softLimitWarnings: windowSummary?.softLimitWarnings || 0,
        },
        monthly: {
            calls: monthlySummary?.calls || 0,
            usedTokens: monthlyUsed,
            softLimit: monthlySoftLimit,
            remainingTokens: Math.max(0, monthlySoftLimit - monthlyUsed),
            usedPercent: pct(monthlyUsed, monthlySoftLimit),
            costUsd: Number((monthlySummary?.costUsd || 0).toFixed(6)),
            exceededSoftLimit: monthlyUsed > monthlySoftLimit,
            softLimitWarnings: monthlySummary?.softLimitWarnings || 0,
        },
        daily,
        byAction,
        recent: recent.map((item) => ({
            id: String(item._id),
            action: item.action,
            tokens: item.aiTokensUsed || 0,
            costUsd: item.aiCostEstimate || 0,
            createdAt: item.createdAt,
            route: item.metadata?.route || '',
            model: item.metadata?.model || '',
            sessionId: item.metadata?.sessionId || '',
            questionId: item.metadata?.questionId || '',
            status: item.metadata?.status || '',
            scoringStyle: item.metadata?.scoringStyle || '',
            inputTokens: item.metadata?.inputTokens || 0,
            outputTokens: item.metadata?.outputTokens || 0,
            audioByteSize: item.metadata?.audioByteSize || 0,
        })),
    };
}

async function buildAdminUsageDashboard({ days = 30, limit = 20 } = {}) {
    const safeDays = Math.max(1, Math.min(Number(days) || 30, 365));
    const safeLimit = Math.max(1, Math.min(Number(limit) || 20, 100));
    const from = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
    const match = usageMatch({ from });

    const [summary] = await UserLog.aggregate([
        { $match: match },
        {
            $group: {
                _id: null,
                calls: { $sum: 1 },
                tokens: { $sum: '$aiTokensUsed' },
                costUsd: { $sum: '$aiCostEstimate' },
                users: { $addToSet: '$userId' },
                softLimitWarnings: { $sum: { $cond: ['$metadata.softLimitWarning', 1, 0] } },
            },
        },
    ]);

    const [topUsers, byAction, daily] = await Promise.all([
        UserLog.aggregate([
            { $match: match },
            {
                $group: {
                    _id: '$userId',
                    calls: { $sum: 1 },
                    tokens: { $sum: '$aiTokensUsed' },
                    costUsd: { $sum: '$aiCostEstimate' },
                    lastUsedAt: { $max: '$createdAt' },
                },
            },
            { $sort: { tokens: -1 } },
            { $limit: safeLimit },
            {
                $lookup: {
                    from: 'users',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'user',
                },
            },
            { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
            {
                $project: {
                    _id: 0,
                    userId: { $toString: '$_id' },
                    name: { $ifNull: ['$user.name', 'Unknown user'] },
                    email: { $ifNull: ['$user.email', ''] },
                    role: { $ifNull: ['$user.role', 'user'] },
                    calls: 1,
                    tokens: 1,
                    costUsd: { $round: ['$costUsd', 6] },
                    lastUsedAt: 1,
                },
            },
        ]),
        UserLog.aggregate([
            { $match: match },
            {
                $group: {
                    _id: '$action',
                    calls: { $sum: 1 },
                    tokens: { $sum: '$aiTokensUsed' },
                    costUsd: { $sum: '$aiCostEstimate' },
                },
            },
            { $sort: { tokens: -1 } },
            { $limit: 20 },
            { $project: { _id: 0, action: '$_id', calls: 1, tokens: 1, costUsd: { $round: ['$costUsd', 6] } } },
        ]),
        UserLog.aggregate([
            { $match: match },
            {
                $group: {
                    _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                    calls: { $sum: 1 },
                    tokens: { $sum: '$aiTokensUsed' },
                    costUsd: { $sum: '$aiCostEstimate' },
                    activeUsers: { $addToSet: '$userId' },
                },
            },
            { $sort: { _id: 1 } },
            {
                $project: {
                    _id: 0,
                    date: '$_id',
                    calls: 1,
                    tokens: 1,
                    costUsd: { $round: ['$costUsd', 6] },
                    activeUsers: { $size: '$activeUsers' },
                },
            },
        ]),
    ]);

    return {
        generatedAt: new Date().toISOString(),
        period: {
            days: safeDays,
            from: from.toISOString(),
            to: new Date().toISOString(),
        },
        policy: {
            freeMonthlySoftLimit: softLimitForRole('user'),
            studentMonthlySoftLimit: softLimitForRole('student'),
            adminMonthlySoftLimit: softLimitForRole('admin'),
            enforcement: 'soft_limit_monitoring',
            hardLimitEnabled: false,
        },
        summary: {
            calls: summary?.calls || 0,
            tokens: summary?.tokens || 0,
            costUsd: Number((summary?.costUsd || 0).toFixed(6)),
            activeUsers: (summary?.users || []).filter(Boolean).length,
            softLimitWarnings: summary?.softLimitWarnings || 0,
        },
        topUsers,
        byAction,
        daily,
    };
}

module.exports = {
    estimateTokensFromText,
    estimateTokensFromAudioBytes,
    estimateCostUSD,
    softLimitForRole,
    logAiUsage,
    getUsageSummary,
    buildUsageDashboard,
    buildAdminUsageDashboard,
};
