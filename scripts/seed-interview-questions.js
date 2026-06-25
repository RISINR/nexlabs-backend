#!/usr/bin/env node
/**
 * Seed ~30 interview questions into MongoDB (Questions collection).
 * Idempotent: uses sourceTag + text as identity → ไม่ duplicate ถ้ารันซ้ำ
 *
 * Usage:
 *   node scripts/seed-interview-questions.js
 *   node scripts/seed-interview-questions.js --replace   # เคลียร์ของเดิมที่ sourceTag=seed ก่อน
 */

require('dotenv').config();
const mongoose = require('mongoose');
const Question = require('../models/Question');

// ─── Generic structured (10) — เริ่มง่าย → ยาก ─────────────────────────────
const STRUCTURED = [
    {
        text: 'แนะนำตัวสั้น ๆ — ภูมิหลัง การศึกษา และเหตุผลที่สนใจตำแหน่งนี้',
        guidelines: ['ภูมิหลังโดยย่อ', 'การศึกษา/หลักสูตร', 'แรงจูงใจในการสมัคร', 'ทักษะเด่นที่จะนำเสนอ'],
        focusArea: 'intro',
        tier: 'easy'
    },
    {
        text: 'อะไรคือจุดแข็ง 3 ข้อของคุณที่จะช่วยให้ทำงานนี้ได้ดี?',
        guidelines: ['ระบุจุดแข็งให้ชัด', 'ยกตัวอย่างประกอบสั้น ๆ', 'เชื่อมโยงกับตำแหน่งงาน'],
        focusArea: 'intro',
        tier: 'easy'
    },
    {
        text: 'เล่าโปรเจกต์ที่คุณภูมิใจที่สุด — เป้าหมาย ความท้าทาย และผลลัพธ์',
        guidelines: ['สถานการณ์/เป้าหมาย (S+T)', 'บทบาทและสิ่งที่ทำ (A)', 'ผลลัพธ์เชิงตัวเลขถ้าได้ (R)', 'บทเรียนที่ได้'],
        focusArea: 'behavioral',
        tier: 'medium'
    },
    {
        text: 'เล่าครั้งที่คุณทำงานเป็นทีมแล้วเกิดความขัดแย้ง — คุณรับมืออย่างไร',
        guidelines: ['สถานการณ์', 'บทบาทของคุณ', 'วิธีสื่อสาร/แก้ความขัดแย้ง', 'ผลลัพธ์ของทีม'],
        focusArea: 'teamwork',
        tier: 'medium'
    },
    {
        text: 'ครั้งที่คุณรับ feedback เชิงลบ — คุณตอบสนองและปรับตัวอย่างไร',
        guidelines: ['feedback ที่ได้รับ', 'ความรู้สึกตอนนั้น', 'การลงมือเปลี่ยน', 'สิ่งที่เรียนรู้'],
        focusArea: 'communication',
        tier: 'medium'
    },
    {
        text: 'อธิบายวิธีจัดลำดับความสำคัญของงานเมื่อมีหลาย deadline พร้อมกัน',
        guidelines: ['framework ที่ใช้ (เช่น Eisenhower, MoSCoW)', 'การสื่อสารกับ stakeholder', 'ตัวอย่างจริง', 'ผลลัพธ์ที่ได้'],
        focusArea: 'problemSolving',
        tier: 'medium'
    },
    {
        text: 'ครั้งที่คุณทำผิดพลาดร้ายแรงในงาน — คุณจัดการกับมันอย่างไร',
        guidelines: ['สาเหตุของความผิดพลาด', 'การยอมรับและสื่อสาร', 'การแก้ไขทันที', 'การป้องกันในอนาคต'],
        focusArea: 'behavioral',
        tier: 'hard'
    },
    {
        text: 'คุณวางแผนการเรียนรู้ทักษะใหม่ภายใน 2 สัปดาห์อย่างไร',
        guidelines: ['แผน/ตารางเรียนรู้', 'แหล่งข้อมูลที่ใช้', 'วิธีวัดความเข้าใจ', 'ตัวอย่างจริงที่เคยทำ'],
        focusArea: 'problemSolving',
        tier: 'medium'
    },
    {
        text: 'ครั้งที่คุณต้องตัดสินใจภายใต้ข้อมูลไม่ครบ — กระบวนการคิดของคุณเป็นอย่างไร',
        guidelines: ['ข้อจำกัดที่เผชิญ', 'ทางเลือกที่ชั่งน้ำหนัก', 'หลักการตัดสินใจ', 'ผลและบทเรียน'],
        focusArea: 'problemSolving',
        tier: 'hard'
    },
    {
        text: 'คาดหวังอะไรจากตำแหน่งนี้ใน 1 ปีข้างหน้า และคุณจะมีส่วนช่วยทีมอย่างไร',
        guidelines: ['ภาพเป้าหมาย 1 ปี', 'ทักษะที่จะพัฒนา', 'คุณค่าที่ตัวเองจะมอบ', 'การเติบโตร่วมกับทีม'],
        focusArea: 'intro',
        tier: 'medium'
    }
];

// ─── Unstructured per role (5 each) ────────────────────────────────────────

function makeRoleQuestions(role, items) {
    return items.map((it) => ({
        ...it,
        category: 'unstructured',
        jobTitles: [role],
        focusArea: 'technical',
        sourceTag: 'seed'
    }));
}

const FRONTEND = makeRoleQuestions('Frontend Developer', [
    {
        text: 'อธิบายความแตกต่างระหว่าง useMemo และ useCallback ใน React พร้อมยกตัวอย่างเมื่อใดควรใช้',
        guidelines: ['ความหมายของ memoization', 'พฤติกรรมของแต่ละ hook', 'ตัวอย่างที่ใช้จริง', 'ข้อควรระวังเรื่อง over-optimization'],
        tier: 'medium'
    },
    {
        text: 'คุณ optimize performance ของ React app ที่ render ช้าได้อย่างไรบ้าง',
        guidelines: ['ระบุ bottleneck (DevTools)', 'memoization vs code splitting', 'virtualization สำหรับ list ใหญ่', 'ตัวอย่างจริงที่เคยทำ'],
        tier: 'hard'
    },
    {
        text: 'อธิบาย CSS specificity และวิธีดีบักเมื่อ style ไม่ apply ตามที่คาด',
        guidelines: ['คำสั่ง specificity (inline > id > class > element)', 'cascade & inheritance', 'เครื่องมือ DevTools', 'แนวทางป้องกันด้วย CSS-in-JS / utility'],
        tier: 'easy'
    },
    {
        text: 'ออกแบบโครงสร้างไฟล์/folder สำหรับโปรเจกต์ React ขนาดกลางอย่างไร',
        guidelines: ['feature-based vs type-based', 'ที่อยู่ของ shared UI', 'การจัดการ state', 'scalability'],
        tier: 'medium'
    },
    {
        text: 'ความแตกต่างระหว่าง SSR, SSG และ CSR — เลือกใช้เมื่อไร',
        guidelines: ['นิยามของแต่ละแบบ', 'ผลกระทบต่อ SEO/performance', 'use case ที่เหมาะสม', 'tools ที่รองรับ'],
        tier: 'hard'
    }
]);

const BACKEND = makeRoleQuestions('Backend Developer', [
    {
        text: 'อธิบายความแตกต่างระหว่าง REST และ GraphQL พร้อมข้อดี-ข้อเสีย',
        guidelines: ['principle ของแต่ละแบบ', 'over-fetching/under-fetching', 'caching strategy', 'use case จริง'],
        tier: 'medium'
    },
    {
        text: 'คุณออกแบบ database schema สำหรับระบบ order management อย่างไร',
        guidelines: ['entities หลัก (user/order/product)', 'normalization vs denormalization', 'index ที่ควรมี', 'การ scale'],
        tier: 'hard'
    },
    {
        text: 'อธิบายวิธีจัดการ authentication + authorization ใน API ที่คุณเคยทำ',
        guidelines: ['JWT vs session', 'role-based access control', 'การเก็บ secret', 'token refresh'],
        tier: 'medium'
    },
    {
        text: 'API ที่คุณเขียนอยู่ตอบช้า — มีขั้นตอนการ debug อย่างไร',
        guidelines: ['profiling/logging', 'database query optimization', 'caching layer', 'horizontal vs vertical scaling'],
        tier: 'hard'
    },
    {
        text: 'อธิบาย ACID และเมื่อไรควรใช้ transaction',
        guidelines: ['ความหมายแต่ละตัว', 'ตัวอย่างที่ต้องใช้ transaction', 'isolation level', 'trade-off กับ performance'],
        tier: 'medium'
    }
]);

const FULLSTACK = makeRoleQuestions('Full-stack Developer', [
    {
        text: 'อธิบาย flow การ deploy fullstack app จากเครื่อง dev ไป production',
        guidelines: ['CI/CD pipeline', 'environment variables', 'database migration', 'rollback strategy'],
        tier: 'medium'
    },
    {
        text: 'คุณออกแบบ real-time feature (เช่น chat) ทั้ง frontend และ backend อย่างไร',
        guidelines: ['WebSocket vs SSE vs polling', 'connection management', 'message delivery guarantee', 'scaling considerations'],
        tier: 'hard'
    },
    {
        text: 'จัดการ state ระหว่าง client ↔ server (เช่น optimistic update) อย่างไรเมื่อ network ช้า',
        guidelines: ['optimistic UI', 'rollback on failure', 'conflict resolution', 'tools ที่ใช้ (React Query, SWR)'],
        tier: 'hard'
    },
    {
        text: 'ตัดสินใจเลือก stack สำหรับโปรเจกต์ใหม่อย่างไร — ปัจจัยอะไรสำคัญ',
        guidelines: ['team expertise', 'requirement (real-time, SEO, etc.)', 'ecosystem & community', 'long-term maintenance'],
        tier: 'medium'
    },
    {
        text: 'อธิบายแนวคิด "API contract" และวิธีทำให้ frontend-backend ทำงานสอดคล้องกัน',
        guidelines: ['OpenAPI/Swagger', 'type sharing (TypeScript)', 'mock server', 'breaking change management'],
        tier: 'medium'
    }
]);

const PM = makeRoleQuestions('Product Manager', [
    {
        text: 'อธิบายวิธีจัดลำดับความสำคัญของฟีเจอร์เมื่อมี request เยอะกว่ากำลัง dev',
        guidelines: ['framework เช่น RICE/MoSCoW', 'การสื่อสารกับ stakeholder', 'ใช้ data ประกอบการตัดสินใจ', 'ตัวอย่างจริง'],
        tier: 'medium'
    },
    {
        text: 'คุณวัดความสำเร็จของฟีเจอร์ใหม่อย่างไรหลัง launch',
        guidelines: ['North Star metric', 'leading vs lagging indicator', 'A/B test setup', 'การตัดสินใจ kill/iterate'],
        tier: 'medium'
    },
    {
        text: 'ทีม dev บอกว่าฟีเจอร์ที่คุณขอใช้เวลานาน 2 เท่าจาก estimate — คุณรับมืออย่างไร',
        guidelines: ['ฟัง root cause', 'พูดคุย scope/cut features', 'สื่อสารกับ stakeholder', 'บทเรียนสำหรับ planning ครั้งหน้า'],
        tier: 'hard'
    },
    {
        text: 'อธิบายวิธีทำ user research ในเวลาจำกัด (เช่น 1 สัปดาห์)',
        guidelines: ['เลือก research method ที่เหมาะ', 'recruit users อย่างไร', 'analyze findings เร็ว', 'นำไปสู่ decision'],
        tier: 'medium'
    },
    {
        text: 'เคยมีฟีเจอร์ที่คุณ launch แล้วล้มเหลวไหม — เกิดอะไรขึ้นและเรียนรู้อะไร',
        guidelines: ['สถานการณ์', 'metric ที่บอกว่าล้ม', 'การวิเคราะห์เหตุ', 'บทเรียนที่นำไปใช้'],
        tier: 'hard'
    }
]);

// ─── Run ───────────────────────────────────────────────────────────────────

async function main() {
    const replace = process.argv.includes('--replace');

    if (!process.env.MONGO_URI) {
        console.error('❌ MONGO_URI is not set');
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ Connected to MongoDB');

    if (replace) {
        const removed = await Question.deleteMany({ sourceTag: 'seed' });
        console.log(`🗑️ Removed ${removed.deletedCount} existing seed questions`);
    }

    const all = [
        ...STRUCTURED.map((q) => ({
            ...q,
            category: 'structured',
            jobTitles: [],
            sourceTag: 'seed'
        })),
        ...FRONTEND,
        ...BACKEND,
        ...FULLSTACK,
        ...PM
    ];

    let inserted = 0;
    let skipped = 0;

    for (const doc of all) {
        const exists = await Question.findOne({ text: doc.text, sourceTag: 'seed' });
        if (exists) {
            skipped += 1;
            continue;
        }
        await Question.create(doc);
        inserted += 1;
    }

    console.log(`✅ Done. Inserted=${inserted}, skipped=${skipped}, total in pool=${all.length}`);
    await mongoose.disconnect();
}

if (require.main === module) {
    main().catch((err) => {
        console.error('Seed failed:', err);
        process.exit(1);
    });
}

module.exports = { STRUCTURED, FRONTEND, BACKEND, FULLSTACK, PM };
