const roleSpecs = [
    {
        role: 'Frontend Developer',
        roleTh: 'Frontend Developer',
        introTh: 'แนะนำตัวสั้น ๆ โดยเชื่อมพื้นหลัง ทักษะ หรือโปรเจกต์ของคุณกับงาน Frontend Developer',
        introEn: 'Briefly introduce yourself and connect your background, skills, or projects to a Frontend Developer role.',
        technicalTh: 'อธิบายว่าคุณจะวิเคราะห์และปรับปรุงหน้า React ที่ render ช้าอย่างไร ระบุ bottleneck ที่เป็นไปได้ trade-off และ metric ที่จะใช้วัดผลหลังแก้',
        technicalEn: 'Explain how you would diagnose and improve a slow React page. Include the likely bottlenecks, trade-offs, and the metric you would watch after the fix.',
        behavioralTh: 'เล่าโปรเจกต์ frontend ที่งานของคุณช่วยให้ประสบการณ์ผู้ใช้หรือผลลัพธ์ของ product ดีขึ้น โดยเล่าบริบท หน้าที่ สิ่งที่ทำ และผลลัพธ์',
        behavioralEn: 'Tell me about a frontend project where your work improved user experience or product results. Cover the context, your responsibility, what you did, and the result.',
        growthTh: 'เล่าบั๊ก frontend หรือความผิดพลาดด้าน UX ที่คุณเคยทำ คุณรับผิดชอบอะไร เรียนรู้อะไร และปรับกระบวนการอย่างไรหลังจากนั้น',
        growthEn: 'Describe a frontend bug or UX mistake you introduced. What did you own, learn, and change in your process afterward?',
        companyTh: 'ทำไมบทบาท Frontend Developer ถึงเหมาะกับเป้าหมายของคุณ และใน 90 วันแรกคุณอยากสร้างคุณค่าอะไรให้ผู้ใช้หรือธุรกิจ',
        companyEn: 'Why does a Frontend Developer role fit your goals, and what user or business value would you try to create in the first 90 days?',
        signals: ['React performance', 'render bottleneck', 'measurement', 'trade-off'],
    },
    {
        role: 'Backend Developer',
        roleTh: 'Backend Developer',
        introTh: 'แนะนำตัวสั้น ๆ โดยเชื่อมพื้นหลัง ทักษะ หรือโปรเจกต์ของคุณกับงาน Backend Developer',
        introEn: 'Briefly introduce yourself and connect your background, skills, or projects to a Backend Developer role.',
        technicalTh: 'อธิบายว่าเมื่อไหร่ควรใช้ database transaction โดยพูดถึง ACID, isolation หรือ consistency trade-off และตัวอย่างที่จำเป็นต้องใช้ transaction',
        technicalEn: 'Explain when you would use database transactions. Include ACID, isolation or consistency trade-offs, and a case where a transaction is necessary.',
        behavioralTh: 'เล่าโปรเจกต์ backend ที่คุณช่วยให้ระบบ reliable, performance ดีขึ้น หรือ maintain ง่ายขึ้น โดยเล่าบริบท หน้าที่ สิ่งที่ทำ และผลลัพธ์',
        behavioralEn: 'Tell me about a backend project where you improved reliability, performance, or maintainability. Cover the context, your responsibility, actions, and result.',
        growthTh: 'เล่า production issue, API bug หรือปัญหาข้อมูลที่คุณเคยทำให้เกิดหรือช่วยแก้ คุณรับผิดชอบอะไร เรียนรู้อะไร และป้องกันอย่างไรหลังจากนั้น',
        growthEn: 'Describe a production issue, API bug, or data problem you caused or helped resolve. What did you own, learn, and prevent afterward?',
        companyTh: 'ทำไมบทบาท Backend Developer ถึงเหมาะกับเป้าหมายของคุณ และใน 90 วันแรกคุณอยากสร้างคุณค่าเรื่อง reliability หรือธุรกิจอย่างไร',
        companyEn: 'Why does a Backend Developer role fit your goals, and what reliability or business value would you try to create in the first 90 days?',
        signals: ['ACID', 'transaction', 'consistency', 'performance trade-off'],
    },
    {
        role: 'Full-stack Developer',
        roleTh: 'Full-stack Developer',
        introTh: 'แนะนำตัวสั้น ๆ โดยเชื่อมพื้นหลัง ทักษะ หรือโปรเจกต์ของคุณกับงาน Full-stack Developer',
        introEn: 'Briefly introduce yourself and connect your background, skills, or projects to a Full-stack Developer role.',
        technicalTh: 'ออกแบบฟีเจอร์ real-time เช่น chat หรือ notification ทั้ง frontend และ backend โดยอธิบาย data flow, scaling trade-off และ failure handling',
        technicalEn: 'Design a real-time feature such as chat or notifications across frontend and backend. Include data flow, scaling trade-offs, and failure handling.',
        behavioralTh: 'เล่าฟีเจอร์ full-stack ที่คุณส่งมอบ end-to-end โดยเล่าบริบท หน้าที่ การตัดสินใจทางเทคนิค และผลลัพธ์ที่วัดได้',
        behavioralEn: 'Tell me about a full-stack feature you shipped end to end. Cover the context, your responsibility, technical decisions, and measurable result.',
        growthTh: 'เล่าครั้งที่สมมติฐานของ frontend และ backend ไม่ตรงกัน คุณรับผิดชอบอะไร เรียนรู้อะไร และปรับวิธีทำงานร่วมกันอย่างไร',
        growthEn: 'Describe a time frontend and backend assumptions did not align. What did you own, learn, and change in the collaboration process?',
        companyTh: 'ทำไมบทบาท Full-stack Developer ถึงเหมาะกับเป้าหมายของคุณ และใน 90 วันแรกคุณอยากสร้างคุณค่าแบบ cross-functional อะไร',
        companyEn: 'Why does a Full-stack Developer role fit your goals, and what cross-functional value would you try to create in the first 90 days?',
        signals: ['API contract', 'frontend-backend integration', 'scaling', 'failure handling'],
    },
    {
        role: 'UI/UX Designer',
        roleTh: 'UI/UX Designer',
        introTh: 'แนะนำตัวสั้น ๆ โดยเชื่อมพื้นหลัง ทักษะ หรือโปรเจกต์ของคุณกับงาน UI/UX Designer',
        introEn: 'Briefly introduce yourself and connect your background, skills, or projects to a UI/UX Designer role.',
        technicalTh: 'อธิบายว่าคุณตรวจสอบได้อย่างไรว่า design แก้ปัญหาผู้ใช้ถูกเรื่อง โดยระบุ research method, design trade-off และ success metrics',
        technicalEn: 'Explain how you validate whether a design solves the right user problem. Include research method, design trade-offs, and success metrics.',
        behavioralTh: 'เล่า design project ที่ decision ของคุณช่วยให้ usability หรือ product outcome ดีขึ้น โดยเล่าบริบท บทบาท สิ่งที่ทำ และผลลัพธ์',
        behavioralEn: 'Tell me about a design project where your decisions improved usability or product outcomes. Cover the context, your role, actions, and result.',
        growthTh: 'เล่าครั้งที่ design direction ของคุณถูก challenge จาก user, data หรือ stakeholder คุณรับผิดชอบอะไร เรียนรู้อะไร และปรับอะไรหลังจากนั้น',
        growthEn: 'Describe a time your design direction was challenged by users, data, or stakeholders. What did you own, learn, and change afterward?',
        companyTh: 'ทำไมบทบาท UI/UX Designer ถึงเหมาะกับเป้าหมายของคุณ และใน 90 วันแรกคุณอยากสร้างคุณค่าอะไรให้ผู้ใช้หรือธุรกิจ',
        companyEn: 'Why does a UI/UX Designer role fit your goals, and what user or business value would you try to create in the first 90 days?',
        signals: ['user research', 'usability metric', 'design trade-off', 'iteration'],
    },
    {
        role: 'Data Analyst',
        roleTh: 'Data Analyst',
        introTh: 'แนะนำตัวสั้น ๆ โดยเชื่อมพื้นหลัง ทักษะ หรือโปรเจกต์ของคุณกับงาน Data Analyst',
        introEn: 'Briefly introduce yourself and connect your background, skills, or projects to a Data Analyst role.',
        technicalTh: 'อธิบายว่าคุณจะวิเคราะห์ conversion หรือ retention ที่ลดลงอย่างไร โดยพูดถึง data checks, segmentation, uncertainty และการสื่อสารผลลัพธ์',
        technicalEn: 'Explain how you would analyze a drop in conversion or retention. Include data checks, segmentation, uncertainty, and how you would communicate findings.',
        behavioralTh: 'เล่างานวิเคราะห์ที่เปลี่ยนการตัดสินใจ โดยเล่าบริบท หน้าที่ สิ่งที่วิเคราะห์ และ impact ที่วัดได้',
        behavioralEn: 'Tell me about an analysis that changed a decision. Cover the context, your responsibility, what you analyzed, and the measurable impact.',
        growthTh: 'เล่าครั้งที่ analysis ของคุณผิด ไม่ครบ หรือถูกเข้าใจผิด คุณรับผิดชอบอะไร เรียนรู้อะไร และปรับ validation process อย่างไร',
        growthEn: 'Describe a time your analysis was wrong, incomplete, or misunderstood. What did you own, learn, and change in your validation process?',
        companyTh: 'ทำไมบทบาท Data Analyst ถึงเหมาะกับเป้าหมายของคุณ และใน 90 วันแรกคุณอยากสร้างคุณค่าอะไรต่อการตัดสินใจของทีม',
        companyEn: 'Why does a Data Analyst role fit your goals, and what decision-making value would you try to create in the first 90 days?',
        signals: ['data quality', 'segmentation', 'hypothesis', 'business metric'],
    },
    {
        role: 'Product Manager',
        roleTh: 'Product Manager',
        introTh: 'แนะนำตัวสั้น ๆ โดยเชื่อมพื้นหลัง ทักษะ หรือโปรเจกต์ของคุณกับงาน Product Manager',
        introEn: 'Briefly introduce yourself and connect your background, skills, or projects to a Product Manager role.',
        technicalTh: 'อธิบายว่าคุณจัดลำดับ roadmap อย่างไรเมื่อ engineering capacity จำกัด โดยระบุ framework, trade-off และวิธีวัดผลหลัง launch',
        technicalEn: 'Explain how you prioritize a roadmap when engineering capacity is limited. Include a framework, trade-offs, and how you measure success after launch.',
        behavioralTh: 'เล่าการตัดสินใจด้าน product ที่คุณมีส่วนผลักดันด้วย evidence จาก user หรือ business โดยเล่าบริบท หน้าที่ สิ่งที่ทำ และผลลัพธ์',
        behavioralEn: 'Tell me about a product decision you influenced with user or business evidence. Cover the context, your responsibility, actions, and result.',
        growthTh: 'เล่า product decision หรือ launch ที่ผลลัพธ์ไม่เป็นไปตามคาด คุณรับผิดชอบอะไร เรียนรู้อะไร และปรับอะไรหลังจากนั้น',
        growthEn: 'Describe a product decision or launch that did not work as expected. What did you own, learn, and change afterward?',
        companyTh: 'ทำไมบทบาท Product Manager ถึงเหมาะกับเป้าหมายของคุณ และใน 90 วันแรกคุณอยากสร้างคุณค่าด้าน product หรือ business อะไร',
        companyEn: 'Why does a Product Manager role fit your goals, and what product or business value would you try to create in the first 90 days?',
        signals: ['prioritization', 'roadmap trade-off', 'success metric', 'stakeholder alignment'],
    },
];

const TH_GUIDES = {
    intro: ['พื้นหลังโดยย่อ', 'ทักษะหรือโปรเจกต์ที่เกี่ยวข้อง', 'เหตุผลที่เหมาะกับบทบาท', 'คุณค่าที่อยากนำเสนอ'],
    technical: ['concept ถูกต้อง', 'keyword เฉพาะสายงาน', 'trade-off', 'metric หรือ failure handling'],
    behavioral: ['ตัวอย่างจริง', 'บริบท', 'หน้าที่และสิ่งที่ทำ', 'ผลลัพธ์ที่วัดได้หรือเห็นชัด'],
    growth: ['ownership', 'บทเรียน', 'การปรับปรุงที่ชัดเจน', 'ไม่โยนความผิด'],
    company: ['แรงจูงใจต่อบทบาท', 'ความเข้าใจงาน', 'คุณค่าต่อธุรกิจหรือผู้ใช้', 'ความคาดหวังที่ชัดเจน'],
    strategic: ['ถามเรื่อง success metrics', 'ถาม priority ของทีมหรือบริษัท', 'เชื่อมกับบทบาท', 'ไม่ถามเฉพาะเงินเดือนหรือสวัสดิการ'],
};

const EN_GUIDES = {
    intro: ['Quick background', 'Relevant skills or projects', 'Why the role fits', 'Value you want to bring'],
    technical: ['Correct core concept', 'Role-specific keywords', 'Trade-offs', 'Metric or failure handling'],
    behavioral: ['Real example', 'Context', 'Responsibility and action', 'Measurable or visible result'],
    growth: ['Ownership', 'Learning', 'Specific improvement', 'No blame shifting'],
    company: ['Role motivation', 'Role understanding', 'Business or user value', 'Clear expectation'],
    strategic: ['Ask about success metrics', 'Ask about team or company priorities', 'Connect the question to the role', 'Avoid asking only about salary or benefits'],
};

const sharedStrategicClosing = {
    category: 'structured',
    text: 'ก่อนจบการสัมภาษณ์ คุณมีคำถามเชิงกลยุทธ์ 1-2 ข้อเกี่ยวกับบทบาทนี้ ทีม หรือเป้าหมายของบริษัทไหม',
    textEn: 'Before we end, what 1-2 strategic questions would you ask about this role, team, or company goals?',
    guidelines: TH_GUIDES.strategic,
    guidelinesEn: EN_GUIDES.strategic,
    jobTitles: [],
    tier: 'medium',
    focusArea: 'vision',
    questionMode: 'company_understanding',
    evaluationMode: 'motivation_fit',
    expectedSignals: ['strategic question', 'role success metric', 'team priority', 'business curiosity'],
    strategicQuestionEligible: true,
    isActive: true,
    sourceTag: 'seed-category-aware',
};

function makeQuestion(spec, kind, overrides) {
    const map = {
        intro: ['introTh', 'introEn', TH_GUIDES.intro, EN_GUIDES.intro],
        technical: ['technicalTh', 'technicalEn', TH_GUIDES.technical, EN_GUIDES.technical],
        behavioral: ['behavioralTh', 'behavioralEn', TH_GUIDES.behavioral, EN_GUIDES.behavioral],
        growth: ['growthTh', 'growthEn', TH_GUIDES.growth, EN_GUIDES.growth],
        company: ['companyTh', 'companyEn', TH_GUIDES.company, EN_GUIDES.company],
    };
    const [thKey, enKey, guidelines, guidelinesEn] = map[kind];
    return {
        text: spec[thKey],
        textEn: spec[enKey],
        guidelines,
        guidelinesEn,
        jobTitles: [spec.role],
        isActive: true,
        strategicQuestionEligible: false,
        sourceTag: 'seed-category-aware',
        ...overrides,
    };
}

function roleQuestions(spec) {
    return [
        makeQuestion(spec, 'intro', {
            category: 'structured',
            tier: 'easy',
            focusArea: 'intro',
            questionMode: 'company_understanding',
            evaluationMode: 'motivation_fit',
            expectedSignals: ['background', 'role fit', 'relevant skill', 'motivation'],
        }),
        makeQuestion(spec, 'technical', {
            category: 'unstructured',
            tier: 'medium',
            focusArea: 'technical',
            questionMode: 'technical',
            evaluationMode: 'keyword_depth',
            expectedSignals: spec.signals,
        }),
        makeQuestion(spec, 'behavioral', {
            category: 'structured',
            tier: 'medium',
            focusArea: 'behavioral',
            questionMode: 'behavioral_experience',
            evaluationMode: 'star_impact',
            expectedSignals: ['real example', 'context', 'action ownership', 'measurable result'],
        }),
        makeQuestion(spec, 'growth', {
            category: 'structured',
            tier: 'medium',
            focusArea: 'problemSolving',
            questionMode: 'growth_mindset',
            evaluationMode: 'mindset_signal',
            expectedSignals: ['ownership', 'learning', 'reflection', 'process improvement'],
        }),
        makeQuestion(spec, 'company', {
            category: 'structured',
            tier: 'easy',
            focusArea: 'vision',
            questionMode: 'company_understanding',
            evaluationMode: 'motivation_fit',
            expectedSignals: ['role motivation', 'role understanding', 'value contribution', 'expectation clarity'],
        }),
    ];
}

const CATEGORY_AWARE_QUESTIONS = [
    ...roleSpecs.flatMap(roleQuestions),
    sharedStrategicClosing,
];

module.exports = { CATEGORY_AWARE_QUESTIONS, roleSpecs };
