/**
 * Refinement Inventory — deterministic + guardrail data processing steps.
 * Use this to show how data is cleaned/normalized before/around AI calls.
 */

const REFINEMENTS = [
    {
        id: 'tfidf.strip-identity',
        label: 'Strip identity tokens',
        category: 'Bias guardrail',
        type: 'deterministic',
        description: 'ลบคำบ่งชี้ตัวตน (เพศ/ศาสนา/ถิ่นกำเนิด) ก่อนคำนวณคะแนนคำศัพท์',
        usage: 'ใช้ใน TF-IDF relevance เพื่อไม่ให้ identity มีผลต่อคะแนน',
        inputs: ['text'],
        outputs: ['strippedText'],
        sourceFile: 'backend/services/tfidf.js',
        sourceLineHint: '~66-108'
    },
    {
        id: 'tfidf.tokenize',
        label: 'Tokenize (Thai + Latin)',
        category: 'Normalization',
        type: 'deterministic',
        description: 'แยก token แบบคงที่ (Latin + Thai n-grams) เพื่อใช้ใน TF-IDF',
        usage: 'ใช้สร้าง vocabulary relevance แบบตรวจสอบได้',
        inputs: ['text'],
        outputs: ['tokens[]'],
        sourceFile: 'backend/services/tfidf.js',
        sourceLineHint: '~26-55'
    },
    {
        id: 'tfidf.build-idf',
        label: 'Build IDF',
        category: 'Scoring (deterministic)',
        type: 'deterministic',
        description: 'สร้าง IDF จาก corpus เพื่อถ่วงน้ำหนักคำที่พบยาก',
        usage: 'ใช้ใน TF-IDF relevance',
        inputs: ['documents[]'],
        outputs: ['idf map', 'corpusSize'],
        sourceFile: 'backend/services/tfidf.js',
        sourceLineHint: '~114-142'
    },
    {
        id: 'tfidf.relevance',
        label: 'TF-IDF relevance',
        category: 'Scoring (deterministic)',
        type: 'deterministic',
        description: 'คำนวณคะแนนความเกี่ยวข้องของคำศัพท์ (0-100) อย่างตรวจสอบได้',
        usage: 'ใช้ใน Extraction Preview และ governance report',
        inputs: ['answerText', 'expectedKeywords[]', 'idf'],
        outputs: ['score', 'matched', 'missing', 'termWeights'],
        sourceFile: 'backend/services/tfidf.js',
        sourceLineHint: '~150-209'
    },
    {
        id: 'tfidf.blend',
        label: 'Blend LLM + TF-IDF',
        category: 'Scoring guardrail',
        type: 'deterministic',
        description: 'ผสมคะแนน LLM กับ TF-IDF ด้วยสัดส่วนคงที่',
        usage: 'ใช้ลดความเป็น black box ในมิติเนื้อหา',
        inputs: ['llmScore', 'tfidfScore', 'alpha'],
        outputs: ['finalScore'],
        sourceFile: 'backend/services/tfidf.js',
        sourceLineHint: '~212-226'
    },
    {
        id: 'resume.clean-text',
        label: 'Clean resume text',
        category: 'Normalization',
        type: 'deterministic',
        description: 'ล้างอักขระพิเศษและ normalize whitespace ก่อน pipeline',
        usage: 'ใช้ใน resumePipelineService',
        inputs: ['text'],
        outputs: ['cleanText'],
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~86-95'
    },
    {
        id: 'resume.detect-language',
        label: 'Detect language',
        category: 'Heuristics',
        type: 'deterministic',
        description: 'เดาภาษา (TH/EN) จากจำนวนอักษร',
        usage: 'ใช้ก่อน translate',
        inputs: ['text'],
        outputs: ['language'],
        sourceFile: 'backend/services/geminiAI.js',
        sourceLineHint: '~60-85'
    },
    {
        id: 'resume.heuristic-structure',
        label: 'Heuristic resume structure',
        category: 'Heuristics',
        type: 'deterministic',
        description: 'สกัด skill/experience/projects/education แบบเร็วโดยไม่ใช้ AI',
        usage: 'fallback เมื่อ heuristic เพียงพอ',
        inputs: ['cleanedResume', 'jobSkills'],
        outputs: ['skills', 'experience', 'projects', 'education'],
        sourceFile: 'backend/services/resumePipelineService.js',
        sourceLineHint: '~55-110'
    },
    {
        id: 'skill.normalize',
        label: 'Normalize skill',
        category: 'Normalization',
        type: 'deterministic',
        description: 'normalize ชื่อทักษะ (lowercase + synonym map)',
        usage: 'ใช้ก่อน dedupe/match',
        inputs: ['skill'],
        outputs: ['normalizedSkill'],
        sourceFile: 'backend/services/skillNormalization.js',
        sourceLineHint: '~7-40'
    },
    {
        id: 'skill.dedupe',
        label: 'Dedupe skills',
        category: 'Normalization',
        type: 'deterministic',
        description: 'ลบซ้ำหลัง normalize เพื่อทำ skill list ให้สะอาด',
        usage: 'ใช้ทั้งฝั่ง JD และ resume',
        inputs: ['skills[]'],
        outputs: ['uniqueSkills[]'],
        sourceFile: 'backend/services/skillNormalization.js',
        sourceLineHint: '~42-64'
    },
    {
        id: 'skill.match',
        label: 'Match skills (JD vs resume)',
        category: 'Scoring (deterministic)',
        type: 'deterministic',
        description: 'เทียบชุดทักษะเพื่อหา matched/missing',
        usage: 'ใช้ใน resume gap analysis',
        inputs: ['jdSkills[]', 'resumeSkills[]'],
        outputs: ['matched[]', 'missing[]'],
        sourceFile: 'backend/services/skillNormalization.js',
        sourceLineHint: '~66-95'
    },
    {
        id: 'interview.extract-json',
        label: 'Extract JSON from LLM',
        category: 'Parsing / repair',
        type: 'deterministic',
        description: 'พยายามดึง JSON ออกจาก response ที่อาจมี noise',
        usage: 'ใช้ใน interviewAIService',
        inputs: ['rawText'],
        outputs: ['parsedObject'],
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~45-70'
    },
    {
        id: 'interview.normalize-score',
        label: 'Normalize rubric score',
        category: 'Scoring guardrail',
        type: 'deterministic',
        description: 'แปลงคะแนน 1–5 → 0–100 และ clamp ค่า',
        usage: 'ใช้หลังรับผลจาก LLM',
        inputs: ['score'],
        outputs: ['normalizedScore'],
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~74-104'
    },
    {
        id: 'interview.edge-case',
        label: 'Edge-case override',
        category: 'Scoring guardrail',
        type: 'deterministic',
        description: 'จับกรณีสั้น/ไม่ชัด แล้วปรับคะแนนแบบ rule-based',
        usage: 'ใช้ก่อนส่งผลลัพธ์กลับผู้ใช้',
        inputs: ['transcript', 'profile'],
        outputs: ['flags', 'adjustedScores'],
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~246-335'
    },
    {
        id: 'interview.diagnostics',
        label: 'Diagnostics (WPM + fillers)',
        category: 'Diagnostics',
        type: 'deterministic',
        description: 'คำนวณ WPM/filler เพื่อเป็นคำแนะนำ (ไม่ใช้ในการให้คะแนน)',
        usage: 'ใช้โชว์ coaching tip',
        inputs: ['transcript', 'durationMs'],
        outputs: ['wpm', 'fillerWordsCount'],
        sourceFile: 'backend/services/interviewAIService.js',
        sourceLineHint: '~410-475'
    },
    {
        id: 'resume.truncate-field',
        label: 'Truncate to char budget',
        category: 'Normalization',
        type: 'deterministic',
        description: 'ตัดข้อความ STAR ให้ไม่เกินงบตัวอักษร',
        usage: 'ใช้หลัง AI rewrite ถ้ายังยาวเกิน',
        inputs: ['text', 'maxChars'],
        outputs: ['trimmedText'],
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~500-560'
    },
    {
        id: 'resume.enforce-star-length',
        label: 'Enforce STAR length',
        category: 'Normalization',
        type: 'ai-assisted',
        description: 'บีบ STAR field ให้สั้นตามงบ (มี fallback แบบ deterministic)',
        usage: 'ใช้ใน improveExperienceDescription',
        inputs: ['text', 'charTarget'],
        outputs: ['shortenedText'],
        sourceFile: 'backend/services/resumeAIService.js',
        sourceLineHint: '~530-610'
    }
];

function listRefinements() {
    return REFINEMENTS;
}

module.exports = {
    listRefinements,
};
