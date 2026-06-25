/**
 * Prompt Inventory — runtime + diagnostic prompt map.
 * This list exists to expose inline prompt usage in the Whitebox dashboard.
 */

const INLINE_PROMPTS = [
    {
        id: 'interview.analyze-answer',
        status: 'active',
        category: ['interview', 'scoring'],
        description: 'ให้ Gemini วิเคราะห์คำตอบสัมภาษณ์ (audio/text) พร้อม rubric HR, คืนคะแนน + feedback + probe.',
        usage: 'ใช้ใน analyzeAudioAnswer และ analyzeTextAnswer (ระบบสัมภาษณ์หลัก)',
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~352-470 (buildAnswerPrompt)',
        inputs: ['question', 'transcript', 'durationMs', 'jobTitle', 'resumeContext', 'language', 'profile', 'isAudio'],
        output: 'JSON: scores, evidence, feedback, strengths, suggestions, probe',
        preview: 'You are an AI interview coach. Analyse the candidate answer and respond in JSON ONLY...'
    },
    {
        id: 'interview.final-report',
        status: 'active',
        category: ['interview', 'report'],
        description: 'สรุปผลรวมของเซสชันสัมภาษณ์เป็นรายงานสุดท้าย (strengths/weaknesses/plan).',
        usage: 'ใช้ใน generateFinalReport (สรุปรายงานหลังจบ session)',
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~930-1025',
        inputs: ['jobTitle', 'questionsTotal', 'questionsAnswered', 'avgOverall', 'avgCategoryScores', 'transcript'],
        output: 'JSON: strengths, weaknesses, improvementPlan, summary',
        preview: 'You are a senior interview coach. Summarize this interview session in English. Return JSON only.'
    },
    {
        id: 'system.gemini-ping',
        status: 'diagnostic',
        category: ['system', 'health'],
        description: 'ยิง prompt สั้นๆ เพื่อเช็คว่า GEMINI_API_KEY ใช้งานได้.',
        usage: 'ใช้ใน /api/admin/gemini/test (ปุ่ม Test Gemini Key)',
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~1049-1075 (pingGemini)',
        inputs: [],
        output: 'string: pong',
        preview: 'reply with the single word: pong'
    },
    {
        id: 'system.gemini-probe',
        status: 'diagnostic',
        category: ['system', 'health'],
        description: 'ตรวจสุขภาพ Gemini ใน diagnostics โดยขอคำตอบสั้นๆ ภาษาไทย.',
        usage: 'ใช้ใน /api/admin/diagnostics/gemini',
        sourceFile: 'backend/routes/diagnosticsRoute.js',
        sourceLineHint: '~180-210',
        inputs: [],
        output: 'string: OK',
        preview: 'ตอบกลับด้วยคำเดียวว่า "OK"'
    },
    {
        id: 'interview.analyze-audio-legacy',
        status: 'legacy (dead code after v2 return)',
        category: ['interview', 'legacy'],
        description: 'prompt เก่า (confidence/pacing/relevance) อยู่หลัง return ใน analyze-audio.',
        usage: 'โค้ดเก่าใน /api/ai/analyze-audio (ไม่ถูกเรียกแล้ว)',
        sourceFile: 'backend/routes/aiRoutes.js',
        sourceLineHint: '~800-900',
        inputs: ['question', 'resumeContext', 'durationMs', 'strictness'],
        output: 'JSON: confidence/pacing/relevance/professionalAccuracy',
        preview: 'You are an AI interview coach. The candidate\'s answer audio is in English. Reply with JSON only.'
    },

    // ── Resume pipeline (geminiAI.js) ───────────────────────────────────
    {
        id: 'pipeline.translate-resume',
        status: 'active',
        category: ['resume', 'pipeline', 'translation'],
        description: 'แปลเรซูเม่เป็นอังกฤษโดยคงชื่อเทคโนโลยี/ตัวเลข/ชื่อบริษัท.',
        usage: 'ใช้ใน resumePipelineService.translate-if-needed',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~60-90',
        inputs: ['resumeText'],
        output: 'string: translated resume text',
        preview: 'Translate this resume text to English. Keep names, technologies, numbers, and company names unchanged.'
    },
    {
        id: 'pipeline.extract-resume-structure',
        status: 'active',
        category: ['resume', 'pipeline', 'extraction'],
        description: 'สกัดโครงสร้างเรซูเม่ (skills/experience/projects/education) เป็น JSON.',
        usage: 'ใช้ใน resumePipelineService.extract-resume-structure',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~95-120',
        inputs: ['resumeText'],
        output: 'JSON: skills/experience/projects/education',
        preview: 'Extract resume JSON only with keys: skills, experience, projects, education.'
    },
    {
        id: 'pipeline.generate-gap-summary',
        status: 'active',
        category: ['resume', 'pipeline', 'gap-summary'],
        description: 'สรุปช่องว่างทักษะเทียบ JD เป็นภาษาไทย (summary/priorities/nextSteps).',
        usage: 'ใช้ใน resumePipelineService.generateGapSummary',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~125-145',
        inputs: ['matchedRequired', 'matchedOptional', 'missingRequired', 'missingOptional'],
        output: 'JSON: summary, priorities[], nextSteps[]',
        preview: 'You are a resume coach. Reply in Thai JSON only with keys: summary, priorities, nextSteps.'
    },
    {
        id: 'pipeline.analyze-resume',
        status: 'active',
        category: ['resume', 'analysis'],
        description: 'วิเคราะห์เรซูเม่เป็นภาษาไทย (จุดแข็ง/จุดอ่อน/ข้อเสนอแนะ).',
        usage: 'ใช้ใน geminiAI.analyzeResume',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~150-190',
        inputs: ['resumeText'],
        output: 'JSON: strengths, weaknesses, suggestions, overallScore, summary',
        preview: 'คุณเป็นผู้เชี่ยวชาญด้านการประเมินเรซูเม่ วิเคราะห์เรซูเม่นี้และให้คำแนะนำในการปรับปรุง:'
    },
    {
        id: 'pipeline.generate-resume-suggestions',
        status: 'active',
        category: ['resume', 'suggestions'],
        description: 'สร้างแนวทางเรซูเม่และ section แนะนำตามตำแหน่ง/ทักษะ.',
        usage: 'ใช้ใน geminiAI.generateResumeSuggestions',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~190-220',
        inputs: ['jobTitle', 'experience', 'skills'],
        output: 'JSON: jobTitle, summary, suggestedSections, tips',
        preview: 'สร้างเรซูเม่ที่ยอดเยี่ยมสำหรับ:'
    },
    {
        id: 'pipeline.generate-interview-questions',
        status: 'active',
        category: ['interview', 'questions'],
        description: 'สร้างชุดคำถามสัมภาษณ์ตามตำแหน่ง/อุตสาหกรรม/ระดับ.',
        usage: 'ใช้ใน geminiAI.generateInterviewQuestions',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~220-270',
        inputs: ['jobTitle', 'industry', 'level'],
        output: 'JSON: technicalQuestions, behavioralQuestions, commonMistakes',
        preview: 'สร้างคำถามสัมภาษณ์สำหรับตำแหน่ง:'
    },
    {
        id: 'pipeline.rate-interview-answer',
        status: 'active',
        category: ['interview', 'scoring'],
        description: 'ให้คะแนนคำตอบสัมภาษณ์แบบสั้น (1-10) พร้อมข้อเสนอแนะ.',
        usage: 'ใช้ใน geminiAI.rateInterviewAnswer',
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~270-315',
        inputs: ['question', 'answer'],
        output: 'JSON: score, strengths, improvements, suggestedAnswer, feedback',
        preview: 'โปรดให้คะแนนการตอบคำถามสัมภาษณ์นี้:'
    },

    // ── Resume AI (resumeAIService.js) ───────────────────────────────────
    {
        id: 'resume.force-english',
        status: 'active',
        category: ['resume', 'translation'],
        description: 'แปลข้อความที่เป็นไทยให้เป็นอังกฤษแบบมืออาชีพ.',
        usage: 'ใช้ใน forceEnglishOnly (หลายฟังก์ชันของ resume AI)',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~60-90',
        inputs: ['text', 'contextPrompt', 'kind'],
        output: 'string: English text',
        preview: 'Translate the following <kind> into natural professional English only.'
    },
    {
        id: 'resume.normalize-summary-length',
        status: 'active',
        category: ['resume', 'summary'],
        description: 'ปรับความยาว summary ให้อยู่ในช่วง 250–350 ตัวอักษร (ไม่นับเว้นวรรค).',
        usage: 'ใช้ใน normalizeSummaryLength',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~100-150',
        inputs: ['summaryText', 'contextPrompt', 'minChars', 'maxChars'],
        output: 'string: rewritten summary',
        preview: 'Rewrite the following professional summary so its length lands between <min> and <max> non-whitespace characters.'
    },
    {
        id: 'resume.generate-summary',
        status: 'active',
        category: ['resume', 'summary'],
        description: 'สร้าง professional summary ตาม role/skills/education/goal.',
        usage: 'ใช้ใน POST /api/resume-ai/generate-summary',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~150-210',
        inputs: ['role', 'yearsOfExperience', 'skills', 'education', 'goal', 'tone', 'charLimit'],
        output: 'string: summary',
        preview: 'You are a professional resume writer. Generate a compelling professional summary for a <role> professional.'
    },
    {
        id: 'resume.improve-summary',
        status: 'active',
        category: ['resume', 'summary'],
        description: 'ปรับ summary ให้คมชัดและอยู่ในช่วงความยาวที่กำหนด.',
        usage: 'ใช้ใน POST /api/resume-ai/improve-summary',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~210-255',
        inputs: ['existingSummary', 'role', 'skills', 'goal', 'tone', 'charLimit'],
        output: 'string: improved summary',
        preview: 'You are a professional resume writer. Improve this professional summary to be more impactful.'
    },
    {
        id: 'resume.generate-skills-from-experience',
        status: 'active',
        category: ['resume', 'skills'],
        description: 'สกัดทักษะที่เหมาะสมจากประสบการณ์ในเรซูเม่.',
        usage: 'ใช้ใน generateSkillsForExperience',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~255-320',
        inputs: ['experience', 'profession'],
        output: 'JSON: string[] skills',
        preview: 'Based on this professional experience, suggest 5-7 relevant technical and soft skills.'
    },
    {
        id: 'resume.improve-experience-star',
        status: 'active',
        category: ['resume', 'experience', 'STAR'],
        description: 'เขียน STAR ใหม่ต่อประสบการณ์ 1 รายการ ด้วยงบตัวอักษรต่อ field.',
        usage: 'ใช้ใน improveExperienceDescription → runStarPromptOnce',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~395-470',
        inputs: ['situation', 'action', 'result', 'role', 'organization', 'profession', 'tone', 'charTarget', 'attempt'],
        output: 'JSON: { situation, action, result }',
        preview: 'You are a professional resume writer. Improve this experience description using the STAR method.'
    },
    {
        id: 'resume.compress-star-field',
        status: 'active',
        category: ['resume', 'experience', 'compression'],
        description: 'บีบประโยค STAR ให้สั้นลงเมื่อเกินงบตัวอักษร.',
        usage: 'ใช้ใน enforceStarFieldLength',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~540-585',
        inputs: ['text', 'charTarget', 'contextLabel', 'fieldName'],
        output: 'string: shortened sentence',
        preview: 'Rewrite this single resume STAR <field> sentence so it fits within <min>–<max> non-whitespace characters.'
    },
    {
        id: 'resume.suggest-certifications',
        status: 'active',
        category: ['resume', 'certifications'],
        description: 'แนะนำ certification ที่เกี่ยวข้องกับอาชีพ/ทักษะ.',
        usage: 'ใช้ใน suggestCertifications',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~720-770',
        inputs: ['profession', 'skills', 'yearsOfExperience'],
        output: 'JSON: [{ name, issuer }]',
        preview: 'Suggest 5-7 relevant certifications for this professional profile.'
    },
    {
        id: 'resume.suggest-languages',
        status: 'active',
        category: ['resume', 'languages'],
        description: 'แนะนำภาษาเพิ่มเติมที่เหมาะกับอาชีพ/ภูมิภาค.',
        usage: 'ใช้ใน suggestLanguages',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~770-810',
        inputs: ['profession', 'location', 'yearsOfExperience'],
        output: 'JSON: string[] languages',
        preview: 'Suggest relevant languages for this professional profile.'
    },
    {
        id: 'resume.improve-achievement',
        status: 'active',
        category: ['resume', 'awards'],
        description: 'ปรับคำอธิบาย achievement/award ให้ชัดและมีตัวเลข.',
        usage: 'ใช้ใน improveAchievementDescription',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~820-860',
        inputs: ['rawAchievement', 'profession'],
        output: 'string: improved achievement',
        preview: 'You are a professional resume writer. Improve this achievement/award description to be more impactful.'
    },
    {
        id: 'resume.generate-interview-prep',
        status: 'active',
        category: ['interview', 'prep'],
        description: 'สร้างคำถามสัมภาษณ์พร้อมแนวคำตอบจากประสบการณ์ในเรซูเม่.',
        usage: 'ใช้ใน generateInterviewPrep',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~860-940',
        inputs: ['experiences', 'targetRole', 'company', 'questionCount', 'overallSkills'],
        output: 'JSON: question list with guidance',
        preview: 'You are an expert career coach and interview strategist.'
    },
    {
        id: 'resume.rewrite-section',
        status: 'active',
        category: ['resume', 'rewrite'],
        description: 'เขียน section ของเรซูเม่ใหม่ให้ตรง role โดยไม่แต่งเพิ่มข้อเท็จจริง.',
        usage: 'ใช้ใน rewriteResumeSection',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~970-1015',
        inputs: ['sectionType', 'currentContent', 'targetRole', 'missingSkills', 'matchedSkills'],
        output: 'JSON: rewritten, changes[]',
        preview: 'You are an expert resume writer. Rewrite the resume "<sectionType>" section below so it better targets the given role.'
    },
    {
        id: 'resume.validate-star-entry',
        status: 'active',
        category: ['resume', 'validation'],
        description: 'ให้คะแนนคุณภาพ STAR entry (0.0–1.0) + feedback สั้น.',
        usage: 'ใช้ใน validateStarEntry',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~1035-1095',
        inputs: ['situation', 'task', 'action', 'result', 'type'],
        output: 'JSON: starScore, fieldScores, feedback',
        preview: 'You are an expert resume reviewer evaluating how well a work experience entry follows the STAR framework.'
    },
    {
        id: 'resume.validate-summary',
        status: 'active',
        category: ['resume', 'validation'],
        description: 'ประเมินคุณภาพ summary (clarity/relevance/professionalism/impact).',
        usage: 'ใช้ใน validateSummary',
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~1115-1165',
        inputs: ['summary', 'role', 'goal', 'skills'],
        output: 'JSON: qualityScore, dimensionScores, feedback',
        preview: 'You are an expert resume reviewer. Evaluate the following professional summary for a "<role>" role.'
    }
];

function listInlinePrompts() {
    return INLINE_PROMPTS;
}

module.exports = {
    listInlinePrompts,
};
