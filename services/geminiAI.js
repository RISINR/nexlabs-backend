const { GoogleGenerativeAI } = require('@google/generative-ai');

// Initialize Gemini AI
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const model = genAI.getGenerativeModel({ model: modelName });
const AI_TIMEOUT_MS = parseInt(process.env.AI_TIMEOUT_MS || '12000', 10);

function withTimeout(promise, timeoutMs, message) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function extractJsonFromResponse(text) {
  if (!text) {
    return {};
  }

  const candidates = [];

  candidates.push(text);

  const markdownJson = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (markdownJson?.[1]) {
    candidates.push(markdownJson[1]);
  }

  const objectMatch = text.match(/\{[\s\S]*\}/);
  if (objectMatch?.[0]) {
    candidates.push(objectMatch[0]);
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (err) {
      continue;
    }
  }

  return { raw: text };
}

async function runPrompt(prompt, options = {}) {
  const result = await withTimeout(
    model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: options.temperature ?? 0.2,
        topP: 0.9,
        maxOutputTokens: options.maxOutputTokens ?? 420
      }
    }),
    options.timeoutMs || AI_TIMEOUT_MS,
    'AI request timeout'
  );

  const response = await withTimeout(
    result.response,
    options.timeoutMs || AI_TIMEOUT_MS,
    'AI response timeout'
  );

  return response.text();
}

function detectLanguage(text) {
  if (!text || typeof text !== 'string') {
    return 'en';
  }

  const thaiChars = (text.match(/[\u0E00-\u0E7F]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;

  if (thaiChars > latinChars) {
    return 'th';
  }

  return 'en';
}

function cleanText(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s.,()%+\-:/]/g, ' ')
    .trim();
}

async function translateToEnglish(text) {
  try {
    const prompt = `Translate this resume text to English. Keep names, technologies, numbers, and company names unchanged. Return plain text only.\n\n${text}`;
    const translatedText = await runPrompt(prompt, { maxOutputTokens: 650 });
    return translatedText?.trim() || text;
  } catch (error) {
    console.error('Error translating resume:', error);
    return text;
  }
}

async function extractResumeStructure(resumeText) {
  try {
    const prompt = `Extract resume JSON only with keys: skills (string[]), experience (string[]), projects (string[]), education (string[]). Keep each list concise.\n\nResume:\n${resumeText}`;
    const text = await runPrompt(prompt, { maxOutputTokens: 500 });
    const parsed = extractJsonFromResponse(text);

    return {
      skills: Array.isArray(parsed.skills) ? parsed.skills : [],
      experience: Array.isArray(parsed.experience) ? parsed.experience : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      education: Array.isArray(parsed.education) ? parsed.education : []
    };
  } catch (error) {
    console.error('Error extracting resume structure:', error);
    return {
      skills: [],
      experience: [],
      projects: [],
      education: []
    };
  }
}

async function generateGapSummary({ matchedRequired, matchedOptional, missingRequired, missingOptional }) {
  try {
    const prompt = `You are a resume coach. Reply in Thai JSON only with keys: summary, priorities (string[]), nextSteps (string[]). Keep concise and action-focused.\n\nmatched_required=${JSON.stringify(matchedRequired || [])}\nmatched_optional=${JSON.stringify(matchedOptional || [])}\nmissing_required=${JSON.stringify(missingRequired || [])}\nmissing_optional=${JSON.stringify(missingOptional || [])}`;

    const text = await runPrompt(prompt, { maxOutputTokens: 380 });
    const parsed = extractJsonFromResponse(text);

    return {
      summary: parsed.summary || 'ยังไม่สามารถสรุปผลได้อย่างสมบูรณ์',
      priorities: Array.isArray(parsed.priorities) ? parsed.priorities : [],
      nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps : []
    };
  } catch (error) {
    console.error('Error generating gap summary:', error);
    return {
      summary: 'ยังไม่สามารถสรุปผลได้อย่างสมบูรณ์',
      priorities: [],
      nextSteps: []
    };
  }
}

// Resume Analysis
async function analyzeResume(resumeText) {
    try {
        const prompt = `คุณเป็นผู้เชี่ยวชาญด้านการประเมินเรซูเม่ วิเคราะห์เรซูเม่นี้และให้คำแนะนำในการปรับปรุง:

เรซูเม่:
${resumeText}

โปรดให้การวิเคราะห์ในรูปแบบ JSON พร้อมข้อมูล:
{
  "strengths": ["จุดแข็ง 1", "จุดแข็ง 2", ...],
  "weaknesses": ["จุดอ่อน 1", "จุดอ่อน 2", ...],
  "suggestions": ["คำแนะนำ 1", "คำแนะนำ 2", ...],
  "overallScore": 1-10,
  "summary": "สรุปภาพรวม"
}`;

  const text = await runPrompt(prompt);
  const analysisData = extractJsonFromResponse(text);
        
        return analysisData;
    } catch (error) {
        console.error('Error analyzing resume:', error);
        throw new Error('ไม่สามารถวิเคราะห์เรซูเม่ได้');
    }
}

// Generate Resume Suggestions
async function generateResumeSuggestions(jobTitle, experience, skills) {
    try {
        const prompt = `สร้างเรซูเม่ที่ยอดเยี่ยมสำหรับ:
- ตำแหน่ง: ${jobTitle}
- ประสบการณ์: ${experience}
- ทักษะ: ${skills}

โปรดให้ข้อเสนอในรูปแบบ JSON:
{
  "jobTitle": "ชื่อตำแหน่ง",
  "summary": "บรรยายตัวตนสั้นๆ",
  "suggestedSections": {
    "experience": ["งาน 1", "งาน 2"],
    "skills": ["ทักษะ 1", "ทักษะ 2"],
    "achievements": ["ผลสำเร็จ 1", "ผลสำเร็จ 2"]
  },
  "tips": ["เคล็ดลับ 1", "เคล็ดลับ 2"]
}`;

  const text = await runPrompt(prompt);
  const suggestions = extractJsonFromResponse(text);
        
        return suggestions;
    } catch (error) {
        console.error('Error generating suggestions:', error);
        throw new Error('ไม่สามารถสร้างคำแนะนำได้');
    }
}

// Generate Interview Questions
async function generateInterviewQuestions(jobTitle, industry, level) {
    try {
        const prompt = `สร้างคำถามสัมภาษณ์สำหรับตำแหน่ง:
- ตำแหน่ง: ${jobTitle}
- อุตสาหกรรม: ${industry}
- ระดับ: ${level}

โปรดให้คำถามในรูปแบบ JSON:
{
  "technicalQuestions": [
    {
      "question": "คำถาม",
      "difficulty": "easy/medium/hard",
      "expectedPoints": ["จุดสำคัญที่ควรกล่าวถึง"]
    }
  ],
  "behavioralQuestions": [
    {
      "question": "คำถาม",
      "tips": ["เคล็ดลับในการตอบ"]
    }
  ],
  "commonMistakes": ["ความผิดพลาดทั่วไป"]
}`;

  const text = await runPrompt(prompt);
  const questions = extractJsonFromResponse(text);
        
        return questions;
    } catch (error) {
        console.error('Error generating interview questions:', error);
        throw new Error('ไม่สามารถสร้างคำถามสัมภาษณ์ได้');
    }
}

// Rate Interview Answer
async function rateInterviewAnswer(question, answer) {
    try {
        const prompt = `โปรดให้คะแนนการตอบคำถามสัมภาษณ์นี้:

คำถาม: ${question}
คำตอบ: ${answer}

ให้การประเมินในรูปแบบ JSON:
{
  "score": 1-10,
  "strengths": ["จุดแข็ง"],
  "improvements": ["ควรปรับปรุง"],
  "suggestedAnswer": "คำตอบที่ดีขึ้น",
  "feedback": "ข้อเสนอแนะทั่วไป"
}`;

  const text = await runPrompt(prompt);
  const rating = extractJsonFromResponse(text);
        
        return rating;
    } catch (error) {
        console.error('Error rating answer:', error);
        throw new Error('ไม่สามารถให้คะแนนคำตอบได้');
    }
}

module.exports = {
  detectLanguage,
  cleanText,
  translateToEnglish,
  extractResumeStructure,
  generateGapSummary,
    analyzeResume,
    generateResumeSuggestions,
    generateInterviewQuestions,
    rateInterviewAnswer
};
