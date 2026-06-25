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

function extractContactInfo(text) {
  const source = String(text || '');
  const emails = Array.from(new Set((source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((value) => String(value).trim()).filter(Boolean)));
  const phones = Array.from(new Set((source.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || []).map((value) => String(value).trim()).filter(Boolean)));

  return { emails, phones };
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



module.exports = {
  // Low-level helpers (exported for downstream services like interviewAIService)
  runPrompt,
  extractJsonFromResponse,

  // Higher-level helpers
  detectLanguage,
  cleanText,
  translateToEnglish,
  extractContactInfo
};
