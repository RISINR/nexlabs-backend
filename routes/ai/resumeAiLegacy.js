const express = require('express');
const router = express.Router();
const { upload } = require('../../middleware/uploadMiddleware');
const { requireAuth, requireAuthOptional } = require('../../middleware/auth');
const { aiRateLimiter } = require('../../middleware/rateLimiter');
const { computeReadiness } = require('../../services/readinessEngine');
const { analyzeResume, analyzeResumeLocal, generateResumeSuggestions } = require('../../services/resumeAIService');
const { 
    MIN_RESUME_TEXT_LENGTH, 
    MAX_RESUME_TEXT_LENGTH, 
    parseJobIds, 
    validateJobIds, 
    resolveValidatedJobIds, 
    buildResumeFingerprint, 
    runAndPersistAnalysis, 
    extractTextFromPDF, 
    extractTextFromDOCX 
} = require('../../utils/resumeRouteHelpers');
const { createAuditLog } = require('../../utils/resumeRouteHelpers'); // exported from same file
const Resume = require('../../models/Resume');
const ResumeAnalysis = require('../../models/ResumeAnalysis');

// Multer error handling middleware
function handleMulterError(err, req, res, next) {
    const multer = require('multer');
    if (err instanceof multer.MulterError) {
        console.error('❌ Multer error:', err.code, err.message);
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ success: false, message: 'ไฟล์ขนาดใหญ่เกินไป (สูงสุด 5MB)' });
        }
        if (err.code === 'LIMIT_PART_COUNT') {
            return res.status(400).json({ success: false, message: 'จำนวนไฟล์มากเกินไป' });
        }
    } else if (err) {
        console.error('❌ Other error:', err.message);
        return res.status(400).json({ success: false, message: err.message });
    }
    next();
}

// 1. วิเคราะห์เรซูเม่
router.post('/analyze-resume', requireAuth, aiRateLimiter, async (req, res) => {
    try {
        const { resumeText } = req.body;
        
        if (!resumeText) {
            return res.status(400).json({ message: 'กรุณาให้ข้อความเรซูเม่' });
        }

        const ANALYZE_LOCAL_DEFAULT = String(process.env.ANALYZE_RESUME_LOCAL_ONLY || 'false') === 'true';
        const localOnlyFlag = req.body && Object.prototype.hasOwnProperty.call(req.body, 'localOnly') ? Boolean(req.body.localOnly) : undefined;
        const useLocal = typeof localOnlyFlag === 'boolean' ? localOnlyFlag : ANALYZE_LOCAL_DEFAULT;

        const localAnalysis = analyzeResumeLocal(resumeText);
        const aiAnalysis = useLocal ? localAnalysis : await analyzeResume(resumeText);
        const readinessResult = computeReadiness({
            resumeText,
            resumeDetails: localAnalysis.resumeDetails,
            resumeData: localAnalysis.resumeData,
        });

        const strengths = Array.isArray(aiAnalysis.strengths) ? aiAnalysis.strengths : localAnalysis.strengths;
        const weaknesses = Array.isArray(aiAnalysis.weaknesses) ? aiAnalysis.weaknesses : localAnalysis.weaknesses;
        const suggestions = Array.isArray(aiAnalysis.suggestions) ? aiAnalysis.suggestions : localAnalysis.suggestions;
        const summary = String(aiAnalysis.summary || localAnalysis.summary || '').trim();

        const analysis = {
            ...aiAnalysis,
            strengths,
            weaknesses,
            suggestions,
            summary,
            readiness: readinessResult.readiness,
            readinessBreakdown: readinessResult.breakdown,
            overallScore: readinessResult.readiness,
            analysisMode: useLocal ? 'local' : 'gemini+readiness'
        };
        
        res.json({ success: true, data: analysis, message: 'วิเคราะห์เรซูเม่สำเร็จ' });
    } catch (error) {
        console.error('Resume analysis error:', error);
        res.status(500).json({ success: false, message: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์เรซูเม่' });
    }
});

// 2. สร้างคำแนะนำเรซูเม่
router.post('/resume-suggestions', requireAuth, aiRateLimiter, async (req, res) => {
    try {
        const { jobTitle, experience, skills } = req.body;
        
        if (!jobTitle || !experience || !skills) {
            return res.status(400).json({ message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
        }

        const suggestions = await generateResumeSuggestions(jobTitle, experience, skills);
        
        res.json({ success: true, data: suggestions, message: 'สร้างคำแนะนำเรซูเม่สำเร็จ' });
    } catch (error) {
        console.error('Resume suggestions error:', error);
        res.status(500).json({ success: false, message: error.message || 'เกิดข้อผิดพลาดในการสร้างคำแนะนำ' });
    }
});

// 5. อีปโหลดและวิเคราะห์เรซูเม่ไฟล์
router.post('/upload-and-analyze', requireAuthOptional, aiRateLimiter, (req, res, next) => {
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
            metadata: { hasFile: Boolean(req.file), ip: req.ip, userAgent: req.headers['user-agent'] || '' }
        });

        if (!req.file) {
            console.warn('⚠️ No file provided');
            await createAuditLog({ userId: req.userId, action: 'resume_analysis_rejected', metadata: { reason: 'missing_file' } });
            return res.status(400).json({ success: false, message: 'กรุณาเลือกไฟล์เรซูเม่' });
        }

        let resumeText = '';
        const fileType = req.file.mimetype;

        console.log('📄 File type:', fileType);
        console.log('📦 File size:', req.file.size, 'bytes');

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
            return res.status(400).json({ success: false, message: 'ประเภทไฟล์ไม่รองรับ (รองรับเฉพาะ PDF และ DOCX)' });
        }

        if (!resumeText || resumeText.trim().length === 0) {
            console.warn('⚠️ No text extracted from file');
            await createAuditLog({ userId: req.userId, action: 'resume_analysis_rejected', metadata: { reason: 'empty_extracted_text', fileType } });
            return res.status(400).json({ success: false, message: 'ไม่สามารถอ่านข้อความจากไฟล์ (อาจไฟล์เสียหายหรือเป็นรูปภาพ)' });
        }

        console.log('✅ Text extracted, length:', resumeText.length);
        console.log('🤖 Running resume pipeline...');

        const parsedJobIds = parseJobIds(req.body);
        const validatedJobIds = validateJobIds(parsedJobIds);
        if (!validatedJobIds.valid) {
            await createAuditLog({ userId: req.userId, action: 'resume_analysis_rejected', metadata: { reason: 'invalid_job_ids', parsedJobIds } });
            return res.status(400).json({ success: false, message: validatedJobIds.message });
        }

        const textLength = resumeText.trim().length;
        if (textLength < MIN_RESUME_TEXT_LENGTH) {
            await createAuditLog({ userId: req.userId, action: 'resume_analysis_rejected', metadata: { reason: 'text_too_short', textLength, min: MIN_RESUME_TEXT_LENGTH } });
            return res.status(400).json({ success: false, message: `ข้อความเรซูเม่สั้นเกินไป (ขั้นต่ำ ${MIN_RESUME_TEXT_LENGTH} ตัวอักษร)` });
        }
        if (textLength > MAX_RESUME_TEXT_LENGTH) {
            await createAuditLog({ userId: req.userId, action: 'resume_analysis_rejected', metadata: { reason: 'text_too_long', textLength, max: MAX_RESUME_TEXT_LENGTH } });
            return res.status(400).json({ success: false, message: `ข้อความเรซูเม่ยาวเกินกำหนด (สูงสุด ${MAX_RESUME_TEXT_LENGTH} ตัวอักษร)` });
        }

        const jobResolution = await resolveValidatedJobIds(validatedJobIds.value);
        if (!jobResolution.ok) {
            await createAuditLog({ userId: req.userId, action: 'resume_analysis_rejected', metadata: { reason: 'job_not_found', jobIds: validatedJobIds.value } });
            return res.status(400).json({ success: false, message: jobResolution.message });
        }
        const jobIds = jobResolution.jobIds;

        const resumeFingerprint = buildResumeFingerprint({ resumeText, jobIds });

        const { analysisDoc, pipelineResult } = await runAndPersistAnalysis({
            userId: req.userId,
            resumeText,
            jobIds,
            fileMeta: { fileName: req.file.originalname, fileSize: req.file.size, fileType },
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
        await createAuditLog({ userId: req.userId, action: 'resume_analysis_failed', metadata: { reason: error.message || 'unknown_error' } });
        res.status(500).json({ success: false, message: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์เรซูเม่' });
    }
});

router.post('/analyze-resume-context', requireAuthOptional, aiRateLimiter, async (req, res) => {
    try {
        const requestStartedAt = Date.now();
        const parsedJobIds = parseJobIds(req.body);
        const validatedJobIds = validateJobIds(parsedJobIds);
        const fileName = String(req.body.fileName || 'resume-builder').trim() || 'resume-builder';
        const resumeText = String(req.body.resumeText || '');
        const clientResumeFingerprint = String(req.body.resumeFingerprint || '').trim().toLowerCase();
        const requestedResumeId = String(req.body.resumeId || '').trim();
        let resumeId = null;
        if (req.userId && /^[a-f0-9]{24}$/i.test(requestedResumeId)) {
            const ownedResume = await Resume.exists({ _id: requestedResumeId, userId: req.userId });
            resumeId = ownedResume ? requestedResumeId : null;
        }

        await createAuditLog({
            userId: req.userId,
            action: 'resume_context_analysis_requested',
            metadata: { hasResumeText: Boolean(resumeText.trim()), requestedJobIds: parsedJobIds, source: 'resume-builder' }
        });

        if (!resumeText.trim()) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลเรซูเม่ให้ครบก่อนประเมินคะแนน' });
        }

        if (!validatedJobIds.valid) {
            return res.status(400).json({ success: false, message: validatedJobIds.message });
        }

        const textLength = resumeText.trim().length;
        if (textLength < MIN_RESUME_TEXT_LENGTH) {
            return res.status(400).json({ success: false, message: `ข้อความเรซูเม่สั้นเกินไป (ขั้นต่ำ ${MIN_RESUME_TEXT_LENGTH} ตัวอักษร)` });
        }

        if (textLength > MAX_RESUME_TEXT_LENGTH) {
            return res.status(400).json({ success: false, message: `ข้อความเรซูเม่ยาวเกินกำหนด (สูงสุด ${MAX_RESUME_TEXT_LENGTH} ตัวอักษร)` });
        }

        const jobResolution = await resolveValidatedJobIds(validatedJobIds.value);
        if (!jobResolution.ok) {
            return res.status(400).json({ success: false, message: jobResolution.message });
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
                if (resumeId && !existing.resumeId) {
                    await ResumeAnalysis.updateOne({ _id: existing._id }, { $set: { resumeId } });
                }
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
            fileMeta: { fileName, fileSize: textLength, fileType: 'text/resume-builder' },
            source: 'resume-builder',
            resumeFingerprint,
            resumeId,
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
        return res.status(500).json({ success: false, message: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์เรซูเม่' });
    }
});

module.exports = router;
