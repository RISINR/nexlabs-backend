const mongoose = require('mongoose');

/**
 * InterviewActivityLog — บันทึกทุกครั้งที่ AI ถูกเรียกระหว่าง interview
 *
 * จุดประสงค์: เก็บ trace ของ AI call แม้ user จะไม่กด "Finish Interview"
 * (ซึ่งเป็นจุดเดียวที่บันทึก InterviewSessionRecord ตอนนี้)
 *
 * ก่อนหน้านี้: ถ้า user เปิดสัมภาษณ์, ตอบ 3 ข้อ, แล้วปิดเบราว์เซอร์ → DB ไม่มี trace อะไรเลย
 * → "เหมือนเป็นมอคอัป" จาก mvp ของ user
 *
 * หลังจากนี้: ทุกครั้งที่ analyze-audio หรือ admin/auto-answer ถูกเรียกสำเร็จ
 * จะมี 1 row โผล่ที่นี่ → admin dashboard เห็นได้ทันทีว่าระบบทำงานจริง
 *
 * SAFE: write แบบ best-effort — ถ้า DB ล่ม endpoint ยังคืน response ตามปกติ
 */

const ScoreBreakdownSchema = new mongoose.Schema({
    substance:     { type: Number, min: 0, max: 100, default: 0 },
    structure:     { type: Number, min: 0, max: 100, default: 0 },
    communication: { type: Number, min: 0, max: 100, default: 0 },
    selfAwareness: { type: Number, min: 0, max: 100, default: 0 }
}, { _id: false });

const InterviewActivityLogSchema = new mongoose.Schema({
    // ── ใครเรียก ─────────────────────────────────────────────────────────
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        // optional — บาง endpoint อาจรันโดยไม่มี auth (เช่น test) ก็บันทึกได้
        default: null,
        index: true
    },
    userEmail: { type: String, default: '' },
    userRole:  { type: String, default: '' },

    // ── เรียก endpoint อะไร ─────────────────────────────────────────────
    source: {
        type: String,
        enum: [
            'analyze-audio',
            'admin-auto-answer',
            'analyze-text',
            'interview-answer',
            'interview-admin-text-answer',
            'interview-probe',
            'interview-session',
            'unknown'
        ],
        required: true,
        index: true
    },
    // session id ฝั่ง client (UUID) — ใช้จัดกลุ่ม log ของ session เดียวกัน
    // ไม่ ref ไป InterviewSession เพราะ frontend ไม่ได้สร้าง session ที่ DB
    clientSessionId: { type: String, default: '', index: true },

    // ── ข้อมูลคำถาม + คำตอบ ───────────────────────────────────────────────
    jobTitle:     { type: String, default: '' },
    question:     { type: String, default: '' },
    isStructured: { type: Boolean, default: true },
    language:     { type: String, default: 'th' },

    transcript:  { type: String, default: '' },
    wordCount:   { type: Number, default: 0 },
    durationMs:  { type: Number, default: 0 },

    // ── ผลคะแนนจาก AI ──────────────────────────────────────────────────
    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    scores:       { type: ScoreBreakdownSchema, default: () => ({}) },
    rubricVersion: { type: String, default: 'v2' },
    feedback:     { type: String, default: '' },
    strengthsCount: { type: Number, default: 0 },
    suggestionsCount: { type: Number, default: 0 },

    // ── สถานะ + timing ─────────────────────────────────────────────────
    status: {
        type: String,
        enum: ['scored', 'failed'],
        default: 'scored',
        index: true
    },
    aiLatencyMs: { type: Number, default: 0 },
    errorDetail: { type: String, default: '' },

    // ── HTTP context — สำหรับ debug ─────────────────────────────────────
    httpUserAgent: { type: String, default: '' },
    httpIp:        { type: String, default: '' },
}, { timestamps: true });

// Index ที่ใช้บ่อย — query "recent activity by user" / "recent failures"
InterviewActivityLogSchema.index({ createdAt: -1 });
InterviewActivityLogSchema.index({ userId: 1, createdAt: -1 });
InterviewActivityLogSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('InterviewActivityLog', InterviewActivityLogSchema);
