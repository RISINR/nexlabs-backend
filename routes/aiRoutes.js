const express = require('express');
const router = express.Router();
const multer = require('multer');
const crypto = require('crypto');
const { PDFParse } = require('pdf-parse');
const { extractText } = require('docx');
const {
    analyzeResume,
    generateResumeSuggestions,
    generateInterviewQuestions,
    rateInterviewAnswer
} = require('../services/geminiAI');
const JobDescription = require('../models/JobDescription');
const ResumeAnalysis = require('../models/ResumeAnalysis');
const AICache = require('../models/AICache');
const BiasThreshold = require('../models/BiasThreshold');
const UserLog = require('../models/UserLog');
const User = require('../models/User');
const { runResumeSkillGapPipeline } = require('../services/resumePipelineService');
const { runBiasAudit, getLatestBiasReports, getBiasDailySeries } = require('../services/biasAuditService');

const RATE_LIMIT_WINDOW_MS = parseInt(process.env.AI_RATE_LIMIT_WINDOW_MS || '60000', 10);
const RATE_LIMIT_MAX = parseInt(process.env.AI_RATE_LIMIT_MAX || '20', 10);
const ANALYSIS_TIMEOUT_MS = parseInt(process.env.ANALYSIS_TIMEOUT_MS || '25000', 10);
const MIN_RESUME_TEXT_LENGTH = parseInt(process.env.MIN_RESUME_TEXT_LENGTH || '80', 10);
const MAX_RESUME_TEXT_LENGTH = parseInt(process.env.MAX_RESUME_TEXT_LENGTH || '20000', 10);
const MAX_JOB_IDS = parseInt(process.env.MAX_JOB_IDS || '5', 10);

const requestBuckets = new Map();

function withTimeout(promise, timeoutMs, message) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function aiRateLimit(req, res, next) {
    const identity = req.userId || req.ip || 'anonymous';
    const now = Date.now();

    const existing = requestBuckets.get(identity) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    if (now > existing.resetAt) {
        existing.count = 0;
        existing.resetAt = now + RATE_LIMIT_WINDOW_MS;
    }

    existing.count += 1;
    requestBuckets.set(identity, existing);

    if (existing.count > RATE_LIMIT_MAX) {
        return res.status(429).json({
            success: false,
            message: 'เรียกใช้งาน AI ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่'
        });
    }

    next();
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

async function requireAdmin(req, res, next) {
    try {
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

// Multer Configuration - ใช้ memory storage แทน disk
const storage = multer.memoryStorage();
const fileFilter = (req, file, cb) => {
    const allowedMimes = [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ];
    if (allowedMimes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Only PDF and DOCX files are allowed'));
    }
};
const upload = multer({ 
    storage,
    fileFilter,
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

// Function to extract text from PDF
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

// Middleware to check auth (ใช้ middleware เดียวกับใน index.js)
function requireAuth(req, res, next) {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            console.warn('⚠️ No token provided');
            return res.status(401).json({ message: 'ไม่ได้รับการยืนยัน' });
        }
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id;
        console.log('✅ Auth OK for user:', decoded.id);
        next();
    } catch (err) {
        console.error('❌ Auth error:', err.message);
        return res.status(401).json({ message: 'Invalid token' });
    }
}

// Optional auth for endpoints that should still work for guest users.
// If token is invalid (e.g. old token signed with different secret), continue as guest.
function requireAuthOptional(req, res, next) {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            req.userId = null;
            return next();
        }
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id;
        return next();
    } catch (err) {
        console.info('ℹ️ Optional auth skipped, continue as guest:', err.message);
        req.userId = null;
        return next();
    }
}

// Multer error handling middleware
function handleMulterError(err, req, res, next) {
    if (err instanceof multer.MulterError) {
        console.error('❌ Multer error:', err.code, err.message);
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                success: false,
                message: 'ไฟล์ขนาดใหญ่เกินไป (สูงสุด 5MB)'
            });
        }
        if (err.code === 'LIMIT_PART_COUNT') {
            return res.status(400).json({
                success: false,
                message: 'จำนวนไฟล์มากเกินไป'
            });
        }
    } else if (err) {
        console.error('❌ Other error:', err.message);
        return res.status(400).json({
            success: false,
            message: err.message
        });
    }
    next();
}

// 1. วิเคราะห์เรซูเม่
router.post('/analyze-resume', requireAuth, aiRateLimit, async (req, res) => {
    try {
        const { resumeText } = req.body;
        
        if (!resumeText) {
            return res.status(400).json({ message: 'กรุณาให้ข้อความเรซูเม่' });
        }

        const analysis = await analyzeResume(resumeText);
        
        res.json({
            success: true,
            data: analysis,
            message: 'วิเคราะห์เรซูเม่สำเร็จ'
        });
    } catch (error) {
        console.error('Resume analysis error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์เรซูเม่'
        });
    }
});

// 2. สร้างคำแนะนำเรซูเม่
router.post('/resume-suggestions', requireAuth, aiRateLimit, async (req, res) => {
    try {
        const { jobTitle, experience, skills } = req.body;
        
        if (!jobTitle || !experience || !skills) {
            return res.status(400).json({ message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
        }

        const suggestions = await generateResumeSuggestions(jobTitle, experience, skills);
        
        res.json({
            success: true,
            data: suggestions,
            message: 'สร้างคำแนะนำเรซูเม่สำเร็จ'
        });
    } catch (error) {
        console.error('Resume suggestions error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'เกิดข้อผิดพลาดในการสร้างคำแนะนำ'
        });
    }
});

// 3. สร้างคำถามสัมภาษณ์
router.post('/interview-questions', requireAuth, aiRateLimit, async (req, res) => {
    try {
        const { jobTitle, industry, level } = req.body;
        
        if (!jobTitle || !industry || !level) {
            return res.status(400).json({ message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
        }

        const questions = await generateInterviewQuestions(jobTitle, industry, level);
        
        res.json({
            success: true,
            data: questions,
            message: 'สร้างคำถามสัมภาษณ์สำเร็จ'
        });
    } catch (error) {
        console.error('Interview questions error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'เกิดข้อผิดพลาดในการสร้างคำถามสัมภาษณ์'
        });
    }
});

// 4. ให้คะแนนคำตอบสัมภาษณ์
router.post('/rate-interview-answer', requireAuth, aiRateLimit, async (req, res) => {
    try {
        const { question, answer } = req.body;
        
        if (!question || !answer) {
            return res.status(400).json({ message: 'กรุณาให้คำถามและคำตอบ' });
        }

        const rating = await rateInterviewAnswer(question, answer);
        
        res.json({
            success: true,
            data: rating,
            message: 'ให้คะแนนคำตอบสำเร็จ'
        });
    } catch (error) {
        console.error('Rate answer error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'เกิดข้อผิดพลาดในการให้คะแนน'
        });
    }
});

// 5. อีปโหลดและวิเคราะห์เรซูเม่ไฟล์
router.post('/upload-and-analyze', requireAuthOptional, aiRateLimit, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (err) {
            console.error('Multer error during upload:', err);
            return handleMulterError(err, req, res, next);
        }
        next();
    });
}, async (req, res) => {
    try {
        const requestStartedAt = Date.now();
        console.log('📥 Upload request received from user:', req.userId);
        console.log('📁 File received:', req.file ? req.file.originalname : 'None');

        await createAuditLog({
            userId: req.userId,
            action: 'resume_analysis_requested',
            metadata: {
                hasFile: Boolean(req.file),
                ip: req.ip,
                userAgent: req.headers['user-agent'] || ''
            }
        });

        // ตรวจสอบว่ามีไฟล์
        if (!req.file) {
            console.warn('⚠️ No file provided');
            await createAuditLog({
                userId: req.userId,
                action: 'resume_analysis_rejected',
                metadata: { reason: 'missing_file' }
            });
            return res.status(400).json({ 
                success: false,
                message: 'กรุณาเลือกไฟล์เรซูเม่' 
            });
        }

        let resumeText = '';
        const fileType = req.file.mimetype;

        console.log('📄 File type:', fileType);
        console.log('📦 File size:', req.file.size, 'bytes');

        // Extract text based on file type
        if (fileType === 'application/pdf') {
            console.log('🔍 Extracting text from PDF...');
            resumeText = await extractTextFromPDF(req.file.buffer);
        } else if (
            fileType === 'application/msword' ||
            fileType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ) {
            console.log('🔍 Extracting text from DOCX...');
            resumeText = await extractTextFromDOCX(req.file.buffer);
        } else {
            console.warn('❌ Unsupported file type:', fileType);
            return res.status(400).json({
                success: false,
                message: 'ประเภทไฟล์ไม่รองรับ (รองรับเฉพาะ PDF และ DOCX)'
            });
        }

        // ตรวจสอบว่ามีข้อความ
        if (!resumeText || resumeText.trim().length === 0) {
            console.warn('⚠️ No text extracted from file');
            await createAuditLog({
                userId: req.userId,
                action: 'resume_analysis_rejected',
                metadata: { reason: 'empty_extracted_text', fileType }
            });
            return res.status(400).json({
                success: false,
                message: 'ไม่สามารถอ่านข้อความจากไฟล์ (อาจไฟล์เสียหายหรือเป็นรูปภาพ)'
            });
        }

        console.log('✅ Text extracted, length:', resumeText.length);
        console.log('🤖 Running resume pipeline...');

        const parsedJobIds = parseJobIds(req.body);
        const validatedJobIds = validateJobIds(parsedJobIds);
        if (!validatedJobIds.valid) {
            await createAuditLog({
                userId: req.userId,
                action: 'resume_analysis_rejected',
                metadata: { reason: 'invalid_job_ids', parsedJobIds }
            });
            return res.status(400).json({
                success: false,
                message: validatedJobIds.message
            });
        }

        const textLength = resumeText.trim().length;
        if (textLength < MIN_RESUME_TEXT_LENGTH) {
            await createAuditLog({
                userId: req.userId,
                action: 'resume_analysis_rejected',
                metadata: { reason: 'text_too_short', textLength, min: MIN_RESUME_TEXT_LENGTH }
            });
            return res.status(400).json({
                success: false,
                message: `ข้อความเรซูเม่สั้นเกินไป (ขั้นต่ำ ${MIN_RESUME_TEXT_LENGTH} ตัวอักษร)`
            });
        }
        if (textLength > MAX_RESUME_TEXT_LENGTH) {
            await createAuditLog({
                userId: req.userId,
                action: 'resume_analysis_rejected',
                metadata: { reason: 'text_too_long', textLength, max: MAX_RESUME_TEXT_LENGTH }
            });
            return res.status(400).json({
                success: false,
                message: `ข้อความเรซูเม่ยาวเกินกำหนด (สูงสุด ${MAX_RESUME_TEXT_LENGTH} ตัวอักษร)`
            });
        }

        const jobResolution = await resolveValidatedJobIds(validatedJobIds.value);
        if (!jobResolution.ok) {
            await createAuditLog({
                userId: req.userId,
                action: 'resume_analysis_rejected',
                metadata: { reason: 'job_not_found', jobIds: validatedJobIds.value }
            });
            return res.status(400).json({
                success: false,
                message: jobResolution.message
            });
        }
        const jobIds = jobResolution.jobIds;

        const resumeFingerprint = buildResumeFingerprint({ resumeText, jobIds });

        const { analysisDoc, pipelineResult } = await runAndPersistAnalysis({
            userId: req.userId,
            resumeText,
            jobIds,
            fileMeta: {
                fileName: req.file.originalname,
                fileSize: req.file.size,
                fileType
            },
            source: 'upload',
            resumeFingerprint,
            requestStartedAt
        });

        console.log('✅ Analysis complete with analysisId:', analysisDoc._id.toString());

        res.json({
            success: true,
            data: {
                analysisId: analysisDoc._id,
                fileName: req.file.originalname,
                fileSize: req.file.size,
                selectedJobIds: jobIds,
                analysis: pipelineResult.finalOutput,
                reusedFromCache: false
            },
            message: 'วิเคราะห์เรซูเม่สำเร็จ'
        });
    } catch (error) {
        console.error('🚨 Upload and analyze error:', error);
        await createAuditLog({
            userId: req.userId,
            action: 'resume_analysis_failed',
            metadata: {
                reason: error.message || 'unknown_error'
            }
        });
        res.status(500).json({
            success: false,
            message: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์เรซูเม่'
        });
    }
});

router.post('/analyze-resume-context', requireAuthOptional, aiRateLimit, async (req, res) => {
    try {
        const requestStartedAt = Date.now();
        const parsedJobIds = parseJobIds(req.body);
        const validatedJobIds = validateJobIds(parsedJobIds);
        const fileName = String(req.body.fileName || 'resume-builder').trim() || 'resume-builder';
        const resumeText = String(req.body.resumeText || '');
        const clientResumeFingerprint = String(req.body.resumeFingerprint || '').trim().toLowerCase();

        await createAuditLog({
            userId: req.userId,
            action: 'resume_context_analysis_requested',
            metadata: {
                hasResumeText: Boolean(resumeText.trim()),
                requestedJobIds: parsedJobIds,
                source: 'resume-builder'
            }
        });

        if (!resumeText.trim()) {
            return res.status(400).json({
                success: false,
                message: 'กรุณากรอกข้อมูลเรซูเม่ให้ครบก่อนประเมินคะแนน'
            });
        }

        if (!validatedJobIds.valid) {
            return res.status(400).json({
                success: false,
                message: validatedJobIds.message
            });
        }

        const textLength = resumeText.trim().length;
        if (textLength < MIN_RESUME_TEXT_LENGTH) {
            return res.status(400).json({
                success: false,
                message: `ข้อความเรซูเม่สั้นเกินไป (ขั้นต่ำ ${MIN_RESUME_TEXT_LENGTH} ตัวอักษร)`
            });
        }

        if (textLength > MAX_RESUME_TEXT_LENGTH) {
            return res.status(400).json({
                success: false,
                message: `ข้อความเรซูเม่ยาวเกินกำหนด (สูงสุด ${MAX_RESUME_TEXT_LENGTH} ตัวอักษร)`
            });
        }

        const jobResolution = await resolveValidatedJobIds(validatedJobIds.value);
        if (!jobResolution.ok) {
            return res.status(400).json({
                success: false,
                message: jobResolution.message
            });
        }
        const jobIds = jobResolution.jobIds;

        const resumeFingerprint = /^[a-f0-9]{64}$/.test(clientResumeFingerprint)
            ? clientResumeFingerprint
            : buildResumeFingerprint({ resumeText, jobIds });
        if (req.userId) {
            const existing = await ResumeAnalysis.findOne({
                userId: req.userId,
                resumeFingerprint,
                status: 'completed'
            }).sort({ createdAt: -1 }).lean();

            if (existing) {
                return res.json({
                    success: true,
                    data: {
                        analysisId: existing._id,
                        fileName: existing.fileName || fileName,
                        fileSize: existing.fileSize || 0,
                        selectedJobIds: existing.jobIds || jobIds,
                        analysis: existing.finalOutput,
                        reusedFromCache: true
                    },
                    message: 'ใช้ผลวิเคราะห์เดิมจากข้อมูลที่ไม่เปลี่ยนแปลง'
                });
            }
        }

        const { analysisDoc, pipelineResult } = await runAndPersistAnalysis({
            userId: req.userId,
            resumeText,
            jobIds,
            fileMeta: {
                fileName,
                fileSize: textLength,
                fileType: 'text/resume-builder'
            },
            source: 'resume-builder',
            resumeFingerprint,
            requestStartedAt
        });

        return res.json({
            success: true,
            data: {
                analysisId: analysisDoc._id,
                fileName,
                fileSize: textLength,
                selectedJobIds: jobIds,
                analysis: pipelineResult.finalOutput,
                reusedFromCache: false
            },
            message: 'วิเคราะห์เรซูเม่สำเร็จ'
        });
    } catch (error) {
        console.error('Resume context analysis error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์เรซูเม่'
        });
    }
});

router.get('/admin/audit-dashboard', requireAuth, requireAdmin, async (req, res) => {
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

router.post('/admin/bias-audit/run', requireAuth, requireAdmin, async (req, res) => {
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

router.get('/admin/bias-audit/latest', requireAuth, requireAdmin, async (req, res) => {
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

router.get('/admin/bias-audit/daily-series', requireAuth, requireAdmin, async (req, res) => {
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

router.get('/admin/bias-thresholds', requireAuth, requireAdmin, async (req, res) => {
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

router.put('/admin/bias-thresholds/:jobId', requireAuth, requireAdmin, async (req, res) => {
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

router.get('/admin/audit-daily-metrics', requireAuth, requireAdmin, async (req, res) => {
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
            .select('_id fileName fileType createdAt finalOutput.overallScore jobIds')
            .sort({ createdAt: -1 })
            .limit(limit)
            .skip(skip)
            .lean();

        const total = await ResumeAnalysis.countDocuments(query);

        const formatted = analyses.map(doc => ({
            analysisId: doc._id,
            fileName: doc.fileName,
            fileType: doc.fileType,
            analyzedAt: doc.createdAt,
            overallScore: doc.finalOutput?.overallScore || 0,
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
