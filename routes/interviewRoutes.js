const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const InterviewSession = require('../models/InterviewSession');
const InterviewAnswer = require('../models/InterviewAnswer');
const InterviewReport = require('../models/InterviewReport');
const InterviewActivityLog = require('../models/InterviewActivityLog');
const User = require('../models/User');
const { requireAuth, requireRole } = require('../middleware/auth');
const { aiRateLimiter } = require('../middleware/rateLimiter');
const { coercePositiveInt } = require('../utils/coerceNumber');
const { logAiUsage, getUsageSummary, buildUsageDashboard, buildAdminUsageDashboard } = require('../services/aiUsageLedger');
const {
    selectQuestionsForSession,
    analyzeAudioAnswer,
    analyzeTextAnswer,
    generateFinalReport,
} = require('../services/interviewAIService');

const router = express.Router();
router.use(requireAuth);

const MAX_PROBES_PER_ANSWER = 2;

const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024 },
    fileFilter(req, file, cb) {
        const allowed = [
            'audio/webm', 'audio/wav', 'audio/wave', 'audio/x-wav',
            'audio/ogg', 'audio/mpeg', 'audio/mp4',
        ];
        if (allowed.includes(file.mimetype)) return cb(null, true);
        return cb(new Error(`Unsupported audio mime type: ${file.mimetype}`));
    },
});

async function loadSessionForUser(sessionId, userId) {
    return InterviewSession.findOne({ _id: sessionId, userId });
}

async function logInterviewActivity(payload) {
    try {
        await InterviewActivityLog.create({
            userId: payload.userId || null,
            userEmail: String(payload.userEmail || '').slice(0, 200),
            source: payload.source || 'interview-session',
            jobTitle: String(payload.jobTitle || '').slice(0, 200),
            question: String(payload.question || '').slice(0, 1000),
            transcript: String(payload.transcript || '').slice(0, 5000),
            overallScore: Number(payload.overallScore) || 0,
            scores: payload.scores || {},
            rubricVersion: payload.rubricVersion || 'v2',
            status: payload.status === 'failed' ? 'failed' : 'scored',
            aiLatencyMs: Number(payload.aiLatencyMs) || 0,
            errorDetail: String(payload.errorDetail || '').slice(0, 500),
        });
    } catch (err) {
        console.warn('[interview-session] activity log failed:', err.message);
    }
}

function formatAnalysisResponse(analysis, extra = {}) {
    const diagnostics = analysis.diagnostics || {
        wpm: analysis.wpm || 0,
        fillerWordsCount: analysis.fillerWordsCount || 0,
        durationMs: 0,
        pacingTip: '',
    };
    return {
        status: analysis.status || 'scored',
        transcript: analysis.transcript || '',
        wordCount: analysis.wordCount || 0,
        wpm: diagnostics.wpm ?? analysis.wpm ?? 0,
        fillerWordsCount: diagnostics.fillerWordsCount ?? analysis.fillerWordsCount ?? 0,
        rubricVersion: analysis.rubricVersion || 'v2',
        scoringStyle: analysis.scoringStyle || 'conservative',
        overallScore: analysis.overallScore || 0,
        scores: analysis.scores || {
            substance: 0, structure: 0, communication: 0, selfAwareness: 0,
        },
        evidence: analysis.evidence,
        diagnostics,
        feedback: analysis.feedback || '',
        strengths: analysis.strengths || [],
        suggestions: analysis.suggestions || [],
        probe: analysis.probe || analysis.suggestedProbe || { shouldProbe: false, question: '', missing: null, reason: '' },
        scoringProfile: analysis.scoringProfile,
        scoreWeights: analysis.scoreWeights,
        modeSpecificAssessment: analysis.modeSpecificAssessment,
        rubricExplain: analysis.rubricExplain,
        scoringEvidence: analysis.scoringEvidence,
        capsApplied: analysis.capsApplied || [],
        coreMetricStatus: analysis.coreMetricStatus,
        userFacingFeedback: analysis.userFacingFeedback,
        developerRubricDebug: analysis.developerRubricDebug,
        edgeCaseFlags: analysis.edgeCaseFlags || [],
        nextAction: analysis.nextAction || 'turn_back',
        aiDebug: analysis.aiDebug,
        quotaUsage: analysis.quotaUsage,
        errorDetail: analysis.errorDetail || null,
        ...extra,
    };
}

function analysisFingerprint(parts = []) {
    const hash = crypto.createHash('sha256');
    for (const part of parts) {
        if (Buffer.isBuffer(part)) hash.update(part);
        else hash.update(String(part ?? ''));
        hash.update('\n::\n');
    }
    return hash.digest('hex');
}

function buildAnswerUpdateFields(analysis, meta) {
    const diagnostics = {
        wpm: analysis.diagnostics?.wpm ?? analysis.wpm ?? 0,
        fillerWordsCount: analysis.diagnostics?.fillerWordsCount ?? analysis.fillerWordsCount ?? 0,
        durationMs: meta.durationMsNum,
    };
    return {
        sessionId: meta.sessionId,
        userId: meta.userId,
        questionId: meta.questionId,
        questionText: meta.questionText,
        audioMimeType: meta.mimeType,
        audioDurationMs: meta.durationMsNum,
        audioByteSize: meta.byteSize,
        analysisFingerprint: meta.analysisFingerprint || '',
        transcript: analysis.transcript || '',
        wordCount: analysis.wordCount || 0,
        diagnostics,
        rubricVersion: analysis.rubricVersion || 'v2',
        scoringStyle: analysis.scoringStyle || 'conservative',
        overallScore: analysis.overallScore || 0,
        scores: analysis.scores || {},
        scoringProfile: analysis.scoringProfile || {},
        scoreWeights: analysis.scoreWeights || {},
        modeSpecificAssessment: analysis.modeSpecificAssessment || {},
        rubricExplain: analysis.rubricExplain || {},
        scoringEvidence: analysis.scoringEvidence || {},
        capsApplied: analysis.capsApplied || [],
        coreMetricStatus: analysis.coreMetricStatus || {},
        userFacingFeedback: analysis.userFacingFeedback || analysis.feedback || '',
        developerRubricDebug: analysis.developerRubricDebug || null,
        edgeCaseFlags: analysis.edgeCaseFlags || [],
        aiDebug: analysis.aiDebug || {},
        nextAction: analysis.nextAction || 'turn_back',
        suggestedProbe: analysis.probe || {},
        feedback: analysis.feedback || '',
        strengths: analysis.strengths || [],
        suggestions: analysis.suggestions || [],
        status: analysis.status === 'failed' ? 'failed' : 'scored',
    };
}

// ─── POST /sessions ─────────────────────────────────────────────────────────

async function attachQuotaUsage(req, analysis, meta = {}) {
    const quotaUsage = await logAiUsage({
        userId: req.userId,
        role: req.user?.role || 'user',
        action: meta.action || 'interview_answer',
        route: req.originalUrl,
        sessionId: meta.sessionId ? String(meta.sessionId) : '',
        questionId: meta.questionId || '',
        promptText: [meta.questionText, meta.jobTitle, meta.questionMode, meta.expectedSignals?.join?.(',')].filter(Boolean).join('\n'),
        transcript: analysis?.transcript || meta.transcript || '',
        responseText: JSON.stringify({
            overallScore: analysis?.overallScore,
            scoringProfile: analysis?.scoringProfile,
            feedback: analysis?.feedback,
            suggestions: analysis?.suggestions,
        }),
        audioByteSize: meta.audioByteSize || 0,
        metadata: {
            scoringStyle: analysis?.scoringStyle || meta.scoringStyle || 'conservative',
            status: analysis?.status || 'unknown',
            source: meta.source || '',
        },
    });
    return { ...analysis, quotaUsage };
}

function buildComparisonDelta(standard, conservative) {
    const scoringProfile = {};
    ['quality', 'communication', 'personality', 'strategicQuestioning'].forEach((key) => {
        scoringProfile[key] = (conservative?.scoringProfile?.[key] || 0) - (standard?.scoringProfile?.[key] || 0);
    });
    return {
        overallScore: (conservative?.overallScore || 0) - (standard?.overallScore || 0),
        scoringProfile,
        capsAdded: (conservative?.capsApplied || [])
            .map((c) => c.rule)
            .filter((rule) => !(standard?.capsApplied || []).some((c) => c.rule === rule)),
        explanationDelta: 'Conservative scoring requires concrete evidence before high scores and adds caps for generic, short, missing-result, or non-core answers.',
    };
}

function inferQuestionModes(category = '') {
    const normalized = String(category || '').toLowerCase();
    if (normalized.includes('technical')) return { questionMode: 'technical', evaluationMode: 'keyword_depth' };
    if (normalized.includes('strategic') || normalized.includes('motivation')) {
        return { questionMode: 'company_understanding', evaluationMode: 'motivation_fit' };
    }
    if (normalized.includes('situational')) return { questionMode: 'growth_mindset', evaluationMode: 'mindset_signal' };
    return { questionMode: 'behavioral_experience', evaluationMode: 'star_impact' };
}

function inferExpectedSignals(question = {}) {
    const fromQuestion = Array.isArray(question.expectedSignals) ? question.expectedSignals : [];
    const keyPoints = Array.isArray(question.keyPoints) ? question.keyPoints : [];
    if (fromQuestion.length) return fromQuestion.map((s) => String(s).trim()).filter(Boolean).slice(0, 12);

    const modes = inferQuestionModes(question.focusArea || question.questionSourceLabel || question.category);
    const defaults = {
        technical: ['core concepts', 'role keywords', 'correctness', 'trade-offs'],
        behavioral_experience: ['situation', 'task', 'action', 'result', 'measurable impact'],
        growth_mindset: ['ownership', 'learning', 'constructive action', 'reflection'],
        company_understanding: ['role motivation', 'selected company context', 'fit', 'concrete contribution'],
    };
    return Array.from(new Set([...(defaults[modes.questionMode] || []), ...keyPoints])).slice(0, 12);
}

function sanitizePreparedQuestions(rawQuestions = [], fallbackCompanyName = '') {
    if (!Array.isArray(rawQuestions)) return [];
    return rawQuestions
        .map((question, index) => {
            const text = String(question?.question || question?.questionTh || question?.questionEn || '').trim();
            if (!text) return null;
            const category = question?.category === 'unstructured' ? 'unstructured' : 'structured';
            const sourceLabel = String(question?.questionSourceLabel || question?.focusArea || '').trim();
            const inferred = inferQuestionModes(sourceLabel || question?.focusArea || '');
            const allowedQuestionModes = ['technical', 'behavioral_experience', 'growth_mindset', 'company_understanding'];
            const allowedEvaluationModes = ['keyword_depth', 'star_impact', 'mindset_signal', 'motivation_fit'];
            const questionMode = allowedQuestionModes.includes(question?.questionMode) ? question.questionMode : inferred.questionMode;
            const evaluationMode = allowedEvaluationModes.includes(question?.evaluationMode) ? question.evaluationMode : inferred.evaluationMode;
            const companyName = String(question?.companyName || fallbackCompanyName || '').trim().slice(0, 160);
            const sourceType = ['resume_based', 'role_based', 'company_based', 'hybrid'].includes(question?.sourceType)
                ? question.sourceType
                : (companyName && question?.sourceExperience ? 'hybrid' : companyName ? 'company_based' : question?.sourceExperience ? 'resume_based' : 'role_based');
            return {
                id: String(question?.id || `prep-${index + 1}`).slice(0, 80),
                questionRefId: null,
                question: text.slice(0, 1000),
                guidelines: Array.isArray(question?.guidelines) ? question.guidelines.map((g) => String(g).trim()).filter(Boolean).slice(0, 8) : [],
                category,
                focusArea: String(question?.focusArea || sourceLabel || '').trim().slice(0, 80),
                difficultyTier: ['easy', 'medium', 'hard'].includes(question?.difficultyTier) ? question.difficultyTier : 'medium',
                questionMode,
                evaluationMode,
                expectedSignals: inferExpectedSignals(question),
                strategicQuestionEligible: Boolean(question?.strategicQuestionEligible),
                companyName,
                sourceType,
                whyLikelyAsked: String(question?.whyLikelyAsked || '').trim().slice(0, 1000),
                yourAngle: String(question?.yourAngle || '').trim().slice(0, 1000),
                keyPoints: Array.isArray(question?.keyPoints) ? question.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 12) : [],
                sourceExperience: String(question?.sourceExperience || '').trim().slice(0, 1200),
                careerLevel: String(question?.careerLevel || '').trim().slice(0, 80),
                questionSourceLabel: sourceLabel.slice(0, 120),
            };
        })
        .filter(Boolean);
}

router.get('/admin/usage-summary', requireRole('admin'), async (req, res) => {
    try {
        const data = await getUsageSummary({
            userId: req.query.userId || null,
            role: req.user?.role || 'admin',
            days: Math.min(parseInt(req.query.days || '30', 10), 365),
        });
        res.json({ success: true, data });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message || 'Could not load AI usage summary' });
    }
});

router.get('/me/usage-dashboard', async (req, res) => {
    try {
        const user = req.user || await User.findById(req.userId).lean();
        const role = user?.role || 'user';
        const data = await buildUsageDashboard({
            userId: req.userId,
            role,
            days: Math.min(parseInt(req.query.days || '30', 10), 365),
        });
        res.json({ success: true, data });
    } catch (err) {
        console.error('[usage-dashboard] user error:', err);
        res.status(500).json({ success: false, message: err.message || 'Could not load usage dashboard' });
    }
});

router.get('/admin/usage-dashboard', requireRole('admin'), async (req, res) => {
    try {
        const data = await buildAdminUsageDashboard({
            days: Math.min(parseInt(req.query.days || '30', 10), 365),
            limit: Math.min(parseInt(req.query.limit || '20', 10), 100),
        });
        res.json({ success: true, data });
    } catch (err) {
        console.error('[usage-dashboard] admin error:', err);
        res.status(500).json({ success: false, message: err.message || 'Could not load admin usage dashboard' });
    }
});

router.get('/me/scoring-proof', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '10', 10), 50);
        const answers = await InterviewAnswer.find({ userId: req.userId, status: 'scored' })
            .sort({ createdAt: -1 })
            .limit(limit)
            .select('sessionId questionId questionText transcript overallScore scoringStyle scoringProfile scoreWeights modeSpecificAssessment rubricExplain scoringEvidence capsApplied coreMetricStatus edgeCaseFlags aiDebug.model createdAt')
            .lean();

        const capCount = answers.reduce((sum, answer) => sum + ((answer.capsApplied || []).length ? 1 : 0), 0);
        const corePassCount = answers.filter((answer) => answer.coreMetricStatus?.passed).length;
        res.json({
            success: true,
            data: {
                generatedAt: new Date().toISOString(),
                policy: {
                    scoringEngine: 'Gemini proposes transcript/initial JSON; backend normalizes, caps, weights, stores evidence, and returns the final approved score.',
                    defaultScoringStyle: 'conservative',
                    highScoreRule: '80+ requires concrete evidence, sufficient detail, and role-relevant depth.',
                    pipeline: 'Gemini-direct audio transcription and analysis; Google Cloud STT is not a separate service in this release.',
                },
                summary: {
                    answersReturned: answers.length,
                    answersWithCaps: capCount,
                    coreMetricPassRate: answers.length ? Number((corePassCount / answers.length * 100).toFixed(1)) : 0,
                },
                answers: answers.map((answer) => ({
                    id: String(answer._id),
                    sessionId: String(answer.sessionId || ''),
                    questionId: answer.questionId,
                    questionText: answer.questionText,
                    transcript: answer.transcript,
                    overallScore: answer.overallScore,
                    scoringStyle: answer.scoringStyle,
                    scoringProfile: answer.scoringProfile,
                    scoreWeights: answer.scoreWeights,
                    modeSpecificAssessment: answer.modeSpecificAssessment,
                    rubricExplain: answer.rubricExplain,
                    scoringEvidence: answer.scoringEvidence,
                    capsApplied: answer.capsApplied || [],
                    coreMetricStatus: answer.coreMetricStatus,
                    edgeCaseFlags: answer.edgeCaseFlags || [],
                    model: answer.aiDebug?.model || '',
                    createdAt: answer.createdAt,
                })),
            },
        });
    } catch (err) {
        console.error('[scoring-proof] user error:', err);
        res.status(500).json({ success: false, message: err.message || 'Could not load scoring proof' });
    }
});

router.post('/admin/scoring-ab-test', requireRole('admin'), aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const transcript = String(body.transcript || '').trim();
    const question = String(body.question || '').trim();
    if (!question) return res.status(400).json({ success: false, message: 'question is required' });
    if (!transcript) return res.status(400).json({ success: false, message: 'transcript is required' });

    try {
        const expectedSignals = Array.isArray(body.expectedSignals)
            ? body.expectedSignals
            : String(body.expectedSignals || '').split(',').map((s) => s.trim()).filter(Boolean);
        const baseParams = {
            transcript: transcript.slice(0, 4000),
            question: question.slice(0, 900),
            jobTitle: body.jobTitle ? String(body.jobTitle).slice(0, 120) : '',
            isStructured: body.isStructured !== false,
            durationMs: coercePositiveInt(body.durationMs || 30000),
            language: body.language === 'en' ? 'en' : 'th',
            resumeContext: body.resumeContext ? String(body.resumeContext).slice(0, 3000) : '',
            questionMode: body.questionMode,
            evaluationMode: body.evaluationMode,
            expectedSignals,
            strategicQuestionEligible: body.strategicQuestionEligible === true || String(body.strategicQuestionEligible) === 'true',
            focusArea: body.focusArea || '',
            probeCount: Number(body.probeCount) || 0,
        };
        const standard = await analyzeTextAnswer({ ...baseParams, scoringStyle: 'standard' });
        const conservative = await analyzeTextAnswer({ ...baseParams, scoringStyle: 'conservative' });
        const quotaUsage = await logAiUsage({
            userId: req.userId,
            role: req.user?.role || 'admin',
            action: 'interview_scoring_ab_test',
            route: req.originalUrl,
            promptText: `${baseParams.question}\n${baseParams.jobTitle}\n${expectedSignals.join(',')}`,
            transcript: baseParams.transcript,
            responseText: JSON.stringify({ standard: standard.overallScore, conservative: conservative.overallScore }),
            metadata: { scoringStyle: 'ab-test', standardScore: standard.overallScore, conservativeScore: conservative.overallScore },
        });
        res.json({
            success: true,
            data: {
                abComparison: {
                    standard,
                    conservative,
                    delta: buildComparisonDelta(standard, conservative),
                },
                quotaUsage,
            },
        });
    } catch (err) {
        console.error('[scoring-ab-test] error:', err);
        res.status(500).json({ success: false, message: err.message || 'Could not run scoring A/B test' });
    }
});

router.post('/sessions', async (req, res) => {
    try {
        const {
            jobTitle,
            companyName = '',
            jobDescription,
            resumeContext = '',
            difficulty = 'intermediate',
            count,
            language = 'th',
            questions: preparedQuestions,
        } = req.body || {};

        if (!jobTitle || !String(jobTitle).trim()) {
            return res.status(400).json({ success: false, message: 'jobTitle is required' });
        }

        const safeCompanyName = String(companyName || '').trim().slice(0, 160);
        const providedQuestions = sanitizePreparedQuestions(preparedQuestions, safeCompanyName);
        let questions;
        try {
            if (providedQuestions.length) {
                questions = providedQuestions;
            } else {
                questions = await selectQuestionsForSession({
                    jobTitle,
                    count,
                    difficulty,
                    level: difficulty,
                    language,
                });
            }
        } catch (poolErr) {
            if (poolErr.code === 'QUESTION_POOL_EMPTY') {
                return res.status(503).json({ success: false, message: poolErr.message });
            }
            throw poolErr;
        }

        const session = await InterviewSession.create({
            userId: req.userId,
            jobTitle: String(jobTitle).trim(),
            companyName: safeCompanyName,
            jobDescription: String(jobDescription || '').slice(0, 5000),
            resumeText: String(resumeContext || '').slice(0, 10000),
            difficulty,
            language: language === 'en' ? 'en' : 'th',
            questions,
            status: 'active',
        });

        return res.status(201).json({
            success: true,
            data: {
                sessionId: session._id,
                jobTitle: session.jobTitle,
                companyName: session.companyName,
                difficulty: session.difficulty,
                questions: session.questions,
                status: session.status,
                startedAt: session.startedAt,
            },
        });
    } catch (err) {
        console.error('Create interview session error:', err);
        return res.status(500).json({ success: false, message: err.message || 'Could not create interview session' });
    }
});

router.get('/sessions', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '20', 10), 50);
        const skip = Math.max(parseInt(req.query.skip || '0', 10), 0);

        const [sessions, total] = await Promise.all([
            InterviewSession.find({ userId: req.userId })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .select('jobTitle difficulty status startedAt completedAt questions createdAt')
                .lean(),
            InterviewSession.countDocuments({ userId: req.userId }),
        ]);

        res.json({
            success: true,
            data: {
                sessions: sessions.map((s) => ({
                    id: s._id,
                    jobTitle: s.jobTitle,
                    difficulty: s.difficulty,
                    status: s.status,
                    questionsCount: (s.questions || []).length,
                    startedAt: s.startedAt,
                    completedAt: s.completedAt,
                    createdAt: s.createdAt,
                })),
                total,
                limit,
                skip,
            },
        });
    } catch (err) {
        console.error('List interview sessions error:', err);
        res.status(500).json({ success: false, message: 'Could not load sessions' });
    }
});

router.get('/sessions/:id', async (req, res) => {
    try {
        const session = await loadSessionForUser(req.params.id, req.userId);
        if (!session) return res.status(404).json({ success: false, message: 'Session not found' });

        const [answers, report] = await Promise.all([
            InterviewAnswer.find({ sessionId: session._id }).sort({ createdAt: 1 }).lean(),
            InterviewReport.findOne({ sessionId: session._id }).lean(),
        ]);

        res.json({
            success: true,
            data: { session, answers, report },
        });
    } catch (err) {
        console.error('Get interview session error:', err);
        res.status(500).json({ success: false, message: 'Could not load session' });
    }
});

// ─── POST /sessions/:id/answer ─────────────────────────────────────────────

router.post('/sessions/:id/answer', (req, res, next) => {
    audioUpload.single('audio')(req, res, (err) => {
        if (err) return res.status(400).json({ success: false, message: err.message });
        next();
    });
}, async (req, res) => {
    const startedAt = Date.now();
    try {
        const { questionId, durationMs } = req.body || {};
        if (!questionId) return res.status(400).json({ success: false, message: 'questionId required' });
        if (!req.file) return res.status(400).json({ success: false, message: 'audio file is required' });

        const durationMsNum = coercePositiveInt(durationMs);

        const session = await loadSessionForUser(req.params.id, req.userId);
        if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
        if (session.status === 'completed') {
            return res.status(409).json({ success: false, message: 'Session is already completed' });
        }

        const question = (session.questions || []).find((q) => q.id === questionId);
        if (!question) return res.status(404).json({ success: false, message: 'Question not found in this session' });

        const mimeType = req.file.mimetype;
        const byteSize = req.file.size || 0;
        const fingerprint = analysisFingerprint([
            'audio-answer',
            session._id,
            questionId,
            session.language || 'th',
            mimeType,
            durationMsNum,
            req.file.buffer,
        ]);

        const cached = await InterviewAnswer.findOne({
            sessionId: session._id,
            questionId,
            analysisFingerprint: fingerprint,
            status: 'scored',
        }).lean();
        if (cached) {
            req.file.buffer = null;
            return res.json({
                success: true,
                data: formatAnalysisResponse(cached, { answerId: cached._id, cached: true }),
            });
        }

        const analysis = await analyzeAudioAnswer({
            audioBuffer: req.file.buffer,
            mimeType,
            durationMs: durationMsNum,
            question: question.question,
            jobTitle: session.jobTitle,
            difficulty: session.difficulty,
            isStructured: question.category === 'structured',
            resumeContext: session.resumeText || '',
            questionMode: question.questionMode,
            evaluationMode: question.evaluationMode,
            expectedSignals: question.expectedSignals || [],
            strategicQuestionEligible: question.strategicQuestionEligible,
            focusArea: question.focusArea,
            language: session.language || 'th',
            probeCount: 0,
            scoringStyle: req.body?.scoringStyle,
        });

        req.file.buffer = null;

        const updateFields = buildAnswerUpdateFields(analysis, {
            sessionId: session._id,
            userId: req.userId,
            questionId,
            questionText: question.question,
            mimeType,
            durationMsNum,
            byteSize,
            analysisFingerprint: fingerprint,
        });

        const saved = await InterviewAnswer.findOneAndUpdate(
            { sessionId: session._id, questionId },
            { $set: updateFields },
            { upsert: true, new: true, setDefaultsOnInsert: true },
        );

        void logInterviewActivity({
            userId: req.userId,
            source: 'interview-answer',
            jobTitle: session.jobTitle,
            question: question.question,
            transcript: analysis.transcript,
            overallScore: analysis.overallScore,
            scores: analysis.scores,
            status: analysis.status,
            aiLatencyMs: Date.now() - startedAt,
            errorDetail: analysis.errorDetail,
        });

        const responseAnalysis = await attachQuotaUsage(req, analysis, {
            action: 'interview_answer_audio',
            source: 'interview-answer',
            sessionId: session._id,
            questionId,
            questionText: question.question,
            jobTitle: session.jobTitle,
            questionMode: question.questionMode,
            expectedSignals: question.expectedSignals || [],
            audioByteSize: byteSize,
        });

        return res.json({
            success: true,
            data: formatAnalysisResponse(responseAnalysis, { answerId: saved._id }),
        });
    } catch (err) {
        console.error('Submit answer error:', err);
        return res.status(500).json({
            success: false,
            message: err.message || 'Could not score answer',
        });
    }
});

// ─── POST /sessions/:id/probe — follow-up answer (max 2 per main question) ─

router.post('/sessions/:id/text-answer', async (req, res) => {
    const startedAt = Date.now();
    try {
        const { questionId, transcript, durationMs } = req.body || {};
        if (!questionId) return res.status(400).json({ success: false, message: 'questionId required' });
        if (!transcript || !String(transcript).trim()) {
            return res.status(400).json({ success: false, message: 'transcript required' });
        }

        const durationMsNum = coercePositiveInt(durationMs || 30000);
        const session = await loadSessionForUser(req.params.id, req.userId);
        if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
        if (session.status === 'completed') {
            return res.status(409).json({ success: false, message: 'Session is already completed' });
        }

        const question = (session.questions || []).find((q) => q.id === questionId);
        if (!question) return res.status(404).json({ success: false, message: 'Question not found in this session' });

        const transcriptText = String(transcript).slice(0, 4000);
        const fingerprint = analysisFingerprint([
            'text-answer',
            session._id,
            questionId,
            session.language || 'th',
            transcriptText.trim(),
        ]);
        const cached = await InterviewAnswer.findOne({
            sessionId: session._id,
            questionId,
            analysisFingerprint: fingerprint,
            status: 'scored',
        }).lean();
        if (cached) {
            return res.json({
                success: true,
                data: formatAnalysisResponse(cached, { answerId: cached._id, cached: true }),
            });
        }

        const analysis = await analyzeTextAnswer({
            transcript: transcriptText,
            durationMs: durationMsNum,
            question: question.question,
            jobTitle: session.jobTitle,
            difficulty: session.difficulty,
            isStructured: question.category === 'structured',
            resumeContext: session.resumeText || '',
            language: session.language || 'th',
            questionMode: question.questionMode,
            evaluationMode: question.evaluationMode,
            expectedSignals: question.expectedSignals || [],
            strategicQuestionEligible: question.strategicQuestionEligible,
            focusArea: question.focusArea,
            probeCount: 0,
            scoringStyle: req.body?.scoringStyle,
        });

        const updateFields = buildAnswerUpdateFields(analysis, {
            sessionId: session._id,
            userId: req.userId,
            questionId,
            questionText: question.question,
            mimeType: 'text/plain',
            durationMsNum,
            byteSize: Buffer.byteLength(transcriptText, 'utf8'),
            analysisFingerprint: fingerprint,
        });

        const saved = await InterviewAnswer.findOneAndUpdate(
            { sessionId: session._id, questionId },
            { $set: updateFields },
            { upsert: true, new: true, setDefaultsOnInsert: true },
        );

        void logInterviewActivity({
            userId: req.userId,
            source: 'interview-admin-text-answer',
            jobTitle: session.jobTitle,
            question: question.question,
            transcript: analysis.transcript,
            overallScore: analysis.overallScore,
            scores: analysis.scores,
            status: analysis.status,
            aiLatencyMs: Date.now() - startedAt,
            errorDetail: analysis.errorDetail,
        });

        const responseAnalysis = await attachQuotaUsage(req, analysis, {
            action: 'interview_answer_text',
            source: 'interview-admin-text-answer',
            sessionId: session._id,
            questionId,
            questionText: question.question,
            jobTitle: session.jobTitle,
            questionMode: question.questionMode,
            expectedSignals: question.expectedSignals || [],
            transcript: transcriptText,
        });

        return res.json({
            success: true,
            data: formatAnalysisResponse(responseAnalysis, { answerId: saved._id }),
        });
    } catch (err) {
        console.error('Submit text answer error:', err);
        return res.status(500).json({
            success: false,
            message: err.message || 'Could not score text answer',
        });
    }
});

router.post('/sessions/:id/probe', (req, res, next) => {
    audioUpload.single('audio')(req, res, (err) => {
        if (err) return res.status(400).json({ success: false, message: err.message });
        next();
    });
}, async (req, res) => {
    const startedAt = Date.now();
    try {
        const { questionId, probeQuestion, probeReason, durationMs } = req.body || {};
        if (!questionId) return res.status(400).json({ success: false, message: 'questionId required' });
        if (!probeQuestion || !String(probeQuestion).trim()) {
            return res.status(400).json({ success: false, message: 'probeQuestion required' });
        }
        if (!req.file) return res.status(400).json({ success: false, message: 'audio file is required' });

        const durationMsNum = coercePositiveInt(durationMs);

        const session = await loadSessionForUser(req.params.id, req.userId);
        if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
        if (session.status === 'completed') {
            return res.status(409).json({ success: false, message: 'Session is already completed' });
        }

        const question = (session.questions || []).find((q) => q.id === questionId);
        if (!question) return res.status(404).json({ success: false, message: 'Question not found in this session' });

        const mainAnswer = await InterviewAnswer.findOne({
            sessionId: session._id,
            questionId,
            userId: req.userId,
        });

        if (!mainAnswer) {
            return res.status(409).json({
                success: false,
                message: 'Main answer not found for this question — submit the main answer first',
            });
        }

        const probes = mainAnswer.probes || [];
        if (probes.length >= MAX_PROBES_PER_ANSWER) {
            return res.status(409).json({
                success: false,
                message: `Maximum ${MAX_PROBES_PER_ANSWER} probes per question reached`,
            });
        }

        const mimeType = req.file.mimetype;
        const analysis = await analyzeAudioAnswer({
            audioBuffer: req.file.buffer,
            mimeType,
            durationMs: durationMsNum,
            question: String(probeQuestion).trim(),
            jobTitle: session.jobTitle,
            difficulty: session.difficulty,
            isStructured: question.category === 'structured',
            resumeContext: session.resumeText || '',
            questionMode: question.questionMode,
            evaluationMode: question.evaluationMode,
            expectedSignals: question.expectedSignals || [],
            strategicQuestionEligible: question.strategicQuestionEligible,
            focusArea: question.focusArea,
            language: session.language || 'th',
            probeCount: probes.length + 1,
            scoringStyle: req.body?.scoringStyle,
        });

        req.file.buffer = null;

        if (analysis.status === 'failed') {
            void logInterviewActivity({
                userId: req.userId,
                source: 'interview-probe',
                jobTitle: session.jobTitle,
                question: String(probeQuestion).trim(),
                transcript: analysis.transcript,
                overallScore: analysis.overallScore,
                scores: analysis.scores,
                status: analysis.status,
                aiLatencyMs: Date.now() - startedAt,
                errorDetail: analysis.errorDetail,
            });

            const responseAnalysis = await attachQuotaUsage(req, analysis, {
                action: 'interview_probe_audio',
                source: 'interview-probe',
                sessionId: session._id,
                questionId,
                questionText: String(probeQuestion).trim(),
                jobTitle: session.jobTitle,
                questionMode: question.questionMode,
                expectedSignals: question.expectedSignals || [],
                audioByteSize: req.file?.size || 0,
            });

            return res.json({
                success: true,
                data: formatAnalysisResponse(responseAnalysis, {
                    answerId: mainAnswer._id,
                    probeIndex: null,
                }),
            });
        }

        const probeEntry = {
            question: String(probeQuestion).trim(),
            answer: analysis.transcript || '',
            reason: String(probeReason || '').trim(),
            missing: String(analysis.probe?.missing || '').trim(),
            turnBackReason: String(analysis.probe?.turnBackReason || '').trim(),
            askedAt: new Date(),
            overallScore: analysis.overallScore || 0,
            scores: analysis.scores || {},
            scoringProfile: analysis.scoringProfile || {},
            scoreWeights: analysis.scoreWeights || {},
            edgeCaseFlags: analysis.edgeCaseFlags || [],
            nextAction: analysis.nextAction || 'turn_back',
            scoringEvidence: analysis.scoringEvidence || {},
            capsApplied: analysis.capsApplied || [],
            coreMetricStatus: analysis.coreMetricStatus || {},
            feedback: analysis.feedback || '',
            status: analysis.status === 'failed' ? 'failed' : 'scored',
        };

        mainAnswer.probes = [...probes, probeEntry];
        await mainAnswer.save();

        void logInterviewActivity({
            userId: req.userId,
            source: 'interview-probe',
            jobTitle: session.jobTitle,
            question: probeEntry.question,
            transcript: analysis.transcript,
            overallScore: analysis.overallScore,
            scores: analysis.scores,
            status: analysis.status,
            aiLatencyMs: Date.now() - startedAt,
            errorDetail: analysis.errorDetail,
        });

        const responseAnalysis = await attachQuotaUsage(req, analysis, {
            action: 'interview_probe_audio',
            source: 'interview-probe',
            sessionId: session._id,
            questionId,
            questionText: String(probeQuestion).trim(),
            jobTitle: session.jobTitle,
            questionMode: question.questionMode,
            expectedSignals: question.expectedSignals || [],
            audioByteSize: req.file?.size || 0,
        });

        return res.json({
            success: true,
            data: formatAnalysisResponse(responseAnalysis, {
                answerId: mainAnswer._id,
                probeIndex: mainAnswer.probes.length - 1,
            }),
        });
    } catch (err) {
        console.error('Submit probe error:', err);
        return res.status(500).json({
            success: false,
            message: err.message || 'Could not score probe answer',
        });
    }
});

router.post('/sessions/:id/abandon', async (req, res) => {
    try {
        const session = await loadSessionForUser(req.params.id, req.userId);
        if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
        if (session.status === 'completed') {
            return res.json({ success: true, data: { sessionStatus: session.status } });
        }

        session.status = 'abandoned';
        await session.save();
        return res.json({ success: true, data: { sessionStatus: session.status } });
    } catch (err) {
        console.error('Abandon session error:', err);
        return res.status(500).json({ success: false, message: 'Could not abandon session' });
    }
});

router.post('/sessions/:id/finish', async (req, res) => {
    try {
        const session = await loadSessionForUser(req.params.id, req.userId);
        if (!session) return res.status(404).json({ success: false, message: 'Session not found' });

        if (session.status === 'completed') {
            const existing = await InterviewReport.findOne({ sessionId: session._id }).lean();
            return res.json({ success: true, data: { report: existing, sessionStatus: session.status } });
        }

        const answers = await InterviewAnswer.find({ sessionId: session._id, status: 'scored' }).lean();
        const reportData = await generateFinalReport({ session: session.toObject(), answers });

        const report = await InterviewReport.findOneAndUpdate(
            { sessionId: session._id },
            {
                $set: {
                    sessionId: session._id,
                    userId: req.userId,
                    overallScore: reportData.overallScore,
                    categoryScores: reportData.categoryScores,
                    strengths: reportData.strengths,
                    weaknesses: reportData.weaknesses,
                    improvementPlan: reportData.improvementPlan,
                    summary: reportData.summary,
                    questionsAnswered: reportData.questionsAnswered,
                    questionsTotal: reportData.questionsTotal,
                },
            },
            { upsert: true, new: true, setDefaultsOnInsert: true },
        );

        session.status = 'completed';
        session.completedAt = new Date();
        await session.save();

        res.json({ success: true, data: { report, sessionStatus: session.status } });
    } catch (err) {
        console.error('Finish session error:', err);
        res.status(500).json({ success: false, message: 'Could not finalize session' });
    }
});

module.exports = router;
