/**
 * Default starter pool of interview questions — bilingual (Thai + English).
 * Loaded into the InterviewQuestion collection by:
 *   POST /api/ai/admin/questions/seed-defaults
 *
 * Each question has BOTH `text` (Thai) and `textEn` (English) so users can
 * pick either language at Setup. Admins can edit either side independently.
 */

const STRUCTURED_GENERIC = [
    {
        text: 'แนะนำตัวสั้น ๆ — ภูมิหลัง การศึกษา และเหตุผลที่สนใจตำแหน่งนี้',
        textEn: 'Briefly introduce yourself — your background, education, and why you are interested in this role.',
        guidelines: ['ภูมิหลังโดยย่อ', 'การศึกษา/หลักสูตร', 'แรงจูงใจในการสมัคร', 'ทักษะเด่นที่จะนำเสนอ'],
        guidelinesEn: ['Quick background', 'Education / program', 'Motivation to apply', 'Key skills to highlight'],
        focusArea: 'intro', tier: 'easy'
    },
    {
        text: 'อะไรคือจุดแข็ง 3 ข้อของคุณที่จะช่วยให้ทำงานนี้ได้ดี?',
        textEn: 'What are your top 3 strengths that will help you succeed in this role?',
        guidelines: ['ระบุจุดแข็งให้ชัด', 'ยกตัวอย่างประกอบสั้น ๆ', 'เชื่อมโยงกับตำแหน่งงาน'],
        guidelinesEn: ['Name strengths clearly', 'Brief supporting example', 'Tie back to the role'],
        focusArea: 'intro', tier: 'easy'
    },
    {
        text: 'เล่าโปรเจกต์ที่คุณภูมิใจที่สุด — เป้าหมาย ความท้าทาย และผลลัพธ์',
        textEn: 'Tell us about a project you are most proud of — its goal, challenges, and outcome.',
        guidelines: ['สถานการณ์/เป้าหมาย (S+T)', 'บทบาทและสิ่งที่ทำ (A)', 'ผลลัพธ์เชิงตัวเลขถ้าได้ (R)', 'บทเรียนที่ได้'],
        guidelinesEn: ['Situation / goal (S+T)', 'Your role and actions (A)', 'Quantified results (R)', 'Key lesson learned'],
        focusArea: 'behavioral', tier: 'medium'
    },
    {
        text: 'เล่าครั้งที่คุณทำงานเป็นทีมแล้วเกิดความขัดแย้ง — คุณรับมืออย่างไร',
        textEn: 'Describe a time you had a conflict in a team — how did you handle it?',
        guidelines: ['สถานการณ์', 'บทบาทของคุณ', 'วิธีสื่อสาร/แก้ความขัดแย้ง', 'ผลลัพธ์ของทีม'],
        guidelinesEn: ['Situation', 'Your role', 'Communication / resolution approach', 'Team outcome'],
        focusArea: 'teamwork', tier: 'medium'
    },
    {
        text: 'ครั้งที่คุณรับ feedback เชิงลบ — คุณตอบสนองและปรับตัวอย่างไร',
        textEn: 'Tell us about a time you received critical feedback — how did you respond and adapt?',
        guidelines: ['feedback ที่ได้รับ', 'ความรู้สึกตอนนั้น', 'การลงมือเปลี่ยน', 'สิ่งที่เรียนรู้'],
        guidelinesEn: ['What feedback was given', 'Your initial reaction', 'Concrete actions taken', 'What you learned'],
        focusArea: 'communication', tier: 'medium'
    },
    {
        text: 'อธิบายวิธีจัดลำดับความสำคัญของงานเมื่อมีหลาย deadline พร้อมกัน',
        textEn: 'How do you prioritize tasks when juggling multiple deadlines at once?',
        guidelines: ['framework ที่ใช้ (เช่น Eisenhower, MoSCoW)', 'การสื่อสารกับ stakeholder', 'ตัวอย่างจริง', 'ผลลัพธ์ที่ได้'],
        guidelinesEn: ['Framework used (Eisenhower, MoSCoW, etc.)', 'Stakeholder communication', 'Real example', 'Outcome'],
        focusArea: 'problemSolving', tier: 'medium'
    },
    {
        text: 'ครั้งที่คุณทำผิดพลาดร้ายแรงในงาน — คุณจัดการกับมันอย่างไร',
        textEn: 'Describe a serious mistake you made at work — how did you handle it?',
        guidelines: ['สาเหตุของความผิดพลาด', 'การยอมรับและสื่อสาร', 'การแก้ไขทันที', 'การป้องกันในอนาคต'],
        guidelinesEn: ['Root cause', 'Owning and communicating it', 'Immediate fix', 'Prevention going forward'],
        focusArea: 'behavioral', tier: 'hard'
    },
    {
        text: 'คุณวางแผนการเรียนรู้ทักษะใหม่ภายใน 2 สัปดาห์อย่างไร',
        textEn: 'How would you plan to learn a brand-new skill in just 2 weeks?',
        guidelines: ['แผน/ตารางเรียนรู้', 'แหล่งข้อมูลที่ใช้', 'วิธีวัดความเข้าใจ', 'ตัวอย่างจริงที่เคยทำ'],
        guidelinesEn: ['Learning plan / schedule', 'Resources used', 'How you measure mastery', 'A past example'],
        focusArea: 'problemSolving', tier: 'medium'
    },
    {
        text: 'ครั้งที่คุณต้องตัดสินใจภายใต้ข้อมูลไม่ครบ — กระบวนการคิดของคุณเป็นอย่างไร',
        textEn: 'A time you had to decide with incomplete information — walk us through your thinking.',
        guidelines: ['ข้อจำกัดที่เผชิญ', 'ทางเลือกที่ชั่งน้ำหนัก', 'หลักการตัดสินใจ', 'ผลและบทเรียน'],
        guidelinesEn: ['Constraints faced', 'Options considered', 'Decision criteria', 'Outcome and lesson'],
        focusArea: 'problemSolving', tier: 'hard'
    },
    {
        text: 'คาดหวังอะไรจากตำแหน่งนี้ใน 1 ปีข้างหน้า และคุณจะมีส่วนช่วยทีมอย่างไร',
        textEn: 'What do you hope to achieve in this role over the next year, and how will you contribute to the team?',
        guidelines: ['ภาพเป้าหมาย 1 ปี', 'ทักษะที่จะพัฒนา', 'คุณค่าที่ตัวเองจะมอบ', 'การเติบโตร่วมกับทีม'],
        guidelinesEn: ['1-year goal picture', 'Skills to develop', 'Value you bring', 'Growing with the team'],
        focusArea: 'intro', tier: 'medium'
    }
].map((q) => ({ ...q, category: 'structured', jobTitles: [] }));

const FRONTEND = [
    {
        text: 'อธิบายความแตกต่างระหว่าง useMemo และ useCallback ใน React พร้อมยกตัวอย่างเมื่อใดควรใช้',
        textEn: 'Explain the difference between useMemo and useCallback in React, with examples of when to use each.',
        guidelines: ['ความหมายของ memoization', 'พฤติกรรมของแต่ละ hook', 'ตัวอย่างที่ใช้จริง', 'ข้อควรระวังเรื่อง over-optimization'],
        guidelinesEn: ['Definition of memoization', 'Behavior of each hook', 'Real-world example', 'Over-optimization caveats'],
        tier: 'medium'
    },
    {
        text: 'คุณ optimize performance ของ React app ที่ render ช้าได้อย่างไรบ้าง',
        textEn: 'How would you optimize a React app that renders slowly?',
        guidelines: ['ระบุ bottleneck (DevTools)', 'memoization vs code splitting', 'virtualization สำหรับ list ใหญ่', 'ตัวอย่างจริงที่เคยทำ'],
        guidelinesEn: ['Identify bottlenecks via DevTools', 'Memoization vs code splitting', 'Virtualization for large lists', 'Real example'],
        tier: 'hard'
    },
    {
        text: 'อธิบาย CSS specificity และวิธีดีบักเมื่อ style ไม่ apply ตามที่คาด',
        textEn: 'Explain CSS specificity and how you debug when a style does not apply as expected.',
        guidelines: ['คำสั่ง specificity (inline > id > class > element)', 'cascade & inheritance', 'เครื่องมือ DevTools', 'แนวทางป้องกันด้วย CSS-in-JS / utility'],
        guidelinesEn: ['Specificity order (inline > id > class > element)', 'Cascade & inheritance', 'DevTools usage', 'Prevention via CSS-in-JS / utility'],
        tier: 'easy'
    },
    {
        text: 'ออกแบบโครงสร้างไฟล์/folder สำหรับโปรเจกต์ React ขนาดกลางอย่างไร',
        textEn: 'How would you structure files/folders for a medium-sized React project?',
        guidelines: ['feature-based vs type-based', 'ที่อยู่ของ shared UI', 'การจัดการ state', 'scalability'],
        guidelinesEn: ['Feature-based vs type-based', 'Where shared UI lives', 'State management', 'Scalability'],
        tier: 'medium'
    },
    {
        text: 'ความแตกต่างระหว่าง SSR, SSG และ CSR — เลือกใช้เมื่อไร',
        textEn: 'What are the differences between SSR, SSG and CSR — when do you choose each?',
        guidelines: ['นิยามของแต่ละแบบ', 'ผลกระทบต่อ SEO/performance', 'use case ที่เหมาะสม', 'tools ที่รองรับ'],
        guidelinesEn: ['Definitions', 'SEO/performance impact', 'Appropriate use cases', 'Supporting tools'],
        tier: 'hard'
    }
].map((q) => ({ ...q, category: 'unstructured', jobTitles: ['Frontend Developer'], focusArea: 'technical' }));

const BACKEND = [
    {
        text: 'อธิบายความแตกต่างระหว่าง REST และ GraphQL พร้อมข้อดี-ข้อเสีย',
        textEn: 'Explain the differences between REST and GraphQL, including pros and cons.',
        guidelines: ['principle ของแต่ละแบบ', 'over-fetching/under-fetching', 'caching strategy', 'use case จริง'],
        guidelinesEn: ['Principles of each', 'Over/under-fetching', 'Caching strategy', 'Real use cases'],
        tier: 'medium'
    },
    {
        text: 'คุณออกแบบ database schema สำหรับระบบ order management อย่างไร',
        textEn: 'How would you design the database schema for an order management system?',
        guidelines: ['entities หลัก (user/order/product)', 'normalization vs denormalization', 'index ที่ควรมี', 'การ scale'],
        guidelinesEn: ['Core entities (user/order/product)', 'Normalization vs denormalization', 'Indexes needed', 'Scaling'],
        tier: 'hard'
    },
    {
        text: 'อธิบายวิธีจัดการ authentication + authorization ใน API ที่คุณเคยทำ',
        textEn: 'Walk us through authentication + authorization in an API you have built.',
        guidelines: ['JWT vs session', 'role-based access control', 'การเก็บ secret', 'token refresh'],
        guidelinesEn: ['JWT vs session', 'Role-based access control', 'Secret storage', 'Token refresh'],
        tier: 'medium'
    },
    {
        text: 'API ที่คุณเขียนอยู่ตอบช้า — มีขั้นตอนการ debug อย่างไร',
        textEn: 'Your API is responding slowly — what is your debugging process?',
        guidelines: ['profiling/logging', 'database query optimization', 'caching layer', 'horizontal vs vertical scaling'],
        guidelinesEn: ['Profiling / logging', 'Query optimization', 'Caching layer', 'Horizontal vs vertical scaling'],
        tier: 'hard'
    },
    {
        text: 'อธิบาย ACID และเมื่อไรควรใช้ transaction',
        textEn: 'Explain ACID properties and when you should use transactions.',
        guidelines: ['ความหมายแต่ละตัว', 'ตัวอย่างที่ต้องใช้ transaction', 'isolation level', 'trade-off กับ performance'],
        guidelinesEn: ['Each property explained', 'Example needing transactions', 'Isolation levels', 'Performance trade-off'],
        tier: 'medium'
    }
].map((q) => ({ ...q, category: 'unstructured', jobTitles: ['Backend Developer'], focusArea: 'technical' }));

const FULLSTACK = [
    {
        text: 'อธิบาย flow การ deploy fullstack app จากเครื่อง dev ไป production',
        textEn: 'Walk through the deploy flow for a fullstack app from local dev to production.',
        guidelines: ['CI/CD pipeline', 'environment variables', 'database migration', 'rollback strategy'],
        guidelinesEn: ['CI/CD pipeline', 'Environment variables', 'Database migration', 'Rollback strategy'],
        tier: 'medium'
    },
    {
        text: 'คุณออกแบบ real-time feature (เช่น chat) ทั้ง frontend และ backend อย่างไร',
        textEn: 'How would you design a real-time feature (e.g. chat) across frontend and backend?',
        guidelines: ['WebSocket vs SSE vs polling', 'connection management', 'message delivery guarantee', 'scaling considerations'],
        guidelinesEn: ['WebSocket vs SSE vs polling', 'Connection management', 'Message delivery guarantees', 'Scaling considerations'],
        tier: 'hard'
    },
    {
        text: 'จัดการ state ระหว่าง client ↔ server (เช่น optimistic update) อย่างไรเมื่อ network ช้า',
        textEn: 'How do you handle client ↔ server state (e.g. optimistic updates) on slow networks?',
        guidelines: ['optimistic UI', 'rollback on failure', 'conflict resolution', 'tools ที่ใช้ (React Query, SWR)'],
        guidelinesEn: ['Optimistic UI', 'Rollback on failure', 'Conflict resolution', 'Tools used (React Query, SWR)'],
        tier: 'hard'
    },
    {
        text: 'ตัดสินใจเลือก stack สำหรับโปรเจกต์ใหม่อย่างไร — ปัจจัยอะไรสำคัญ',
        textEn: 'How do you pick a tech stack for a new project — what factors matter most?',
        guidelines: ['team expertise', 'requirement (real-time, SEO, etc.)', 'ecosystem & community', 'long-term maintenance'],
        guidelinesEn: ['Team expertise', 'Requirements (real-time, SEO, etc.)', 'Ecosystem & community', 'Long-term maintenance'],
        tier: 'medium'
    },
    {
        text: 'อธิบายแนวคิด "API contract" และวิธีทำให้ frontend-backend ทำงานสอดคล้องกัน',
        textEn: 'Explain the "API contract" concept and how you keep frontend and backend in sync.',
        guidelines: ['OpenAPI/Swagger', 'type sharing (TypeScript)', 'mock server', 'breaking change management'],
        guidelinesEn: ['OpenAPI/Swagger', 'Type sharing (TypeScript)', 'Mock server', 'Managing breaking changes'],
        tier: 'medium'
    }
].map((q) => ({ ...q, category: 'unstructured', jobTitles: ['Full-stack Developer'], focusArea: 'technical' }));

const PM = [
    {
        text: 'อธิบายวิธีจัดลำดับความสำคัญของฟีเจอร์เมื่อมี request เยอะกว่ากำลัง dev',
        textEn: 'How do you prioritize features when requests outpace dev capacity?',
        guidelines: ['framework เช่น RICE/MoSCoW', 'การสื่อสารกับ stakeholder', 'ใช้ data ประกอบการตัดสินใจ', 'ตัวอย่างจริง'],
        guidelinesEn: ['Frameworks like RICE/MoSCoW', 'Stakeholder communication', 'Data-driven decisions', 'Real example'],
        tier: 'medium'
    },
    {
        text: 'คุณวัดความสำเร็จของฟีเจอร์ใหม่อย่างไรหลัง launch',
        textEn: 'How do you measure the success of a new feature after launch?',
        guidelines: ['North Star metric', 'leading vs lagging indicator', 'A/B test setup', 'การตัดสินใจ kill/iterate'],
        guidelinesEn: ['North Star metric', 'Leading vs lagging indicators', 'A/B test setup', 'Kill or iterate decision'],
        tier: 'medium'
    },
    {
        text: 'ทีม dev บอกว่าฟีเจอร์ที่คุณขอใช้เวลานาน 2 เท่าจาก estimate — คุณรับมืออย่างไร',
        textEn: 'The dev team says your feature will take 2× the original estimate — how do you respond?',
        guidelines: ['ฟัง root cause', 'พูดคุย scope/cut features', 'สื่อสารกับ stakeholder', 'บทเรียนสำหรับ planning ครั้งหน้า'],
        guidelinesEn: ['Listen to root cause', 'Discuss scope / cut features', 'Stakeholder communication', 'Lessons for next planning'],
        tier: 'hard'
    },
    {
        text: 'อธิบายวิธีทำ user research ในเวลาจำกัด (เช่น 1 สัปดาห์)',
        textEn: 'How would you do user research with a tight timeline (e.g. 1 week)?',
        guidelines: ['เลือก research method ที่เหมาะ', 'recruit users อย่างไร', 'analyze findings เร็ว', 'นำไปสู่ decision'],
        guidelinesEn: ['Choose appropriate research method', 'Recruit users', 'Analyze findings quickly', 'Drive decision'],
        tier: 'medium'
    },
    {
        text: 'เคยมีฟีเจอร์ที่คุณ launch แล้วล้มเหลวไหม — เกิดอะไรขึ้นและเรียนรู้อะไร',
        textEn: 'Have you ever launched a feature that failed — what happened and what did you learn?',
        guidelines: ['สถานการณ์', 'metric ที่บอกว่าล้ม', 'การวิเคราะห์เหตุ', 'บทเรียนที่นำไปใช้'],
        guidelinesEn: ['Situation', 'Metrics that signaled failure', 'Root cause analysis', 'Lessons applied'],
        tier: 'hard'
    }
].map((q) => ({ ...q, category: 'unstructured', jobTitles: ['Product Manager'], focusArea: 'technical' }));

const UIUX = [
    {
        text: 'อธิบายขั้นตอนการทำ user research ก่อนออกแบบฟีเจอร์ใหม่',
        textEn: 'Walk through your user research process before designing a new feature.',
        guidelines: ['เลือก research method', 'recruit users', 'analyze findings', 'นำไปสู่ decision'],
        guidelinesEn: ['Choose research method', 'Recruit users', 'Analyze findings', 'Drive decision'],
        tier: 'medium'
    },
    {
        text: 'คุณ balance ระหว่างความสวยงามกับ usability อย่างไร',
        textEn: 'How do you balance aesthetics with usability?',
        guidelines: ['Form follows function', 'A/B test', 'design system', 'ตัวอย่างจริง'],
        guidelinesEn: ['Form follows function', 'A/B testing', 'Design system', 'Real example'],
        tier: 'medium'
    }
].map((q) => ({ ...q, category: 'unstructured', jobTitles: ['UI/UX Designer'], focusArea: 'technical' }));

const DATA = [
    {
        text: 'อธิบาย workflow การวิเคราะห์ dataset ใหม่ที่คุณยังไม่เคยเห็น',
        textEn: 'Walk through your workflow for analyzing a new dataset you have never seen.',
        guidelines: ['data exploration', 'cleaning + validation', 'hypothesis + test', 'communicate findings'],
        guidelinesEn: ['Data exploration', 'Cleaning + validation', 'Hypothesis + test', 'Communicate findings'],
        tier: 'medium'
    },
    {
        text: 'อธิบายความแตกต่างระหว่าง correlation กับ causation พร้อมยกตัวอย่าง',
        textEn: 'Explain the difference between correlation and causation with examples.',
        guidelines: ['นิยาม', 'ตัวอย่าง correlation ที่ไม่ใช่ causation', 'controlled experiment', 'A/B test'],
        guidelinesEn: ['Definitions', 'Correlation-not-causation example', 'Controlled experiment', 'A/B testing'],
        tier: 'hard'
    }
].map((q) => ({ ...q, category: 'unstructured', jobTitles: ['Data Analyst'], focusArea: 'technical' }));

// ─── VISION / STRATEGIC questions ──────────────────────────────────────────
// Used as the closing question for the Professional level. These are
// forward-looking — they reveal how the candidate thinks about systems,
// stakeholders, and time horizons rather than just past behaviour.
// HR reference: Korn Ferry "Strategic Mindset" + Lominger #58 "Strategic Agility"
const VISION = [
    {
        text: 'ถ้าคุณได้รับเลือกให้เป็น lead ของทีมนี้ — 90 วันแรกคุณจะ prioritize อะไรและทำไม',
        textEn: 'If you were promoted to lead this team — what would you prioritize in the first 90 days, and why?',
        guidelines: ['ฟังก่อนทำ (week 1-2)', 'quick wins vs. structural change', 'การวัดผล', 'เหตุผลในแต่ละ priority'],
        guidelinesEn: ['Listen first (week 1-2)', 'Quick wins vs. structural changes', 'Success metrics', 'Reasoning behind each priority'],
        focusArea: 'vision', tier: 'hard'
    },
    {
        text: 'industry/สาขางานนี้จะเปลี่ยนยังไงใน 3 ปีข้างหน้า — และคุณเตรียมตัวอย่างไร',
        textEn: 'How do you see this industry / field changing in the next 3 years — and how are you preparing?',
        guidelines: ['สัญญาณ trend ที่เห็น', 'ผลกระทบต่อบทบาทตำแหน่ง', 'ทักษะที่ลงทุนเรียนรู้', 'แหล่งติดตามข้อมูล'],
        guidelinesEn: ['Trends you observe', 'Impact on this role', 'Skills you are investing in', 'How you stay informed'],
        focusArea: 'vision', tier: 'hard'
    },
    {
        text: 'เล่าครั้งที่คุณต้อง challenge ความคิดของหัวหน้า/ทีมและทำให้พวกเขาเปลี่ยนใจ',
        textEn: 'Tell us about a time you had to challenge your manager/team and successfully changed their mind.',
        guidelines: ['สถานการณ์ + stake', 'วิธีนำเสนอข้อโต้แย้ง', 'การใช้ data/example', 'ผลลัพธ์และความสัมพันธ์หลังจากนั้น'],
        guidelinesEn: ['Situation and stake', 'How you framed the disagreement', 'Use of data / examples', 'Outcome and lasting relationship'],
        focusArea: 'vision', tier: 'hard'
    },
    {
        text: 'ถ้ามี trade-off ระหว่าง ship เร็ว vs. quality ของงาน — คุณตัดสินใจยังไง ยกตัวอย่างจริง',
        textEn: 'When you face a trade-off between shipping speed and quality — how do you decide? Share a concrete example.',
        guidelines: ['ปัจจัยที่พิจารณา', 'การ involve stakeholder', 'การตั้งเกณฑ์ "good enough"', 'ผลลัพธ์/บทเรียน'],
        guidelinesEn: ['Decision factors', 'Stakeholder involvement', 'Defining "good enough"', 'Outcome and lessons'],
        focusArea: 'vision', tier: 'hard'
    },
    {
        text: 'นอกจากตัวเงิน อะไรคือสิ่งที่คุณมองหาในงานต่อไป และเหตุผล',
        textEn: 'Beyond compensation, what are you looking for in your next role — and why?',
        guidelines: ['คุณค่าหลัก (growth, impact, ฯลฯ)', 'เหตุผลเฉพาะตัว', 'สิ่งที่อยากเรียนรู้', 'จุดที่จะ contribute'],
        guidelinesEn: ['Core values (growth, impact, etc.)', 'Personal reasons', 'What you want to learn', 'How you will contribute'],
        focusArea: 'vision', tier: 'medium'
    },
    {
        text: 'มองย้อน 3 ปี — สิ่งใดเปลี่ยนความคิดเกี่ยวกับการทำงานของคุณมากที่สุด',
        textEn: 'Looking back 3 years — what has shifted your view of work the most, and why?',
        guidelines: ['เหตุการณ์/บทเรียนสำคัญ', 'มุมมองที่เปลี่ยน', 'พฤติกรรมที่เปลี่ยนตาม', 'การประยุกต์กับงานปัจจุบัน'],
        guidelinesEn: ['Pivotal event / lesson', 'How your view changed', 'Behavior changes', 'How it applies to current work'],
        focusArea: 'vision', tier: 'hard'
    }
].map((q) => ({ ...q, category: 'structured', jobTitles: [] }));

module.exports = {
    DEFAULT_QUESTIONS: [
        ...STRUCTURED_GENERIC,
        ...FRONTEND,
        ...BACKEND,
        ...FULLSTACK,
        ...PM,
        ...UIUX,
        ...DATA,
        ...VISION
    ]
};
