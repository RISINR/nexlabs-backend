const InterviewActivityLog = require('../models/InterviewActivityLog');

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

module.exports = {
    logInterviewActivity
};
