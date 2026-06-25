const crypto = require('crypto');
const { PDFParse } = require('pdf-parse');
const { extractText } = require('docx');
const UserLog = require('../models/UserLog');
const JobDescription = require('../models/JobDescription');
const ResumeAnalysis = require('../models/ResumeAnalysis');
const AICache = require('../models/AICache');
const { runResumeSkillGapPipeline } = require('../services/resumePipelineService');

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

async function extractTextFromDOCX(buffer) {
    try {
        const text = await extractText({ buffer });
        return text;
    } catch (error) {
        throw new Error('ไม่สามารถอ่าน DOCX ได้: ' + error.message);
    }
}

module.exports = {
    estimateTokensFromText,
    estimateCostUSD,
    createAuditLog,
    createStepAuditLogs,
    parseJobIds,
    validateJobIds,
    buildResumeFingerprint,
    resolveValidatedJobIds,
    runAndPersistAnalysis,
    extractTextFromPDF,
    extractTextFromDOCX,
    MIN_RESUME_TEXT_LENGTH,
    MAX_RESUME_TEXT_LENGTH
};
