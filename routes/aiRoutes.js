const express = require('express');
const router = express.Router();
const multer = require('multer');
const { upload, audioUpload } = require('../middleware/uploadMiddleware');
const crypto = require('crypto');
const { PDFParse } = require('pdf-parse');
const { extractText } = require('docx');
const {
    analyzeResume,
    analyzeResumeLocal,
    generateResumeSuggestions
} = require('../services/resumeAIService');
const {
    generateInterviewQuestions,
    rateInterviewAnswer
} = require('../services/interviewAIService');
const JobDescription = require('../models/JobDescription');
const ResumeAnalysis = require('../models/ResumeAnalysis');
const InterviewQuestion = require('../models/InterviewQuestion');
const InterviewSessionRecord = require('../models/InterviewSessionRecord');
const InterviewActivityLog = require('../models/InterviewActivityLog');
const Resume = require('../models/Resume');
const { DEFAULT_QUESTIONS } = require('../data/defaultInterviewQuestions');
const { CATEGORY_AWARE_QUESTIONS } = require('../data/categoryAwareInterviewQuestions');
const { INTERVIEW_BENCHMARKS } = require('../data/interviewBenchmarkAnswers');
const AICache = require('../models/AICache');
const BiasThreshold = require('../models/BiasThreshold');
const UserLog = require('../models/UserLog');
const User = require('../models/User');
const { runResumeSkillGapPipeline } = require('../services/resumePipelineService');
const { runBiasAudit, getLatestBiasReports, getBiasDailySeries } = require('../services/biasAuditService');
const tts = require('../services/textToSpeech');
const { isDevAuthBypassEnabled, applyDevAuth, requireAuth, requireAuthOptional, requireRole } = require('../middleware/auth');
const { computeReadiness } = require('../services/readinessEngine');
const { aiRateLimiter } = require('../middleware/rateLimiter');

const ANALYSIS_TIMEOUT_MS = parseInt(process.env.ANALYSIS_TIMEOUT_MS || '25000', 10);
const MIN_RESUME_TEXT_LENGTH = parseInt(process.env.MIN_RESUME_TEXT_LENGTH || '80', 10);
const MAX_RESUME_TEXT_LENGTH = parseInt(process.env.MAX_RESUME_TEXT_LENGTH || '20000', 10);
const MAX_JOB_IDS = parseInt(process.env.MAX_JOB_IDS || '5', 10);

function withTimeout(promise, timeoutMs, message) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function estimateTokensFromText(text) {
    const chars = String(text || '').length;
    return Math.ceil(chars / 4);
}

function estimateCostUSD(tokens) {
    const costPer1k = parseFloat(process.env.AI_COST_PER_1K_TOKENS || '0.0004');
    return Number(((tokens / 1000) * costPer1k).toFixed(6));
}

async function createAuditLog({ userId, action, aiTokensUsed = 0, metadata = {} }) {
    try {
        await UserLog.create({
            userId: userId || null,
            action,
            aiTokensUsed,
            aiCostEstimate: estimateCostUSD(aiTokensUsed),
            metadata
        });
    } catch (error) {
        console.error('Audit log write failed:', error.message);
    }
}

async function createStepAuditLogs({ userId, analysisId, steps = [], jobIds = [] }) {
    if (!steps.length) {
        return;
    }

    const logs = steps.map((step) => ({
        userId: userId || null,
        action: 'resume_pipeline_step',
        aiTokensUsed: 0,
        aiCostEstimate: 0,
        metadata: {
            analysisId,
            stepName: step.stepName,
            stepStatus: step.status,
            durationMs: step.durationMs,
            hasError: Boolean(step.errorMessage),
            errorMessage: step.errorMessage || '',
            outputPreview: JSON.stringify(step.output || {}).slice(0, 500),
            jobIds,
            createdAt: step.createdAt || new Date().toISOString()
        }
    }));

    try {
        await UserLog.insertMany(logs, { ordered: false });
    } catch (error) {
        console.error('Step audit insert failed:', error.message);
    }
}

/**
 * Best-effort logger สำหรับ AI call ของ interview
 * จุดประสงค์: ให้ DB มี trace ทุกครั้งที่ AI ทำงาน — ไม่ต้องรอ user กด "Finish"
 *
 * SAFE: ห้าม throw ออกไปข้างนอก ห้ามใช้ await แบบที่ block response
 * เรียกแบบ fire-and-forget: `void logInterviewActivity({...}).catch(...)`
 */
async function logInterviewActivity(payload) {
    try {
        // ค่อย ๆ ดึง field — ถ้า payload incomplete ก็ยัง insert ได้
        const doc = {
            userId: payload.userId || null,
            userEmail: String(payload.userEmail || '').slice(0, 200),
            userRole: String(payload.userRole || '').slice(0, 32),
            source: payload.source || 'unknown',
            clientSessionId: String(payload.clientSessionId || '').slice(0, 64),
            jobTitle: String(payload.jobTitle || '').slice(0, 200),
            question: String(payload.question || '').slice(0, 1000),
            isStructured: Boolean(payload.isStructured),
            language: payload.language === 'en' ? 'en' : 'th',
            transcript: String(payload.transcript || '').slice(0, 5000),
            wordCount: Number(payload.wordCount) || 0,
            durationMs: Number(payload.durationMs) || 0,
            overallScore: Number(payload.overallScore) || 0,
            scores: payload.scores || {},
            rubricVersion: payload.rubricVersion || 'v2',
            feedback: String(payload.feedback || '').slice(0, 2000),
            strengthsCount: Array.isArray(payload.strengths) ? payload.strengths.length : 0,
            suggestionsCount: Array.isArray(payload.suggestions) ? payload.suggestions.length : 0,
            status: payload.status === 'failed' ? 'failed' : 'scored',
            aiLatencyMs: Number(payload.aiLatencyMs) || 0,
            errorDetail: String(payload.errorDetail || '').slice(0, 500),
            httpUserAgent: String(payload.httpUserAgent || '').slice(0, 300),
            httpIp: String(payload.httpIp || '').slice(0, 64),
        };
        const created = await InterviewActivityLog.create(doc);
        // เผยใน server log ให้ admin เห็นว่าระบบเขียน DB จริง — debug ง่ายขึ้น
        console.log(`[activity-log] ✓ saved ${doc.source} (${doc.status}) → _id=${created._id} score=${doc.overallScore}`);
    } catch (err) {
        // logging ห้ามล้ม route — แค่บอก console
        console.warn('[activity-log] ⚠ insert failed (ไม่กระทบ response):', err.message);
    }
}

async function requireAdmin(req, res, next) {
    try {
        if (req.isDevAuthBypass && isDevAuthBypassEnabled()) {
            return next();
        }
        if (!req.userId) {
            return res.status(401).json({ success: false, message: 'ไม่ได้รับการยืนยัน' });
        }
        const user = await User.findById(req.userId).select('role').lean();
        if (!user || String(user.role).toLowerCase() !== 'admin') {
            return res.status(403).json({ success: false, message: 'ไม่มีสิทธิ์เข้าถึง' });
        }
        next();
    } catch (error) {
        return res.status(500).json({ success: false, message: 'ไม่สามารถตรวจสอบสิทธิ์ได้' });
    }
}

function parseJobIds(body) {
    const rawJobIds = body.jobIds;
    const rawPositions = body.positions;

    if (rawJobIds) {
        if (Array.isArray(rawJobIds)) {
            return rawJobIds;
        }
        if (typeof rawJobIds === 'string') {
            try {
                const parsed = JSON.parse(rawJobIds);
                if (Array.isArray(parsed)) {
                    return parsed;
                }
            } catch (error) {
                return [rawJobIds];
            }
            return [rawJobIds];
        }
    }

    if (rawPositions) {
        if (Array.isArray(rawPositions)) {
            return rawPositions;
        }
        if (typeof rawPositions === 'string') {
            try {
                const parsed = JSON.parse(rawPositions);
                return Array.isArray(parsed) ? parsed : [rawPositions];
            } catch (error) {
                return [rawPositions];
            }
        }
    }

    return [];
}

function validateJobIds(jobIds) {
    const cleaned = (jobIds || [])
        .map((value) => String(value || '').trim())
        .filter(Boolean);

    const unique = Array.from(new Set(cleaned));

    if (!unique.length) {
        return { valid: false, message: 'กรุณาเลือกตำแหน่งงานอย่างน้อย 1 รายการ', value: [] };
    }
    if (unique.length > MAX_JOB_IDS) {
        return { valid: false, message: `เลือกตำแหน่งงานได้สูงสุด ${MAX_JOB_IDS} รายการ`, value: [] };
    }

    return { valid: true, value: unique };
}

function buildResumeFingerprint({ resumeText = '', jobIds = [] }) {
    const normalizedText = String(resumeText || '').trim().replace(/\s+/g, ' ');
    const normalizedJobIds = [...(jobIds || [])].map((id) => String(id || '').trim()).sort();
    const payload = JSON.stringify({
        resumeText: normalizedText,
        jobIds: normalizedJobIds
    });

    return crypto.createHash('sha256').update(payload).digest('hex');
}

async function resolveValidatedJobIds(jobIds) {
    let normalizedJobIds = [...jobIds];
    const jobsById = await JobDescription.find({ jobId: { $in: normalizedJobIds }, isActive: true }).select('jobId').lean();

    if (!jobsById.length) {
        const jobsByTitle = await JobDescription.find({ jobTitle: { $in: normalizedJobIds }, isActive: true }).select('jobId').lean();
        if (!jobsByTitle.length) {
            return { ok: false, message: 'ไม่พบข้อมูลตำแหน่งงานที่เลือก' };
        }
        normalizedJobIds = jobsByTitle.map((job) => job.jobId);
    }

    return { ok: true, jobIds: normalizedJobIds };
}

async function runAndPersistAnalysis({
    userId,
    resumeText,
    jobIds,
    fileMeta,
    source,
    resumeFingerprint,
    resumeId,
    requestStartedAt
}) {
    const pipelineResult = await withTimeout(
        runResumeSkillGapPipeline({
            resumeText,
            jobIds,
            cacheContext: {
                userId,
                resumeFingerprint,
                source
            }
        }),
        ANALYSIS_TIMEOUT_MS,
        'วิเคราะห์เกินเวลาที่กำหนด กรุณาลองใหม่อีกครั้ง'
    );

    const analysisDoc = await ResumeAnalysis.create({
        userId: userId || null,
        resumeId: resumeId || null,
        fileName: fileMeta.fileName,
        fileSize: fileMeta.fileSize,
        fileType: fileMeta.fileType,
        jobIds,
        resumeFingerprint,
        source,
        rawResumeTextLength: resumeText.length,
        resumeDetails: pipelineResult.finalOutput.resumeDetails,
        validation: {
            inputChecks: {
                hasFile: source === 'upload',
                hasJobIds: true,
                textLength: resumeText.trim().length,
                minTextLength: MIN_RESUME_TEXT_LENGTH,
                maxTextLength: MAX_RESUME_TEXT_LENGTH,
                maxJobIds: MAX_JOB_IDS
            },
            accepted: true
        },
        aiUsage: {
            mode: 'token-optimized',
            policy: 'rate-limit-timeout-validation',
            summarySource: pipelineResult.finalOutput?.aiUsage?.summarySource || 'ai'
        },
        pipelineSteps: pipelineResult.pipelineSteps,
        finalOutput: pipelineResult.finalOutput,
        status: 'completed'
    });

    await AICache.updateMany(
        {
            resumeFingerprint,
            userId: userId || null,
            $or: [{ resumeId: null }, { resumeId: { $exists: false } }]
        },
        {
            $set: {
                resumeId: analysisDoc._id
            }
        }
    );

    const estimatedTokens = estimateTokensFromText(resumeText);

    await createAuditLog({
        userId,
        action: 'resume_analysis_completed',
        aiTokensUsed: estimatedTokens,
        metadata: {
            analysisId: analysisDoc._id,
            fileName: fileMeta.fileName,
            fileType: fileMeta.fileType,
            fileSize: fileMeta.fileSize,
            textLength: resumeText.trim().length,
            totalDurationMs: Date.now() - requestStartedAt,
            jobIds,
            stepCount: pipelineResult.pipelineSteps.length,
            overallScore: pipelineResult.finalOutput?.overallScore || 0,
            aiUsage: pipelineResult.finalOutput?.aiUsage || {},
            source
        }
    });

    await createStepAuditLogs({
        userId,
        analysisId: analysisDoc._id,
        steps: pipelineResult.pipelineSteps,
        jobIds
    });

    return { analysisDoc, pipelineResult };
}

// Document parsing functions// Function to extract text from PDF
async function extractTextFromPDF(buffer) {
    try {
        const parser = new PDFParse({ data: buffer });
        const data = await parser.getText();
        if (typeof parser.destroy === 'function') {
            await parser.destroy();
        }
        return data?.text || '';
    } catch (error) {
        throw new Error('ไม่สามารถอ่าน PDF ได้: ' + error.message);
    }
}

// Function to extract text from DOCX
async function extractTextFromDOCX(buffer) {
    try {
        const text = await extractText({ buffer });
        return text;
    } catch (error) {
        throw new Error('ไม่สามารถอ่าน DOCX ได้: ' + error.message);
    }
}



router.use('/', require('./ai/resumeAiLegacy'));



router.use('/', require('./ai/interviewAiLegacy'));



router.use('/admin', require('./ai/adminAiLegacy'));

router.use('/', require('./ai/userAnalysesAi'));

router.use('/', require('./ai/interviewQuestionsAi'));

router.use('/', require('./ai/interviewSessionsAi'));

// ─── Whitebox AI — Transparency & Bias Control ──────────────────────────────
router.use('/', require('./ai/adminGovernanceAi'));

// ─── Text-to-Speech (Google Cloud TTS) ─────────────────────────────────
//
router.use('/tts', require('./ai/tts'));



module.exports = router;
