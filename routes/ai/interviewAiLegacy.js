const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middleware/auth');
const { aiRateLimiter } = require('../../middleware/rateLimiter');
const { audioUpload } = require('../../middleware/uploadMiddleware');
const { generateInterviewQuestions, rateInterviewAnswer } = require('../../services/interviewAIService');
const { logInterviewActivity } = require('../../utils/interviewRouteHelpers');
const { analyzeAudioAnswer } = require('../../services/interviewAIService');
const { coercePositiveInt } = require('../../utils/coerceNumber');

// 3. สร้างคำถามสัมภาษณ์
router.post('/interview-questions', requireAuth, aiRateLimiter, async (req, res) => {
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
router.post('/rate-interview-answer', requireAuth, aiRateLimiter, async (req, res) => {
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

// 4b. Analyze recorded audio answer (Interview AI MVP, no DB)
//     Frontend uploads a WAV blob; we forward to Gemini inline and return
//     transcript + 4-dimension scoring + STAR-style feedback.
router.post(
    '/analyze-audio',
    requireAuth,
    aiRateLimiter,
    (req, res, next) => {
        audioUpload.single('audio')(req, res, (err) => {
            if (err) return res.status(400).json({ success: false, message: err.message });
            next();
        });
    },
    async (req, res) => {
        const startedAt = Date.now();
        try {
            const { question, jobTitle, durationMs, isStructured, resumeContext, starStrictness, fillerPenaltyMultiplier, pacingMin, pacingMax, language, questionMode, evaluationMode, expectedSignals, strategicQuestionEligible, focusArea, probeCount } = req.body || {};
            const dMs = coercePositiveInt(durationMs);
            const structured = String(isStructured) === 'true' || isStructured === true;
            const resumeText = String(resumeContext || '').slice(0, 3000); // cap context
            const strictness = ['lenient', 'balanced', 'strict'].includes(starStrictness) ? starStrictness : 'balanced';
            const fillerMult = Number(fillerPenaltyMultiplier);
            const pacingMinNum = parseInt(pacingMin, 10) || 110;
            const pacingMaxNum = parseInt(pacingMax, 10) || 160;
            const lang = language === 'en' ? 'en' : 'th';

            if (!req.file) {
                return res.status(400).json({ success: false, message: 'audio file is required' });
            }
            if (!question || !String(question).trim()) {
                return res.status(400).json({ success: false, message: 'question is required' });
            }

            console.log(`[analyze-audio] received ${(req.file.size / 1024).toFixed(1)} KB, mime=${req.file.mimetype}, duration=${dMs}ms, structured=${structured}, resumeContext=${resumeText.length} chars`);

            // Use the same HR-anchored v2 engine as admin auto-answer and the
            // session-based interview API. The previous inline implementation
            // returned legacy score keys (confidence/pacing/relevance), while
            // the React summary expects substance/structure/communication/
            // selfAwareness. That mismatch made successful Gemini calls look
            // like zero-score failures in the UI.
            const analysis = await analyzeAudioAnswer({
                audioBuffer: req.file.buffer,
                mimeType: req.file.mimetype,
                durationMs: dMs,
                question: String(question).trim(),
                jobTitle: String(jobTitle || '').trim(),
                isStructured: structured,
                resumeContext: resumeText,
                language: lang,
                questionMode,
                evaluationMode,
                expectedSignals: Array.isArray(expectedSignals) ? expectedSignals : String(expectedSignals || '').split(',').filter(Boolean),
                strategicQuestionEligible: strategicQuestionEligible === true || String(strategicQuestionEligible) === 'true',
                focusArea,
                probeCount: Number(probeCount) || 0,
            });
            req.file.buffer = null; // free memory ASAP

            const v2Elapsed = Date.now() - startedAt;
            const analysisStatus = analysis.status === 'failed' ? 'failed' : 'scored';
            console.log(`[analyze-audio] v2 done (${v2Elapsed}ms): status=${analysisStatus}, score=${analysis.overallScore}, transcript="${String(analysis.transcript || '').slice(0, 60)}..."`);

            void logInterviewActivity({
                userId: req.userId,
                userEmail: req.userEmail || '',
                userRole: req.userRole || '',
                source: 'analyze-audio',
                clientSessionId: req.body?.clientSessionId,
                jobTitle,
                question,
                isStructured: structured,
                language: lang,
                transcript: analysis.transcript,
                wordCount: analysis.wordCount,
                durationMs: dMs,
                overallScore: analysis.overallScore,
                scores: analysis.scores,
                rubricVersion: analysis.rubricVersion || 'v2',
                feedback: analysis.feedback,
                strengths: analysis.strengths,
                suggestions: analysis.suggestions,
                status: analysisStatus,
                aiLatencyMs: v2Elapsed,
                errorDetail: analysis.errorDetail || '',
                httpUserAgent: req.get('user-agent') || '',
                httpIp: req.ip || '',
            });

            return res.json({
                success: analysisStatus === 'scored',
                message: analysisStatus === 'failed' ? (analysis.errorDetail || analysis.feedback || 'AI scoring failed') : undefined,
                data: analysis,
            });


        } catch (error) {
            console.error('[analyze-audio] FAILED:', error.message);
            // log การ fail ลง DB ด้วย — จะได้ตามดูได้ในหน้า Diagnostics ว่าพังตรงไหน
            void logInterviewActivity({
                userId: req.userId,
                source: 'analyze-audio',
                clientSessionId: req.body?.clientSessionId,
                jobTitle: req.body?.jobTitle || '',
                question: req.body?.question || '',
                status: 'failed',
                aiLatencyMs: Date.now() - startedAt,
                errorDetail: error.message,
                httpUserAgent: req.get('user-agent') || '',
                httpIp: req.ip || '',
            });
            return res.status(500).json({
                success: false,
                message: error.message,
                data: {
                    status: 'failed',
                    transcript: '',
                    wordCount: 0,
                    wpm: 0,
                    fillerWordsCount: 0,
                    overallScore: 0,
                    scores: { confidence: 0, pacing: 0, relevance: 0, professionalAccuracy: 0 },
                    feedback: `AI ขัดข้อง: ${error.message}`,
                    strengths: [],
                    suggestions: ['ลองอัดเสียงใหม่ในที่เงียบ และพูดให้ชัดเจน'],
                    errorDetail: error.message
                }
            });
        }
    }
);

module.exports = router;
