const { GoogleGenerativeAI } = require('@google/generative-ai');
const { formatToneInstruction } = require('./toneProfiles');
const { renderPrompt } = require('./promptRegistry');
const aiCacheService = require('./aiCacheService');
const { extractJsonFromResponse } = require('./geminiAI');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const model = genAI.getGenerativeModel({ model: modelName });
const AI_TIMEOUT_MS = parseInt(process.env.AI_TIMEOUT_MS || '30000', 10);

function withTimeout(promise, timeoutMs, message) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function runPrompt(prompt, options = {}) {
  const cacheKey = aiCacheService.generateCacheKey({ step: 'resumeAIService.runPrompt', prompt, options });
  if (!options.skipCache) {
    const cached = await aiCacheService.getCachedResult(cacheKey);
    if (cached) return cached;
  }

  const generationConfig = {
    temperature: options.temperature ?? 0.7,
    topP: 0.9,
    maxOutputTokens: options.maxOutputTokens ?? 1000,
  };

  // Disable thinking for gemini-2.5-x models to reduce latency and improve JSON reliability.
  // thinkingBudget: 0 disables the reasoning step — fine for structured-output tasks.
  // Older models ignore this field gracefully.
  if (String(modelName).includes('2.5')) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const result = await withTimeout(
    model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig,
    }),
    options.timeoutMs || AI_TIMEOUT_MS,
    'AI request timeout'
  );

  // result.response is a GenerateContentResponse object (not a Promise) in the older SDK,
  // but Promise.race handles non-Promises correctly via implicit resolve.
  const response = await withTimeout(
    result.response,
    options.timeoutMs || AI_TIMEOUT_MS,
    'AI response timeout'
  );

  const text = response.text();
  if (!options.skipCache) {
    await aiCacheService.setCachedResult(cacheKey, text, { stepName: 'resumeAIService.runPrompt' }).catch(err => {
        console.error('Failed to set AI cache:', err);
    });
  }
  return text;
}

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .length;
}

function containsThai(text) {
  return /[\u0E00-\u0E7F]/.test(String(text || ''));
}

function hasQuantifiedEvidence(text) {
  const value = String(text || '');
  return /(?:\b\d[\d,.]*(?:\s*%|\b)|\b(?:kpi|roi|revenue|cost|time saved|hours? saved|users?|students?|records?|teams?|projects?|sales|conversion|latency|throughput|rank|top\s+\d+|award|award-winning)\b)/i.test(value);
}

function extractQuantifiedEntities(text) {
  const input = String(text || '');
  if (!input) return [];

  const out = [];
  const patterns = [
    /\d{1,3}(?:[.,]\d+)?\s*(?:%|percent|percentage)/giu,
    /\bfrom\s+\d{1,3}(?:[.,]\d+)?\s+to\s+\d{1,3}(?:[.,]\d+)?\b|\b\d{1,3}(?:[.,]\d+)?\s*(?:to|-)\s*\d{1,3}(?:[.,]\d+)?\b/giu,
    /\b\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?\s*(?:k|K|m|M|bn|thousand|million)?\+?\s*(?:users|people|projects|customers|clients|employees|years|yrs|months|mo|nps|rating|students|teams|members|participants|judges|competitors|applicants|records|resumes|tickets|reports|transactions|requests)\b/giu,
    /\b\d+(?:[.,]\d+)?\s*[kKmM]\+?\b/giu,
    /\d+(?:[.,]\d+)?\s*\/\s*\d+|\d+(?:[.,]\d+)?\s*%\s*(?:coverage|performance|satisfaction|accuracy|efficiency|success rate|completion rate)|\b(?:rating|score|performance|feedback)\s+(?:of\s+)?\d+(?:[.,]\d+)?(?:%|\/\d+)?\b/giu,
    /\b(?:top\s*\d+)(?:\s+(?:from|of)\s+\d+\s+(?:teams|participants|competitors|applicants))?\b|\b(?:1st|2nd|3rd|first|second|third)\s+(?:place|position|rank|ranking)\b|\b(?:finalist|winner|runner-up|semifinalist|quarterfinalist)\b|\b(?:ranked|placed)\s*(?:#\s*)?\d+(?:st|nd|rd|th)?\b/giu,
    /\b(kpi|kpis|metric|metrics|nps|okr|okrs|conversion rate|retention rate|churn|bug|bug report|success rate|completion rate|satisfaction score|feedback score|business metric|performance metric)\b/giu,
  ];

  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(input))) {
      const raw = String(match[0] || '').trim();
      if (raw) out.push(raw);
    }
  }

  return Array.from(new Set(out)).map((raw) => {
    const lower = raw.toLowerCase();
    if (/%|percent|percentage/.test(lower)) return { raw, type: 'percentage' };
    if (/to|-/.test(raw) && /\d/.test(raw)) return { raw, type: 'range' };
    if (/\/\d+|coverage|performance|satisfaction|rating|score|feedback/.test(lower)) return { raw, type: 'rating' };
    if (/top\s*\d+|first|second|third|1st|2nd|3rd|finalist|winner|runner-up|semifinalist|quarterfinalist|place|position|ranking|ranked|placed/.test(lower)) return { raw, type: 'rank' };
    if (/kpi|metric|nps|okr|conversion|retention|churn|bug|success rate|completion rate|satisfaction score|feedback score/.test(lower)) return { raw, type: 'kpi' };
    if (/\d+(?:[.,]\d+)?\s*[km]\+?\b/.test(lower) || /thousand|million/.test(lower) || /users|people|projects|customers|clients|employees|students|teams|members|participants|judges|competitors|applicants|records|resumes|tickets|reports|transactions|requests/.test(lower)) return { raw, type: 'count' };
    return { raw, type: 'other' };
  });
}

function calculateQuantifiedEvidenceScore(text, experienceType) {
  const entities = extractQuantifiedEntities(text);
  const counts = {
    pct: entities.filter((entity) => entity.type === 'percentage').length,
    range: entities.filter((entity) => entity.type === 'range').length,
    scale: entities.filter((entity) => entity.type === 'count' || entity.type === 'range').length,
    rating: entities.filter((entity) => entity.type === 'rating').length,
    rank: entities.filter((entity) => entity.type === 'rank').length,
    kpi: entities.filter((entity) => entity.type === 'kpi').length,
  };

  const hasMeasuredResult = counts.pct > 0 || counts.range > 0;
  const hasScale = counts.scale > 0;
  const hasImprovement = counts.pct > 0 || counts.range > 0;
  const hasCredibility =
    experienceType === 'competition' ? counts.rank > 0 || counts.rating > 0 :
    experienceType === 'work' ? counts.kpi > 0 || counts.rating > 0 :
    experienceType === 'camp' ? counts.rating > 0 || counts.scale >= 2 :
    counts.rating > 0 || counts.scale >= 2;

  const score = Math.min(
    20,
    (hasMeasuredResult ? 6 : 0) +
    (hasScale ? 5 : 0) +
    (hasImprovement ? 5 : 0) +
    (hasCredibility ? 4 : 0)
  );

  return { score, maxScore: 20, entities, counts, hasMeasuredResult, hasScale, hasImprovement, hasCredibility };
}

const ADDITIONAL_INFO_SECTION_LABELS = {
  certifications: 'Certifications / Courses',
  languages: 'Languages',
  awards: 'Awards / Achievements',
  interests: 'Interests / Hobbies',
};

const ADDITIONAL_INFO_KEYWORDS = {
  certifications: [/certif/i, /certificate/i, /certified/i, /course/i, /workshop/i, /bootcamp/i, /training/i, /academy/i, /credential/i, /license/i, /specialization/i],
  languages: [/\b(english|thai|mandarin|chinese|japanese|korean|vietnamese|spanish|french|german|portuguese|russian|arabic|hindi|indonesian|malay|burmese|lao|khmer|cantonese)\b/i, /native/i, /fluent/i, /professional/i, /intermediate/i, /basic/i],
  awards: [/\baward\b/i, /winner/i, /runner[- ]up/i, /finalist/i, /scholarship/i, /honou?r/i, /medal/i, /recognition/i, /achievement/i, /prize/i],
  interests: [/open source/i, /hackathon/i, /volunteer/i, /mentoring/i, /reading/i, /photograph/i, /music/i, /travel/i, /gaming/i, /fitness/i, /sports/i, /design/i, /\bai\b/i, /community/i],
};

function normalizeAdditionalInfoSection(section) {
  const value = String(section || '').trim().toLowerCase();
  return ['certifications', 'languages', 'awards', 'interests'].includes(value) ? value : '';
}

function isLikelyLanguageCandidate(raw) {
  if (!raw) return false;
  const s = String(raw).trim();
  if (!s) return false;
  // Reject long descriptive sentences
  if (s.split(/\s+/).length > 6 && s.length > 60) return false;
  // Common language names and qualifiers
  const langPattern = /\b(english|thai|mandarin|chinese|japanese|korean|vietnamese|spanish|french|german|portuguese|russian|arabic|hindi|indonesian|malay|burmese|lao|khmer|cantonese)\b/i;
  const qualifierPattern = /\b(native|fluent|professional|intermediate|basic|conversational)\b/i;
  if (langPattern.test(s)) return true;
  if (qualifierPattern.test(s) && s.length < 40) return true;
  // Allow short entries like "Thai (Native)" or "English - Fluent"
  if (/^[A-Za-z\s+-]{2,40}$/.test(s) && /[A-Za-z]/.test(s)) return true;
  return false;
}

function serializeResumeSnapshot(snapshot = {}) {
  const lines = [];
  const push = (label, value) => {
    const text = String(value || '').trim();
    if (text) lines.push(`${label}: ${text}`);
  };

  if (snapshot.basicInfo) {
    const basic = snapshot.basicInfo;
    lines.push('Basic Info:');
    push('Full Name', basic.fullName);
    push('Professional Title', basic.professionalTitle);
    push('Future Goal', basic.futureGoal);
    push('Location', basic.location);
    if (Array.isArray(basic.socialProfiles) && basic.socialProfiles.length) {
      lines.push(`Social Profiles: ${basic.socialProfiles.map((p) => `${p.platform}:${p.username}`).filter(Boolean).join(', ')}`);
    }
  }

  if (snapshot.education) {
    const education = snapshot.education;
    lines.push('Education:');
    push('University', education.university);
    push('Degree', education.degree);
    push('Major', education.major);
    push('Graduation Year', education.graduationYear);
    push('GPAX', education.gpax);
    if (Array.isArray(education.coursework) && education.coursework.length) {
      lines.push(`Coursework: ${education.coursework.filter(Boolean).join(', ')}`);
    }
  }

  if (Array.isArray(snapshot.experiences) && snapshot.experiences.length) {
    lines.push('Experiences:');
    snapshot.experiences.forEach((experience, index) => {
      if (!experience) return;
      lines.push(`[Experience ${index + 1}]`);
      push('Type', experience.type);
      push('Title', experience.title);
      push('Organization', experience.organization);
      push('Role', experience.role);
      push('Situation', experience.situation);
      push('Task', experience.task);
      push('Action', experience.action);
      push('Result', experience.result);
      if (Array.isArray(experience.skills) && experience.skills.length) {
        lines.push(`Skills: ${experience.skills.filter(Boolean).join(', ')}`);
      }
      push('Award', experience.award);
      push('Activity Type', experience.activityType);
      push('Project URL', experience.projectUrl);
    });
  }

  if (Array.isArray(snapshot.certifications) && snapshot.certifications.length) {
    lines.push('Certifications:');
    snapshot.certifications.forEach((item) => {
      if (!item) return;
      const parts = [item.name, item.issuer, item.year].filter(Boolean).join(' | ');
      if (parts) lines.push(`- ${parts}`);
    });
  }

  if (Array.isArray(snapshot.languages) && snapshot.languages.length) {
    lines.push('Languages:');
    snapshot.languages.forEach((item) => {
      if (!item) return;
      const parts = [item.name, item.level].filter(Boolean).join(' | ');
      if (parts) lines.push(`- ${parts}`);
    });
  }

  if (Array.isArray(snapshot.awards) && snapshot.awards.length) {
    lines.push('Awards:');
    snapshot.awards.forEach((item) => {
      if (!item) return;
      const parts = [item.title, item.issuer, item.year].filter(Boolean).join(' | ');
      if (parts) lines.push(`- ${parts}`);
    });
  }

  if (Array.isArray(snapshot.interests) && snapshot.interests.length) {
    lines.push(`Interests: ${snapshot.interests.filter(Boolean).join(', ')}`);
  }

  if (snapshot.professionalSummary) {
    const summary = snapshot.professionalSummary;
    lines.push('Professional Summary:');
    push('Role', summary.role);
    push('Experience', summary.experience);
    push('Goal', summary.goal);
    push('Description', summary.description);
    if (Array.isArray(summary.skills) && summary.skills.length) {
      lines.push(`Summary Skills: ${summary.skills.filter(Boolean).join(', ')}`);
    }
  }

  return lines.join('\n');
}

function collectAdditionalInfoEvidence(snapshot, section) {
  const serialized = serializeResumeSnapshot(snapshot);
  if (!serialized) return [];

  const keywordPatterns = ADDITIONAL_INFO_KEYWORDS[section] || [];
  const hits = serialized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => keywordPatterns.some((pattern) => pattern.test(line)));

  const quantified = extractQuantifiedEntities(serialized).map((entry) => entry.raw).filter(Boolean);
  return Array.from(new Set([...hits, ...quantified])).slice(0, 12);
}

function sanitizeAdditionalInfoItems(section, items) {
  const normalizedSection = normalizeAdditionalInfoSection(section);
  const rawItems = Array.isArray(items) ? items : [];

  if (normalizedSection === 'certifications') {
    const seen = new Set();
    return rawItems.map((item) => ({
      name: String(item?.name || item?.title || item || '').trim(),
      issuer: String(item?.issuer || '').trim(),
      year: String(item?.year || '').trim(),
    })).filter((item) => {
      if (!item.name) return false;
      const key = `${item.name.toLowerCase()}|${item.issuer.toLowerCase()}|${item.year}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 7);
  }

  if (normalizedSection === 'languages') {
    const seen = new Set();
    const allowedLevels = new Set(['Native', 'Fluent', 'Professional', 'Intermediate', 'Basic']);
    return rawItems.map((item) => ({
      name: String(item?.name || item || '').trim(),
      level: String(item?.level || 'Professional').trim(),
    })).map((item) => ({
      name: item.name,
      level: allowedLevels.has(item.level) ? item.level : 'Professional',
    })).filter((item) => {
      if (!item.name) return false;
      const key = item.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 7);
  }

  if (normalizedSection === 'awards') {
    const seen = new Set();
    return rawItems.map((item) => ({
      title: String(item?.title || item?.name || item || '').trim(),
      issuer: String(item?.issuer || '').trim(),
      year: String(item?.year || '').trim(),
    })).filter((item) => {
      if (!item.title) return false;
      const key = `${item.title.toLowerCase()}|${item.issuer.toLowerCase()}|${item.year}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 7);
  }

  if (normalizedSection === 'interests') {
    const seen = new Set();
    return rawItems.map((item) => String(item?.name || item?.title || item || '').trim()).filter((item) => {
      if (!item) return false;
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 10);
  }

  return [];
}

function buildSectionFallbackItems(section, evidenceHits) {
  const normalizedSection = normalizeAdditionalInfoSection(section);
  if (normalizedSection === 'interests') {
    return evidenceHits
      .map((hit) => hit.replace(/^[-•\d.\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 10);
  }

  if (normalizedSection === 'languages') {
    return evidenceHits
      .map((hit) => hit.replace(/.*?:\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 7)
      .map((name) => ({ name, level: /native/i.test(name) ? 'Native' : /fluent/i.test(name) ? 'Fluent' : 'Professional' }));
  }

  if (normalizedSection === 'certifications') {
    return evidenceHits
      .map((hit) => ({ name: hit.replace(/^[-•\d.\s]+/, '').trim(), issuer: '', year: '' }))
      .filter((item) => item.name)
      .slice(0, 7);
  }

  if (normalizedSection === 'awards') {
    return evidenceHits
      .map((hit) => ({ title: hit.replace(/^[-•\d.\s]+/, '').trim(), issuer: '', year: '' }))
      .filter((item) => item.title)
      .slice(0, 7);
  }

  return [];
}

function buildLegacyResumeSnapshot(context = {}) {
  return {
    basicInfo: {
      professionalTitle: context.profession || '',
      location: context.location || '',
    },
    professionalSummary: {
      experience: context.yearsOfExperience || '',
      skills: Array.isArray(context.skills) ? context.skills : [],
    },
    certifications: [],
    languages: [],
    awards: [],
    interests: [],
    experiences: [],
  };
}

async function suggestAdditionalInfoSection(context = {}) {
  const section = normalizeAdditionalInfoSection(context.activeSection || context.section || context.sectionType);
  if (!section) {
    throw new Error('activeSection is required and must be certifications, languages, awards, or interests');
  }

  const resumeSnapshot = context.resumeSnapshot && typeof context.resumeSnapshot === 'object'
    ? context.resumeSnapshot
    : buildLegacyResumeSnapshot(context);
  const maxItems = Math.min(Math.max(parseInt(context.maxItems, 10) || 5, 2), 7);
  const tone = context.tone || 'professional';
  const resumeSnapshotText = serializeResumeSnapshot(resumeSnapshot);
  const evidenceHits = collectAdditionalInfoEvidence(resumeSnapshot, section);
  const existingItemsText = Array.isArray(resumeSnapshot?.[section])
    ? JSON.stringify(resumeSnapshot[section].slice(0, 10), null, 2)
    : '[]';

  const prompt = renderPrompt('resume.suggest-additional-info-section', {
    activeSection: section,
    sectionLabel: ADDITIONAL_INFO_SECTION_LABELS[section],
    tone,
    maxItems,
    resumeSnapshotText,
    evidenceHitsText: evidenceHits.length ? evidenceHits.map((hit) => `- ${hit}`).join('\n') : '(No explicit evidence found)',
    existingItemsText,
  });

  const raw = await runPrompt(prompt, {
    temperature: 0.35,
    maxOutputTokens: Math.max(800, maxItems * 180),
  });

  let parsed = {};
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(raw);
  } catch {
    parsed = {};
  }

  const extractedItems = Array.isArray(parsed.items)
    ? parsed.items
    : Array.isArray(parsed[section])
      ? parsed[section]
      : Array.isArray(parsed.suggestions)
        ? parsed.suggestions
        : [];

  // If requesting languages, aggressively filter out non-language suggestions
  let filteredExtracted = extractedItems;
  if (section === 'languages') {
    filteredExtracted = (Array.isArray(extractedItems) ? extractedItems : [])
      .map((it) => {
        if (typeof it === 'string') return it.trim();
        if (it && typeof it === 'object') return String(it.name || it.title || Object.values(it)[0] || '').trim();
        return '';
      })
      .filter(Boolean)
      .filter((t) => isLikelyLanguageCandidate(t));
  }

  let items = sanitizeAdditionalInfoItems(section, filteredExtracted);
  let fallbackUsed = false;

  if (items.length === 0) {
    items = sanitizeAdditionalInfoItems(section, buildSectionFallbackItems(section, evidenceHits));
    fallbackUsed = true;
  }

  const confidenceBase = evidenceHits.length > 0 ? 0.72 : 0.45;
  const confidence = Math.max(0.25, Math.min(0.95, Number(parsed.confidence) || confidenceBase - (fallbackUsed ? 0.12 : 0)));

  return {
    success: true,
    section,
    items: items.slice(0, maxItems),
    evidenceHits,
    confidence: Math.round(confidence * 100) / 100,
    fallbackUsed,
  };
}

async function forceEnglishOnly(text, contextPrompt, kind = 'text') {
  const normalized = String(text || '').trim();
  if (!normalized || !containsThai(normalized)) {
    return normalized;
  }

  const prompt = `Translate the following ${kind} into natural professional English only.

Rules:
1. Keep the original meaning.
2. Do not output Thai.
3. Do not add labels or bullet points unless they already exist in the content.
4. Return only English text.

Context:
${contextPrompt}

Text:
${normalized}`;

  const translated = await runPrompt(prompt, {
    temperature: 0.2,
    maxOutputTokens: 1200
  });

  return String(translated || '').trim();
}

// Character-count envelope for the Professional Summary section.
// Counts NON-WHITESPACE characters (same rule as the textarea badge in
// ProfessionalSummaryPage.tsx). Anything outside this range gets rewritten
// by Gemini to fit. The previous version of this code used WORD count,
// but the user prefers char-no-space because it's predictable across
// languages and matches what their textarea displays.
const SUMMARY_MIN_CHARS = 250;
const SUMMARY_MAX_CHARS = 350;
const SUMMARY_TARGET_CHARS = 300;

function countCharsNoSpace(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

async function normalizeSummaryLength(summaryText, contextPrompt, options = {}) {
  const minChars = options.minChars ?? SUMMARY_MIN_CHARS;
  const maxChars = options.maxChars ?? SUMMARY_MAX_CHARS;

  const charCount = countCharsNoSpace(summaryText);
  const englishOnly = await forceEnglishOnly(summaryText, contextPrompt, 'professional summary');
  const englishCharCount = countCharsNoSpace(englishOnly);
  if (englishCharCount >= minChars && englishCharCount <= maxChars && !containsThai(englishOnly)) {
    return englishOnly.trim();
  }

  // Tell the model the *current* length so it knows which direction to push
  const direction = charCount < minChars ? 'EXPAND' : (charCount > maxChars ? 'SHORTEN' : 'ADJUST');

  const rewritePrompt = `Rewrite the following professional summary so its length lands between ${minChars} and ${maxChars} non-whitespace characters.

Current length: ${charCount} non-whitespace characters. You must ${direction} to land in the ${minChars}–${maxChars} window.

Rules:
1. Keep all factual meaning and career context.
2. Keep professional tone and ATS-friendly wording.
3. Do not add bullet points or labels.
4. Return plain paragraph text only.
5. Count by NON-WHITESPACE characters: every letter, digit and punctuation mark counts as 1; spaces, tabs, newlines do NOT count.
6. The final length MUST fall within ${minChars}–${maxChars} characters; do not exceed ${maxChars} or fall below ${minChars}.

Career context:
${contextPrompt}

Summary:
${summaryText}`;

  const rewritten = await runPrompt(rewritePrompt, {
    temperature: 0.4,
    maxOutputTokens: 1200,
  });

  return forceEnglishOnly(rewritten.trim(), contextPrompt, 'professional summary');
}

/**
 * Generate a professional summary for a specific role
 * @param {Object} context - { role, yearsOfExperience, skills, education }
 * @returns {Promise<string>} Generated professional summary
 */
async function generateProfessionalSummary(context) {
  try {
    const { role, yearsOfExperience = 'Not specified', skills = [], education = '', goal = '' } = context;

    if (!role || role.trim() === '') {
      throw new Error('Role is required to generate professional summary');
    }

    const skillsText = Array.isArray(skills) && skills.length > 0 ? skills.join(', ') : 'General technical skills';
    const toneInstruction = getToneInstruction(context.tone, 'summary');
    // Default Summary length is 300 NON-WHITESPACE CHARACTERS (250–350 char window).
    // Per-call override allowed via context.charLimit (number) — wordLimit kept for
    // backwards-compat with older clients but converted to char target on the fly.
    const charTarget = resolveCharLimit(context.charLimit, SUMMARY_TARGET_CHARS);

    const prompt = `You are a professional resume writer. Generate a compelling professional summary for a ${role} professional.

Context:
- Position: ${role}
- Experience Level: ${yearsOfExperience}
- Key Skills: ${skillsText}
- Education: ${education || 'Not provided'}
- Career Goal: ${goal || 'Not provided'}

Requirements:
1. ${toneInstruction}
2. STRICT length: approximately ${charTarget} NON-WHITESPACE characters. The final answer MUST be between ${SUMMARY_MIN_CHARS} and ${SUMMARY_MAX_CHARS} non-whitespace characters — do NOT go below ${SUMMARY_MIN_CHARS} or above ${SUMMARY_MAX_CHARS}. Count by characters, not words; spaces and newlines do NOT count.
3. Professional paragraph style with strong transitions
4. Highlight unique value proposition with action-oriented language
5. Suitable for ATS (Applicant Tracking System)

Generate ONLY the summary text, no labels or extra formatting.`;

    const summary = await runPrompt(prompt, {
      temperature: 0.7,
      maxOutputTokens: Math.max(800, Math.round(charTarget * 1.6)),
    });

    const contextPrompt = `Role: ${role}\nExperience: ${yearsOfExperience}\nSkills: ${skillsText}\nEducation: ${education || 'Not provided'}\nCareer Goal: ${goal || 'Not provided'}`;
    const normalizedSummary = await normalizeSummaryLength(summary, contextPrompt);
    return forceEnglishOnly(normalizedSummary, contextPrompt, 'professional summary');
  } catch (error) {
    console.error('Error generating professional summary:', error);
    throw error;
  }
}

/**
 * Improve existing professional summary text
 * @param {string} existingSummary - Current summary text
 * @param {Object} context - Optional context { role, skills }
 * @returns {Promise<string>} Improved summary
 */
async function improveProfessionalSummary(existingSummary, context = {}) {
  try {
    if (!existingSummary || existingSummary.trim() === '') {
      throw new Error('Summary text is required');
    }

    const toneInstruction = getToneInstruction(context.tone, 'summary');
    // Default Summary length is 300 NON-WHITESPACE CHARACTERS (250–350 char window).
    // Per-call override allowed via context.charLimit (number).
    const charTarget = resolveCharLimit(context.charLimit, SUMMARY_TARGET_CHARS);
    const draftCharCount = countCharsNoSpace(existingSummary);

    const prompt = `You are a professional resume writer. Improve this professional summary to be more impactful and attractive to recruiters.

Current Summary (${draftCharCount} non-whitespace characters):
"${existingSummary}"
${context.role ? `\nTarget Role: ${context.role}` : ''}
${Array.isArray(context.skills) && context.skills.length ? `Key Skills: ${context.skills.join(', ')}` : ''}
  ${context.goal ? `\nCareer Goal: ${context.goal}` : ''}

Improvements to make:
1. ${toneInstruction}
2. STRICT length: approximately ${charTarget} NON-WHITESPACE characters. The final answer MUST be between ${SUMMARY_MIN_CHARS} and ${SUMMARY_MAX_CHARS} non-whitespace characters — do NOT go below ${SUMMARY_MIN_CHARS} or above ${SUMMARY_MAX_CHARS}. Count by characters, not words; spaces and newlines do NOT count.
3. Use strong action verbs and make it more specific
4. Highlight unique value and achievements
5. Ensure it's ATS-friendly
6. If input is Thai, translate to natural professional English first
7. ${draftCharCount < SUMMARY_MIN_CHARS
        ? `EXPAND the draft: it is currently ${draftCharCount} characters which is shorter than ${SUMMARY_MIN_CHARS}. Add plausible, role-aligned strengths and accomplishments (consistent with the Target Role + Key Skills above) until length lands in the ${SUMMARY_MIN_CHARS}–${SUMMARY_MAX_CHARS} window.`
        : draftCharCount > SUMMARY_MAX_CHARS
        ? `SHORTEN the draft: it is currently ${draftCharCount} characters which exceeds ${SUMMARY_MAX_CHARS}. Trim filler/redundant phrasing while preserving every concrete achievement and skill.`
        : `Preserve the existing length (~${draftCharCount} characters) — only sharpen wording, do not significantly expand or shrink.`}

Provide ONLY the improved summary text, no explanations.`;

    const improvedSummary = await runPrompt(prompt, {
      temperature: 0.6,
      maxOutputTokens: Math.max(800, Math.round(charTarget * 1.6)),
    });

    const contextPrompt = `Role: ${context.role || 'Not provided'}\nSkills: ${(context.skills || []).join(', ') || 'Not provided'}\nCareer Goal: ${context.goal || 'Not provided'}`;
    const normalizedSummary = await normalizeSummaryLength(improvedSummary, contextPrompt);
    return forceEnglishOnly(normalizedSummary, contextPrompt, 'professional summary');
  } catch (error) {
    console.error('Error improving professional summary:', error);
    throw error;
  }
}

/**
 * Generate skills recommendations for a specific experience entry
 * @param {Object} experience - { title, organization, role, situation, action, result }
 * @param {string} profession - Overall profession/role
 * @returns {Promise<Array>} Array of recommended skill strings
 */
async function generateSkillsForExperience(experience, profession = '') {
  try {
    const { title = '', organization = '', role = '', situation = '', action = '', result = '' } = experience;

    const prompt = `Based on this professional experience, suggest 5-7 relevant technical and soft skills.

Experience:
- Title: ${title}
- Organization: ${organization}
- Role: ${role}
- What happened (Situation): ${situation || 'Not provided'}
- Actions taken: ${action || 'Not provided'}
- Results achieved: ${result || 'Not provided'}
${profession ? `- Career Path: ${profession}` : ''}

Requirements:
1. Skills should be realistic and implied by the experience
2. Mix of technical and soft skills
3. Relevant to job market (use industry-standard terms)
4. If the experience text is written in Thai, interpret it first and return skill names in English only
5. Return only English skill names and keep them short, concrete, and job-relevant
6. Format as JSON array of strings

Response format: ["skill1", "skill2", "skill3", ...]`;

    const response = await runPrompt(prompt, {
      temperature: 0.5,
      maxOutputTokens: 300
    });

    // Parse JSON array from response
    try {
      const match = response.match(/\[[\s\S]*\]/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (Array.isArray(parsed)) {
          const englishSkills = [];
          for (const item of parsed) {
            const skillText = String(item || '').trim();
            if (!skillText) continue;
            const translated = await forceEnglishOnly(skillText, `Career Path: ${profession || 'Not provided'}\nExperience Title: ${title}\nOrganization: ${organization}\nRole: ${role}`, 'skill name');
            if (translated) englishSkills.push(translated);
          }
          return englishSkills;
        }
        return [];
      }
    } catch (parseErr) {
      console.warn('Could not parse skills JSON, returning split response:', parseErr);
      const splitSkills = response
        .split(',')
        .map(skill => skill.trim())
        .filter(skill => skill.length > 0);

      const translatedSkills = [];
      for (const skill of splitSkills) {
        translatedSkills.push(await forceEnglishOnly(skill, `Career Path: ${profession || 'Not provided'}\nExperience Title: ${title}\nOrganization: ${organization}\nRole: ${role}`, 'skill name'));
      }
      return translatedSkills.filter(Boolean);
    }

    return [];
  } catch (error) {
    console.error('Error generating skills:', error);
    throw error;
  }
}

// ─── Helpers for tone & word-limit ──────────────────────────────────────────
function getToneInstruction(tone, context = 'general') {
  return formatToneInstruction(tone, context);
}

function resolveWordLimit(preset, defaultWords) {
  switch (String(preset || '').toLowerCase()) {
    case 'concise':  return 25;
    case 'balanced':
    case 'medium':   // legacy alias from older frontend builds
      return 40;
    case 'detailed': return 60;
    default: {
      const n = parseInt(preset, 10);
      return isNaN(n) || n < 5 ? defaultWords : n;
    }
  }
}

// For Summary section, the target is given in NON-WHITESPACE CHARACTERS,
// not words. Accepts either a numeric override or one of the size aliases
// the older Experience UI uses (concise / balanced / detailed) — those map
// to roughly proportional char targets so a future "Word Count for Summary"
// dropdown could work without code changes.
function resolveCharLimit(preset, defaultChars) {
  switch (String(preset || '').toLowerCase()) {
    case 'concise':  return Math.max(120, Math.round(defaultChars * 0.6));   // ~180
    case 'balanced':
    case 'medium':
      return defaultChars;                                                    // 300
    case 'detailed': return Math.round(defaultChars * 1.15);                  // ~345
    default: {
      const n = parseInt(preset, 10);
      return isNaN(n) || n < 50 ? defaultChars : n;
    }
  }
}

// For Experience STAR fields, target is in NON-WHITESPACE CHARACTERS per field.
// Each STAR field is independently sized; the resume preview joins them as
// "Situation. Action. Result." so a Balanced (100ch) entry produces ~300ch overall.
const STAR_CHAR_PRESETS = {
  concise:  60,
  balanced: 100,
  medium:   100, // legacy alias from older clients
  detailed: 150,
};

function resolveStarCharLimit(preset, defaultChars = 100) {
  const key = String(preset || '').toLowerCase();
  if (key in STAR_CHAR_PRESETS) return STAR_CHAR_PRESETS[key];
  const n = parseInt(preset, 10);
  return isNaN(n) || n < 5 ? defaultChars : n;
}
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Internal: build STAR prompt + run + parse. Used by improveExperienceDescription
 * with a retry layer when fields come back empty.
 */
// Heuristic: ~5 non-whitespace chars per English word.
// Gemini is much better at hitting word counts than char counts, so we
// translate the char target into a word target inside the prompt.
function approxWordsForChars(charTarget) {
  return Math.max(2, Math.round(charTarget / 5));
}

async function runStarPromptOnce({
  situation, action, result,
  title, role, organization, startDate, endDate,
  profession, experienceType, skills,
  toneInstruction, charTarget,
  attempt,
}) {
  const expContext = [
    title        ? `- Title/Project Name: ${title}` : '',
    role         ? `- Role: ${role}` : '',
    organization ? `- Organization: ${organization}` : '',
    (startDate || endDate) ? `- Period: ${startDate || '?'} – ${endDate || 'Present'}` : '',
    profession   ? `- Target Job Role: ${profession}` : '',
    experienceType ? `- Experience Category: ${experienceType}` : '',
    (Array.isArray(skills) && skills.length > 0) ? `- Skills Used: ${skills.join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const stricterIntro = attempt >= 2
    ? 'CRITICAL: A previous attempt returned an incomplete or malformed JSON or fields that exceeded the length budget. You MUST return all three fields (situation, action, result) populated with rewritten English content within the strict character budget below — do NOT leave any field blank, do NOT echo the original verbatim, and do NOT return any text outside the JSON object.'
    : 'You are a professional resume writer. Improve this experience description using the STAR method (Situation, Action, Result).';
  const preserveEvidenceInstruction = hasQuantifiedEvidence([situation, action, result].join(' '))
    ? 'Preserve all quantified evidence from the original draft. Do not remove numbers, percentages, counts, time savings, ranks, awards, or KPI references. Friendly tone must not reduce measurable evidence.'
    : 'Prefer concrete, measurable details whenever you can add them naturally.';

  // Soft window: each field should land between ~80% and ~150% of the target.
  // The 1.5× upper bound (rather than 1.2×) avoids over-aggressive truncation
  // when Gemini overshoots — quality of polish > strict char count.
  const minChars = Math.max(10, Math.round(charTarget * 0.8));
  const maxChars = Math.round(charTarget * 1.5);
  const targetWords = approxWordsForChars(charTarget);
  const maxWords    = approxWordsForChars(maxChars);

  const prompt = `${stricterIntro}

Experience Context:
${expContext || '- (No context provided)'}

Current STAR:
- Situation: ${situation || 'Not provided'}
- Action: ${action || 'Not provided'}
- Result: ${result || 'Not provided'}

Requirements:
1. ${toneInstruction}
2. ${preserveEvidenceInstruction}
3. **HARD LENGTH BUDGET PER FIELD** — each of situation, action, result MUST stay within ${minChars}–${maxChars} NON-WHITESPACE CHARACTERS (target ${charTarget}). That is approximately ${targetWords} English words per field — never more than ${maxWords} words. Spaces, tabs, and newlines do NOT count toward the budget. If you cannot fit a complete thought in ${maxChars} characters, DROP the less important detail rather than overflow.
4. Before finalizing, mentally count letters+digits+punctuation in each field; if any field exceeds ${maxChars} non-whitespace characters, REWRITE it shorter before returning.
5. Use strong action verbs and quantifiable results where possible
6. Align wording with the title, role, organization, and target job role above
7. If the input contains Thai, translate it into natural professional English first
8. Return the final answer in English only
9. Each field MUST contain real rewritten content — no empty strings, no "Not provided", no "TODO".
10. Format as JSON object with EXACTLY these three keys: situation, action, result. No extra keys, no markdown fences, no preamble.

Length examples for a target of ${charTarget} chars (~${targetWords} words):
- "Built and shipped a payment service handling 5K req/s." (~50 chars)
- "Identified bottleneck in checkout flow." (~36 chars)

Output format:
{"situation": "...", "action": "...", "result": "..."}`;

  const response = await runPrompt(prompt, {
    // Use slightly higher temperature on retry so we don't reproduce the same empty output
    temperature: attempt >= 2 ? 0.75 : 0.6,
    // ~3 tokens per char gives plenty of headroom for the JSON shell + 3 fields
    maxOutputTokens: Math.max(600, charTarget * 9),
  });

  // Extract the first balanced JSON object from the response.
  const jsonStartIdx = response.indexOf('{');
  const jsonEndIdx   = response.lastIndexOf('}');
  const jsonStr = (jsonStartIdx !== -1 && jsonEndIdx > jsonStartIdx)
    ? response.slice(jsonStartIdx, jsonEndIdx + 1)
    : null;

  if (!jsonStr) {
    return { ok: false, reason: 'no_json', raw: response };
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (parseErr) {
    return { ok: false, reason: 'malformed_json', raw: jsonStr };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'not_object', raw: jsonStr };
  }

  return {
    ok: true,
    situation: String(parsed.situation || '').trim(),
    action:    String(parsed.action    || '').trim(),
    result:    String(parsed.result    || '').trim(),
  };
}

// Hard-truncate at the last sentence boundary that keeps the field within
// `maxChars` non-whitespace characters. Used as the safety net after the AI
// compression pass — guarantees the user never sees a runaway-length field.
function truncateToCharBudget(text, maxChars) {
  const trimmed = String(text || '').trim();
  if (countCharsNoSpace(trimmed) <= maxChars) return trimmed;

  // Try sentence-ending punctuation first.
  const sentences = trimmed.split(/(?<=[.!?])\s+/);
  let acc = '';
  for (const s of sentences) {
    const candidate = acc ? `${acc} ${s}` : s;
    if (countCharsNoSpace(candidate) > maxChars) break;
    acc = candidate;
  }
  if (acc) return acc.trim();

  // Single very long sentence — fall back to a word-boundary cut.
  const words = trimmed.split(/\s+/);
  acc = '';
  for (const w of words) {
    const candidate = acc ? `${acc} ${w}` : w;
    if (countCharsNoSpace(candidate) > maxChars) break;
    acc = candidate;
  }
  return (acc || trimmed.slice(0, maxChars)).trim();
}

/**
 * Make sure a single STAR field fits within charTarget × 1.5.
 * Strategy:
 *  1. If already in window → return as-is.
 *  2. Otherwise ask Gemini to compress with a tight, length-aware prompt.
 *  3. If Gemini still overshoots → hard-truncate at a sentence boundary.
 *
 * The 1.5× cap (instead of 1.2×) is intentional — quality of the polished
 * sentence matters more than landing exactly on the user-picked target. We
 * only kick in compression when the model is *significantly* over.
 */
async function enforceStarFieldLength(text, charTarget, contextLabel, fieldName) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return trimmed;

  const maxChars = Math.round(charTarget * 1.5);
  const minChars = Math.max(10, Math.round(charTarget * 0.8));
  const currentChars = countCharsNoSpace(trimmed);
  if (currentChars <= maxChars) return trimmed; // Already fits

  // ── Compression pass via Gemini ─────────────────────────────────────────
  const targetWords = approxWordsForChars(charTarget);
  const compressPrompt = `Rewrite this single resume STAR ${fieldName} sentence so it fits within ${minChars}–${maxChars} non-whitespace characters (≈${targetWords} English words).

Current length: ${currentChars} non-whitespace characters — too long.

Rules:
1. Keep the most important fact (verb + outcome). Drop adjectives/clauses if needed.
2. Preserve quantified evidence, numbers, percentages, time savings, awards, ranks, and KPI references if present.
3. Use plain professional English. No bullet points, no labels.
4. The rewrite MUST be ≤ ${maxChars} non-whitespace characters. Count letters/digits/punctuation only — spaces do NOT count.
5. Return ONLY the rewritten sentence, nothing else.

Context: ${contextLabel}

Original ${fieldName}:
${trimmed}`;

  let compressed = '';
  try {
    const raw = await runPrompt(compressPrompt, {
      temperature: 0.4,
      maxOutputTokens: Math.max(300, charTarget * 6),
    });
    compressed = String(raw || '').trim().replace(/^["']|["']$/g, '');
  } catch (err) {
    console.warn(`[enforceStarFieldLength] compression call failed for ${fieldName}:`, err.message);
  }

  if (compressed && countCharsNoSpace(compressed) <= maxChars && countCharsNoSpace(compressed) >= 5) {
    return compressed;
  }

  // ── Last resort: hard truncate ──────────────────────────────────────────
  console.warn(`[enforceStarFieldLength] Gemini still over budget for ${fieldName} (got ${countCharsNoSpace(compressed || trimmed)}, want ≤ ${maxChars}); hard-truncating.`);
  return truncateToCharBudget(compressed || trimmed, maxChars);
}

/**
 * Improve experience description using STAR method
 * @param {Object} experience - { title, role, organization, startDate, endDate, situation, action, result }
 * @param {Object} context - { profession, experienceType, tone, charLimit | wordLimit }
 * @returns {Promise<Object>} { situation, action, result, _meta }
 *
 * Behavior:
 * - Length is measured in NON-WHITESPACE CHARACTERS per field. Default targets:
 *   concise=25, balanced=40, detailed=60. Pass either `charLimit` (preferred) or
 *   `wordLimit` (legacy alias) — both accept the same preset names.
 * - Calls Gemini up to 2 times. The retry runs only when at least one STAR field
 *   came back empty or identical to the user's input (so the user sees a real change).
 * - Per-field fallback to the user's original input is ONLY used as last resort
 *   on the second attempt, and only for the specific fields that still came back empty.
 *   The returned object includes a `_meta.fieldStatus` map so the caller knows which
 *   fields are AI-improved vs. fallbacks.
 */
async function improveExperienceDescription(experience, context = {}) {
  try {
    const {
      situation = '', action = '', result = '',
      title = '', role = '', organization = '',
      startDate = '', endDate = '',
      skills: rawSkills,
    } = experience;
    const skills = Array.isArray(rawSkills) ? rawSkills.filter(s => typeof s === 'string' && s.trim()) : [];
    const profession = String(context.profession || '').trim();
    const experienceType = String(context.experienceType || '').trim();
    const toneInstruction = getToneInstruction(context.tone, 'summary');
    // Accept both `charLimit` (new — char-based) and `wordLimit` (legacy alias).
    // Either one resolves to a non-whitespace-char target via STAR_CHAR_PRESETS.
    const charTarget = resolveStarCharLimit(
      context.charLimit ?? context.wordLimit,
      100,
    );

    const expCtxLabel = `Title: ${title || '-'} | Org: ${organization || '-'} | Role: ${role || '-'} | Target: ${profession || '-'}`;
    const baseArgs = {
      situation, action, result,
      title, role, organization, startDate, endDate,
      profession, experienceType, skills,
      toneInstruction, charTarget,
    };

    const normalize = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const isEffectivelySame = (improved, original) => {
      const a = normalize(improved);
      const b = normalize(original);
      if (!a || !b) return false;
      return a === b;
    };

    // ── Attempt 1 ────────────────────────────────────────────────────────────
    let attempt1 = await runStarPromptOnce({ ...baseArgs, attempt: 1 });
    if (!attempt1.ok) {
      console.warn(`[improveExperienceDescription] Attempt 1 ${attempt1.reason}:`, String(attempt1.raw || '').slice(0, 300));
      // Force a retry — the parsed JSON could not be extracted
      attempt1 = { ok: true, situation: '', action: '', result: '' };
    }

    // Decide if we need a retry: any field empty OR identical to user's input
    const needRetry =
      !attempt1.situation || !attempt1.action || !attempt1.result ||
      isEffectivelySame(attempt1.situation, situation) ||
      isEffectivelySame(attempt1.action,    action)    ||
      isEffectivelySame(attempt1.result,    result);

    let final = attempt1;
    if (needRetry) {
      console.warn('[improveExperienceDescription] Attempt 1 incomplete or echoed input; retrying with stricter prompt');
      const attempt2 = await runStarPromptOnce({ ...baseArgs, attempt: 2 });
      if (attempt2.ok) {
        // Merge: prefer attempt2 fields; keep attempt1 fields only if attempt2 left them empty
        final = {
          ok: true,
          situation: attempt2.situation || attempt1.situation,
          action:    attempt2.action    || attempt1.action,
          result:    attempt2.result    || attempt1.result,
        };
      } else {
        console.warn(`[improveExperienceDescription] Attempt 2 ${attempt2.reason}:`, String(attempt2.raw || '').slice(0, 300));
      }
    }

    // If after both attempts nothing usable came back, surface a clear error
    if (!final.situation && !final.action && !final.result) {
      throw new Error('AI returned empty STAR fields after retry. Please try again with different tone/character count, or shorten your draft.');
    }

    // Decide which fields actually got AI improvement (vs. need fallback to original)
    const aiSituation = final.situation && !isEffectivelySame(final.situation, situation) ? final.situation : '';
    const aiAction    = final.action    && !isEffectivelySame(final.action,    action)    ? final.action    : '';
    const aiResult    = final.result    && !isEffectivelySame(final.result,    result)    ? final.result    : '';

    const fieldStatus = {
      situation: aiSituation ? 'ai' : (situation ? 'fallback_original' : 'empty'),
      action:    aiAction    ? 'ai' : (action    ? 'fallback_original' : 'empty'),
      result:    aiResult    ? 'ai' : (result    ? 'fallback_original' : 'empty'),
    };

    // If NONE of the three were truly improved, that's a hard failure for the user —
    // there's no point typing the user's own text back into the textarea.
    if (fieldStatus.situation !== 'ai' && fieldStatus.action !== 'ai' && fieldStatus.result !== 'ai') {
      throw new Error('AI could not improve any field — it returned the same content. Try a different tone or character count, or rewrite your draft and try again.');
    }

    // ── POST-PROCESS: enforce char budget ──────────────────────────────────
    // Gemini consistently overshoots the char budget (e.g. returns ~120 chars
    // when asked for 60). After the main rewrite, run a compression pass for
    // any field that's still > 1.2x target. As last resort, hard-truncate at
    // a sentence boundary so the user always sees something within budget.
    const enforcedSituation = await enforceStarFieldLength(
      aiSituation || situation, charTarget, expCtxLabel, 'situation'
    );
    const enforcedAction = await enforceStarFieldLength(
      aiAction || action, charTarget, expCtxLabel, 'action'
    );
    const enforcedResult = await enforceStarFieldLength(
      aiResult || result, charTarget, expCtxLabel, 'result'
    );
    const originalActionEnglish = await forceEnglishOnly(action || '', expCtxLabel, 'STAR action');
    const originalResultEnglish = await forceEnglishOnly(result || '', expCtxLabel, 'STAR result');

    const originalEvidenceScore = calculateQuantifiedEvidenceScore(`${originalActionEnglish || ''} ${originalResultEnglish || ''}`, experienceType).score;
    const polishedEvidenceScore = calculateQuantifiedEvidenceScore(`${enforcedAction || ''} ${enforcedResult || ''}`, experienceType).score;

    const evidenceDropped = polishedEvidenceScore < originalEvidenceScore;
    const outputAction = evidenceDropped ? originalActionEnglish : enforcedAction;
    const outputResult = evidenceDropped ? originalResultEnglish : enforcedResult;
    const finalEvidenceScore = calculateQuantifiedEvidenceScore(`${outputAction || ''} ${outputResult || ''}`, experienceType).score;

    return {
      situation: await forceEnglishOnly(enforcedSituation, expCtxLabel, 'STAR situation'),
      action:    await forceEnglishOnly(outputAction,      expCtxLabel, 'STAR action'),
      result:    await forceEnglishOnly(outputResult,      expCtxLabel, 'STAR result'),
      _meta: { fieldStatus, retried: needRetry, charTarget, originalEvidenceScore, finalEvidenceScore: calculateQuantifiedEvidenceScore(`${outputAction || ''} ${outputResult || ''}`, experienceType).score },
    };
  } catch (error) {
    console.error('Error improving experience description:', error);
    throw error;
  }
}

/**
 * Suggest relevant certifications for a profession and skills
 * @param {Object} context - { profession, skills, yearsOfExperience }
 * @returns {Promise<Array>} Array of suggested certifications
 */
async function suggestCertifications(context) {
  try {
    const { profession = '', skills = [], yearsOfExperience = '' } = context;

    if (!profession || profession.trim() === '') {
      throw new Error('Profession is required');
    }

    const skillsText = Array.isArray(skills) && skills.length > 0 ? skills.join(', ') : 'General technical skills';

    const prompt = `Suggest 5-7 relevant certifications for this professional profile.

Profile:
- Position: ${profession}
- Key Skills: ${skillsText}
- Experience Level: ${yearsOfExperience || 'Not specified'}

Requirements:
1. Certifications should enhance career in this field
2. Include industry-recognized and high-value credentials
3. Mix of technical and professional certifications
4. Format as JSON array with objects: [{"name": "...", "issuer": "..."}]

Example format:
[{"name": "AWS Certified Solutions Architect", "issuer": "Amazon Web Services"}]`;

    const response = await runPrompt(prompt, {
      temperature: 0.5,
      maxOutputTokens: 500
    });

    try {
      const match = response.match(/\[[\s\S]*\]/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch (parseErr) {
      console.warn('Could not parse certifications JSON');
    }

    return [];
  } catch (error) {
    console.error('Error suggesting certifications:', error);
    throw error;
  }
}

/**
 * Suggest relevant languages for a profession and location
 * @param {Object} context - { profession, location, yearsOfExperience }
 * @returns {Promise<Array>} Array of suggested languages
 */
async function suggestLanguages(context) {
  try {
    const { profession = '', location = '', yearsOfExperience = '' } = context;

    const prompt = `Suggest relevant languages for this professional profile.

Profile:
- Position: ${profession}
- Location/Working Region: ${location || 'Not specified'}
- Experience Level: ${yearsOfExperience || 'Not specified'}

Requirements:
1. Languages should enhance career opportunities
2. 2-4 language recommendations
3. Relevant to job market in the region
4. Format as JSON array of strings: ["language1", "language2"]

Example format:
["English", "Thai", "Mandarin Chinese"]`;

    const response = await runPrompt(prompt, {
      temperature: 0.5,
      maxOutputTokens: 300
    });

    try {
      const match = response.match(/\[[\s\S]*\]/);
      if (match) {
        return JSON.parse(match[0]);
      }
    } catch (parseErr) {
      console.warn('Could not parse languages JSON');
    }

    return [];
  } catch (error) {
    console.error('Error suggesting languages:', error);
    throw error;
  }
}

/**
 * Help articulate achievements/awards
 * @param {string} rawAchievement - Raw description of achievement
 * @param {string} profession - Professional context
 * @returns {Promise<string>} Well-articulated achievement
 */
async function improveAchievementDescription(rawAchievement, profession = '') {
  try {
    if (!rawAchievement || rawAchievement.trim() === '') {
      throw new Error('Achievement description is required');
    }

    const prompt = `You are a professional resume writer. Improve this achievement/award description to be more impactful and quantifiable.

Current Achievement:
"${rawAchievement}"
${profession ? `Professional Context: ${profession}` : ''}

Requirements:
1. Add quantifiable metrics if possible
2. Use strong action language
3. Keep it concise (1-2 sentences)
4. Make it relevant to career advancement

Provide ONLY the improved achievement text.`;

    const improvedText = await runPrompt(prompt, {
      temperature: 0.6,
      maxOutputTokens: 300
    });

    return improvedText.trim();
  } catch (error) {
    console.error('Error improving achievement:', error);
    throw error;
  }
}

/**
 * Generate interview prep questions & personalized answer guidelines
 * @param {Array} experiences - STAR experience entries from resume
 * @param {Object} context - { targetRole, company, tone, questionCount, overallSkills }
 * @returns {Promise<Object>} { targetRole, company, questions: [] }
 */
const PREP_CATEGORY_CONFIG = {
  Motivation: {
    questionMode: 'company_understanding',
    evaluationMode: 'motivation_fit',
    expectedSignals: ['role understanding', 'company/role alignment', 'specific motivation', 'resume connection'],
  },
  Behavioral: {
    questionMode: 'behavioral_experience',
    evaluationMode: 'star_impact',
    expectedSignals: ['context', 'responsibility', 'action', 'result', 'measurable impact'],
  },
  Technical: {
    questionMode: 'technical',
    evaluationMode: 'keyword_depth',
    expectedSignals: ['role keywords', 'technical correctness', 'implementation depth', 'trade-offs'],
  },
  Situational: {
    questionMode: 'growth_mindset',
    evaluationMode: 'mindset_signal',
    expectedSignals: ['problem solving', 'ownership', 'learning behavior', 'communication'],
  },
  Strategic: {
    questionMode: 'company_understanding',
    evaluationMode: 'motivation_fit',
    expectedSignals: ['role understanding', 'company context', 'prioritization', 'concrete contribution'],
  },
};

function normalizePrepFocus(value = 'balanced') {
  const normalized = String(value || 'balanced').trim().toLowerCase().replace(/_/g, '-');
  if (['balanced', 'resume-heavy', 'company-heavy', 'technical-heavy'].includes(normalized)) return normalized;
  return 'balanced';
}

function normalizePrepLanguage(value = 'th') {
  return String(value || 'th').trim().toLowerCase() === 'en' ? 'en' : 'th';
}

function normalizeCareerLevel(value = 'entry') {
  const normalized = String(value || 'entry').trim().toLowerCase();
  return normalized === 'experienced' ? 'experienced' : 'entry';
}

function normalizePrepCategory(value, fallback = 'Behavioral') {
  const raw = String(value || '').trim();
  return Object.prototype.hasOwnProperty.call(PREP_CATEGORY_CONFIG, raw) ? raw : fallback;
}

function sourceLabelFromType(sourceType, category) {
  if (category === 'Technical' && sourceType === 'role_based') return 'Role Technical';
  if (category === 'Technical' && sourceType === 'hybrid') return 'Hybrid Technical';
  if (sourceType === 'resume_based') return 'Resume-based';
  if (sourceType === 'company_based') return 'Company-aware';
  if (sourceType === 'hybrid') return 'Hybrid';
  return 'Role-based';
}

function normalizeSourceType(value, { hasCompany = false, hasSource = false, category = 'Behavioral' } = {}) {
  const raw = String(value || '').trim();
  if (['resume_based', 'role_based', 'company_based', 'hybrid'].includes(raw)) return raw;
  if (category === 'Technical' && !hasSource) return 'role_based';
  if (hasCompany && hasSource) return 'hybrid';
  if (hasCompany) return 'company_based';
  if (hasSource) return 'resume_based';
  return 'role_based';
}

function defaultQuestionMix(questionFocus, questionCount) {
  const focus = normalizePrepFocus(questionFocus);
  const mixes = {
    balanced: ['Motivation', 'Behavioral', 'Technical', 'Situational', 'Behavioral', 'Technical', 'Strategic', 'Motivation', 'Behavioral', 'Situational'],
    'resume-heavy': ['Behavioral', 'Behavioral', 'Technical', 'Situational', 'Motivation', 'Behavioral', 'Strategic', 'Technical', 'Behavioral', 'Situational'],
    'company-heavy': ['Motivation', 'Behavioral', 'Motivation', 'Situational', 'Technical', 'Strategic', 'Motivation', 'Behavioral', 'Technical', 'Situational'],
    'technical-heavy': ['Technical', 'Technical', 'Behavioral', 'Technical', 'Situational', 'Motivation', 'Strategic', 'Technical', 'Behavioral', 'Technical'],
  };
  return (mixes[focus] || mixes.balanced).slice(0, questionCount);
}

function sanitizeStringArray(value, fallback = [], limit = 6) {
  const source = Array.isArray(value) ? value : fallback;
  return source
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function sanitizePrepQuestion(q, index, context = {}) {
  const category = normalizePrepCategory(q.category, context.fallbackCategory || 'Behavioral');
  const config = PREP_CATEGORY_CONFIG[category] || PREP_CATEGORY_CONFIG.Behavioral;
  const qTh = String(q.questionTh || q.question || '').trim();
  const qEn = String(q.questionEn || q.question || '').trim();
  const angleTh = String(q.yourAngleTh || q.yourAngle || '').trim();
  const angleEn = String(q.yourAngleEn || q.yourAngle || '').trim();
  const kpTh = sanitizeStringArray(q.keyPointsTh, sanitizeStringArray(q.keyPoints), 5);
  const kpEn = sanitizeStringArray(q.keyPointsEn, sanitizeStringArray(q.keyPoints), 5);
  const source = String(q.sourceExperience || q.sourceExperienceTh || q.sourceExperienceEn || '').trim();
  const srcTh = String(q.sourceExperienceTh || source).trim();
  const srcEn = String(q.sourceExperienceEn || source).trim();
  const sourceType = normalizeSourceType(q.sourceType, {
    hasCompany: Boolean(context.company),
    hasSource: Boolean(source || srcTh || srcEn),
    category,
  });
  const questionMode = String(q.questionMode || config.questionMode).trim();
  const evaluationMode = String(q.evaluationMode || config.evaluationMode).trim();
  const expectedSignals = sanitizeStringArray(q.expectedSignals, config.expectedSignals, 6);
  const questionSourceLabel = String(q.questionSourceLabel || sourceLabelFromType(sourceType, category)).trim();
  const whyLikelyAsked = String(q.whyLikelyAsked || '').trim()
    || 'This question checks whether the candidate can connect resume evidence, the target role, and the selected company context without relying on generic answers.';

  return {
    id: Number(q.id) || index + 1,
    question: normalizePrepLanguage(context.language) === 'en' ? (qEn || qTh) : (qTh || qEn),
    questionTh: qTh || qEn,
    questionEn: qEn || qTh,
    category,
    questionMode,
    evaluationMode,
    sourceType,
    questionSourceLabel,
    whyLikelyAsked,
    yourAngle: normalizePrepLanguage(context.language) === 'en' ? (angleEn || angleTh) : (angleTh || angleEn),
    yourAngleTh: angleTh || angleEn,
    yourAngleEn: angleEn || angleTh,
    keyPoints: normalizePrepLanguage(context.language) === 'en' ? (kpEn.length ? kpEn : kpTh) : (kpTh.length ? kpTh : kpEn),
    keyPointsTh: kpTh.length ? kpTh : kpEn,
    keyPointsEn: kpEn.length ? kpEn : kpTh,
    sourceExperience: srcTh || srcEn || source,
    sourceExperienceTh: srcTh || srcEn || source,
    sourceExperienceEn: srcEn || srcTh || source,
    expectedSignals,
    strategicQuestionEligible: Boolean(q.strategicQuestionEligible || category === 'Strategic'),
  };
}

function buildFallbackInterviewPrepQuestions(experiences, context = {}) {
  const targetRole = String(context.targetRole || 'the target role').trim();
  const company = String(context.company || '').trim();
  const questionCount = Math.min(Math.max(parseInt(context.questionCount) || 6, 3), 10);
  const questionFocus = normalizePrepFocus(context.questionFocus);
  const categoryMix = defaultQuestionMix(questionFocus, questionCount);
  const exp = (Array.isArray(experiences) ? experiences : []).find((item) => item && (item.title || item.organization || item.situation || item.action || item.result)) || {};
  const sourceEn = [exp.title || exp.role || 'Resume experience', exp.organization].filter(Boolean).join(' @ ');
  const skillText = Array.from(new Set([
    ...(Array.isArray(context.overallSkills) ? context.overallSkills : []),
    ...(Array.isArray(exp.skills) ? exp.skills : []),
  ].filter(Boolean).map((skill) => String(skill).trim()).filter(Boolean))).slice(0, 5).join(', ') || targetRole;
  const resultText = String(exp.result || exp.action || exp.situation || 'your most relevant project outcome').trim();
  const companySuffix = company ? ` at ${company}` : '';

  const templates = [
    {
      category: 'Motivation',
      questionEn: `Why are you interested in the ${targetRole} role${companySuffix}?`,
      questionTh: `ทำไมคุณถึงสนใจตำแหน่ง ${targetRole}${company ? ` ที่ ${company}` : ''}?`,
      angleEn: `Connect your motivation to the role, then anchor it in your experience with ${skillText}.`,
      angleTh: `เชื่อมแรงจูงใจของคุณกับตำแหน่งนี้ แล้วโยงกับประสบการณ์ที่ใช้ ${skillText}.`,
      pointsEn: [`Mention why this role fits your goals`, `Reference ${sourceEn || 'one relevant experience'}`, `Close with the value you can add`],
      pointsTh: ['บอกเหตุผลว่าตำแหน่งนี้ตรงกับเป้าหมายของคุณอย่างไร', `อ้างอิงประสบการณ์ ${sourceEn || 'ที่เกี่ยวข้อง'}`, 'ปิดด้วยคุณค่าที่คุณจะช่วยทีมได้'],
    },
    {
      category: 'Behavioral',
      questionEn: `Tell me about a project or experience that best shows you are ready for ${targetRole}.`,
      questionTh: `เล่าโปรเจกต์หรือประสบการณ์ที่แสดงว่าคุณพร้อมสำหรับตำแหน่ง ${targetRole}.`,
      angleEn: `Use a STAR answer and make your personal contribution clear.`,
      angleTh: 'ตอบแบบ STAR และทำให้เห็นบทบาท/ผลงานของคุณอย่างชัดเจน',
      pointsEn: [`Situation: ${String(exp.situation || 'brief project context').trim()}`, `Action: ${String(exp.action || 'what you personally did').trim()}`, `Result: ${resultText}`],
      pointsTh: [`สถานการณ์: ${String(exp.situation || 'บริบทของโปรเจกต์').trim()}`, `การลงมือทำ: ${String(exp.action || 'สิ่งที่คุณทำเอง').trim()}`, `ผลลัพธ์: ${resultText}`],
    },
    {
      category: 'Technical',
      questionEn: `Which technical skills are strongest for this ${targetRole} role, and how have you used them?`,
      questionTh: `ทักษะเทคนิคใดของคุณแข็งแรงที่สุดสำหรับตำแหน่ง ${targetRole} และคุณเคยใช้มันอย่างไร?`,
      angleEn: `Name the skill, explain how you used it, and include a concrete result or learning.`,
      angleTh: 'ระบุทักษะ อธิบายวิธีใช้จริง และปิดด้วยผลลัพธ์หรือบทเรียนที่ชัดเจน',
      pointsEn: [`Highlight: ${skillText}`, `Explain a real implementation decision`, `Mention trade-offs, quality, or performance`],
      pointsTh: [`เน้นทักษะ: ${skillText}`, 'เล่าการตัดสินใจตอนลงมือทำจริง', 'พูดถึง trade-off คุณภาพ หรือ performance'],
    },
    {
      category: 'Situational',
      questionEn: `If you joined this team and had to learn a new codebase quickly, how would you approach it?`,
      questionTh: 'ถ้าคุณเข้าทีมใหม่และต้องเรียนรู้ codebase ให้เร็ว คุณจะเริ่มอย่างไร?',
      angleEn: `Show a practical onboarding plan: understand context, ship a small improvement, and ask focused questions.`,
      angleTh: 'แสดงแผน onboarding ที่ทำได้จริง: เข้าใจบริบท ส่งงานเล็ก ๆ และถามคำถามที่ตรงจุด',
      pointsEn: ['Read product and technical context first', 'Trace one user flow end to end', 'Communicate assumptions and progress early'],
      pointsTh: ['อ่านบริบท product และ technical ก่อน', 'ไล่ user flow หนึ่งเส้นทางตั้งแต่ต้นจนจบ', 'สื่อสาร assumption และความคืบหน้าให้เร็ว'],
    },
    {
      category: 'Behavioral',
      questionEn: `Describe a time you received feedback or hit a blocker. How did you respond?`,
      questionTh: 'เล่าครั้งที่คุณได้รับ feedback หรือเจอ blocker คุณรับมืออย่างไร?',
      angleEn: `Emphasize ownership, learning, and a concrete change in your working style.`,
      angleTh: 'เน้นความรับผิดชอบ สิ่งที่เรียนรู้ และสิ่งที่ปรับในวิธีทำงานจริง',
      pointsEn: ['State the blocker briefly', 'Explain what you changed', 'Share the improved outcome'],
      pointsTh: ['บอก blocker แบบกระชับ', 'อธิบายว่าคุณปรับอะไร', 'เล่าผลลัพธ์หลังปรับ'],
    },
    {
      category: 'Motivation',
      questionEn: `What would you like to improve in your first 90 days as a ${targetRole}?`,
      questionTh: `ใน 90 วันแรกของตำแหน่ง ${targetRole} คุณอยากพัฒนาอะไร?`,
      angleEn: `Balance confidence with growth mindset and connect your learning plan to team impact.`,
      angleTh: 'บาลานซ์ความมั่นใจกับ growth mindset และโยงแผนเรียนรู้กับ impact ต่อทีม',
      pointsEn: ['Pick one technical growth area', 'Pick one collaboration habit', 'Tie both to measurable impact'],
      pointsTh: ['เลือกทักษะเทคนิคที่อยากพัฒนา 1 เรื่อง', 'เลือกนิสัยการทำงานร่วมกับทีม 1 เรื่อง', 'โยงทั้งสองกับ impact ที่วัดได้'],
    },
  ];

  const used = new Set();
  const selectedTemplates = Array.from({ length: questionCount }, (_, index) => {
    const preferred = categoryMix[index];
    const preferredIndex = templates.findIndex((item, templateIndex) => item.category === preferred && !used.has(templateIndex));
    const fallbackIndex = preferredIndex >= 0
      ? preferredIndex
      : templates.findIndex((_, templateIndex) => !used.has(templateIndex));
    const templateIndex = fallbackIndex >= 0 ? fallbackIndex : index % templates.length;
    used.add(templateIndex);
    return templates[templateIndex];
  });

  return selectedTemplates.map((item, index) => sanitizePrepQuestion({
    id: index + 1,
    questionTh: item.questionTh || item.questionEn,
    questionEn: item.questionEn,
    category: item.category,
    yourAngleTh: item.angleTh || item.angleEn,
    yourAngleEn: item.angleEn,
    keyPointsTh: item.pointsTh || item.pointsEn,
    keyPointsEn: item.pointsEn,
    sourceExperience: sourceEn || 'Resume experience',
    whyLikelyAsked: item.category === 'Technical'
      ? `Interviewers may ask this to check whether your ${skillText} knowledge has enough depth for ${targetRole}, including practical trade-offs.`
      : `Interviewers may ask this to see how your resume evidence connects to ${targetRole}${company ? ` at ${company}` : ''}.`,
  }, index, {
    company,
    language: context.language,
    fallbackCategory: item.category,
  }));
}

async function generateInterviewPrep(experiences, context = {}) {
  const targetRole = String(context.targetRole || '').trim();
  const company = String(context.companyName || context.company || '').trim();
  try {
    if (!targetRole) throw new Error('targetRole is required');

    const questionCount = Math.min(Math.max(parseInt(context.questionCount) || 6, 3), 10);
    const toneInstruction = getToneInstruction(context.tone || 'professional');
    const questionFocus = normalizePrepFocus(context.questionFocus);
    const careerLevel = normalizeCareerLevel(context.careerLevel || context.tone || 'entry');
    const language = normalizePrepLanguage(context.language || 'th');
    const resumeContext = String(context.resumeContext || '').trim().slice(0, 7000);
    const companyContext = String(context.companyContext || context.jobDescription || context.jd || '').trim().slice(0, 5000);
    const categoryMix = defaultQuestionMix(questionFocus, questionCount);
    const focusInstruction = {
      balanced: 'Include Motivation, Behavioral, Technical, and Situational questions across resume evidence, target role, company/role fit, and technical depth.',
      'resume-heavy': 'Prioritize resume_based and hybrid Behavioral questions that use concrete projects, internships, coursework, club activities, personal projects, or achievements.',
      'company-heavy': 'Prioritize company_based and Motivation/company-fit questions. Use only the provided company name/context; do not invent verified company facts.',
      'technical-heavy': 'Prioritize Technical questions with role-specific keywords, implementation depth, and trade-off expectations.',
    }[questionFocus] || 'Balanced mix across resume evidence, target role, company motivation, and technical fit.';
    const overallSkills = Array.isArray(context.overallSkills) ? context.overallSkills.filter(Boolean) : [];

    // Build experience snapshot for the prompt
    const expList = (Array.isArray(experiences) ? experiences : [])
      .filter(e => e && (e.situation || e.action || e.result))
      .map((e, idx) => [
        `[Experience ${idx + 1}]`,
        e.title       ? `Title: ${e.title}`             : '',
        e.organization? `Organization: ${e.organization}`: '',
        e.role        ? `Role: ${e.role}`                : '',
        (e.startDate || e.endDate) ? `Period: ${e.startDate || '?'} – ${e.endDate || 'Present'}` : '',
        e.situation   ? `Situation: ${e.situation}`      : '',
        e.action      ? `Action: ${e.action}`            : '',
        e.result      ? `Result: ${e.result}`            : '',
        Array.isArray(e.skills) && e.skills.length ? `Skills: ${e.skills.join(', ')}` : '',
      ].filter(Boolean).join('\n'))
      .join('\n\n');

    const skillsLine = overallSkills.length ? `Overall Skills: ${overallSkills.join(', ')}` : '';
    const companyLine = company ? `Target Company: ${company}` : '';
    const companyContextLine = companyContext
      ? `Provided Company/JD Context (source of truth):\n${companyContext}`
      : 'Provided Company/JD Context: none. If only a company name is available, use general role/company alignment language and do not claim verified facts.';

    const prompt = `You are an expert career coach and interview strategist.

Generate exactly ${questionCount} interview questions that a candidate applying for "${targetRole}"${company ? ` at "${company}"` : ''} would likely face. For each question, provide a personalized answer guideline based on the candidate's actual resume experiences below.

Candidate Profile:
Target Role: ${targetRole}
${companyLine}
${skillsLine}
Question Focus: ${focusInstruction}

Resume Experiences:
${expList || '(No experience entries provided)'}

Requirements for each question:
1. Cover a mix of: Behavioral (STAR-format), Situational, Technical fit, Culture/motivation
2. For each question, generate BOTH Thai and English translations of the question, answer guidelines ("yourAngle"), key points to highlight ("keyPoints"), and source experience reference.
3. "questionTh" and "questionEn" — the question in Thai and English.
4. "yourAngleTh" and "yourAngleEn" — how to answer/frame it in Thai and English (1-2 sentences).
5. "keyPointsTh" and "keyPointsEn" — 2-4 concrete achievements/metrics in Thai and English.
6. "sourceExperienceTh" and "sourceExperienceEn" — the source experience title + organization in Thai and English (e.g., "Product Designer @ TechVision Inc." / "นักออกแบบผลิตภัณฑ์ @ บริษัท เทควิดเจ็ตส์ จำกัด").
7. "category" — one of: Behavioral | Situational | Technical | Motivation
8. Tone: ${toneInstruction}
9. Return ONLY a valid JSON array — no markdown fences, no preamble, no trailing text

Output format (array of ${questionCount} objects):
[
  {
    "questionTh": "...",
    "questionEn": "...",
    "category": "Behavioral",
    "yourAngleTh": "...",
    "yourAngleEn": "...",
    "keyPointsTh": ["...", "..."],
    "keyPointsEn": ["...", "..."],
    "sourceExperienceTh": "...",
    "sourceExperienceEn": "..."
  }
]`;

    const structuredPrompt = `You are an expert career coach and interview strategist.

Generate exactly ${questionCount} interview preparation questions for a candidate applying for "${targetRole}"${company ? ` at "${company}"` : ''}.
The questions must combine resume context, target role, selected company context, career level, and question focus.

Return JSON only. No markdown. No explanation outside JSON.

Candidate Profile:
Target Role: ${targetRole}
${companyLine}
Career Level: ${careerLevel}
Preferred Language: ${language}
${skillsLine}
Question Focus: ${questionFocus} - ${focusInstruction}
Required Category Order: ${categoryMix.join(' -> ')}

Resume Experiences:
${expList || '(No experience entries provided)'}

Resume Context Snapshot:
${resumeContext || '(No resumeContext string provided; use the structured resume experiences above.)'}

${companyContextLine}

Generation rules:
1. Do not invent specific verified facts about the company.
2. If only companyName is available, use general role/company alignment language.
3. If companyContext or JD is provided, use it as the source of truth.
4. For entry-level candidates, allow university projects, coursework, internships, club activities, and personal projects as valid evidence.
5. Each question must have a clear whyLikelyAsked reason.
6. Each question must include a practical yourAngle based on the resume.
7. Technical questions must include role keywords and trade-off/depth expectations.
8. Behavioral questions must encourage this 4-part answer structure in Thai: บริบท / หน้าที่ / สิ่งที่ทำ / ผลลัพธ์.
9. Motivation questions must test role understanding and company fit.
10. Situational questions must test problem solving, ownership, and learning behavior.
11. Strategic questions should appear only when appropriate, usually as the final question. If a Strategic question appears, set strategicQuestionEligible to true.
12. Tone: ${toneInstruction}

Allowed mappings:
- Motivation -> questionMode "company_understanding", evaluationMode "motivation_fit"
- Behavioral -> questionMode "behavioral_experience", evaluationMode "star_impact"
- Technical -> questionMode "technical", evaluationMode "keyword_depth"
- Situational -> questionMode "growth_mindset", evaluationMode "mindset_signal"
- Strategic -> questionMode "company_understanding", evaluationMode "motivation_fit"

Allowed sourceType values:
- "resume_based" when primarily from resume evidence
- "role_based" when primarily from target role requirements
- "company_based" when primarily from selected company/role context
- "hybrid" when it combines resume evidence with role/company context

Output format (array of ${questionCount} objects):
[
  {
    "id": 1,
    "question": "...",
    "questionTh": "...",
    "questionEn": "...",
    "category": "Motivation | Behavioral | Technical | Situational | Strategic",
    "questionMode": "technical | behavioral_experience | growth_mindset | company_understanding",
    "evaluationMode": "keyword_depth | star_impact | mindset_signal | motivation_fit",
    "sourceType": "resume_based | role_based | company_based | hybrid",
    "questionSourceLabel": "Resume-based | Company-aware | Role Technical | Hybrid",
    "whyLikelyAsked": "...",
    "yourAngle": "...",
    "yourAngleTh": "...",
    "yourAngleEn": "...",
    "keyPoints": ["...", "..."],
    "keyPointsTh": ["...", "..."],
    "keyPointsEn": ["...", "..."],
    "sourceExperience": "...",
    "sourceExperienceTh": "...",
    "sourceExperienceEn": "...",
    "expectedSignals": ["...", "..."],
    "strategicQuestionEligible": false
  }
]`;

    const raw = await runPrompt(structuredPrompt, {
      temperature: 0.65,
      maxOutputTokens: Math.max(1800, questionCount * 520),
    });

    // Extract JSON array from response
    const startIdx = raw.indexOf('[');
    const endIdx = raw.lastIndexOf(']');
    if (startIdx === -1 || endIdx <= startIdx) {
      throw new Error('AI returned malformed response — no JSON array found');
    }

    let questions;
    try {
      questions = JSON.parse(raw.slice(startIdx, endIdx + 1));
    } catch (parseErr) {
      throw new Error(`Failed to parse AI response as JSON: ${parseErr.message}`);
    }

    if (!Array.isArray(questions) || questions.length === 0) {
      throw new Error('AI returned empty questions array');
    }

    // Sanitize each question entry. The model is instructed to return all fields,
    // but defaults keep history/session creation stable if one field is missing.
    const sanitized = questions
      .map((q, i) => sanitizePrepQuestion(q, i, {
        company,
        language,
        fallbackCategory: categoryMix[i] || 'Behavioral',
      }))
      .filter(q => q.questionTh || q.questionEn)
      .slice(0, questionCount);

    return {
      targetRole,
      company,
      questions: sanitized,
    };
  } catch (error) {
    console.error('Error generating interview prep:', error);
    if (!targetRole) throw error;
    const fallbackQuestions = buildFallbackInterviewPrepQuestions(experiences, context);
    return {
      targetRole,
      company,
      questions: fallbackQuestions,
      fallback: true,
      warning: error.message || 'AI interview prep fallback was used',
    };
  }
}

// ─── Resume Section Rewriter ────────────────────────────────────────────────

const SECTION_GUIDES = {
  experience: 'Use strong action verbs, quantify impact with numbers/percentages where possible, and highlight relevant technologies and team scope.',
  summary: 'Write a 2-3 sentence professional summary that positions the candidate clearly for the target role. Keep it ATS-friendly.',
  skills: 'List skills clearly and concisely. Prioritise skills most relevant to the target role. Group by category if appropriate.',
  projects: 'Describe what was built, the technologies used, your specific contribution, and measurable impact or outcomes.'
};

async function rewriteResumeSection({ sectionType, currentContent, targetRole, missingSkills = [], matchedSkills = [] }) {
  const guide = SECTION_GUIDES[sectionType] || SECTION_GUIDES.experience;

  const prompt = `You are an expert resume writer. Rewrite the resume "${sectionType}" section below so it better targets the given role.

Target Role: ${targetRole}
Skills already matched (keep and reinforce these): ${matchedSkills.slice(0, 6).join(', ') || 'none'}
Skills currently missing (weave in only if genuinely applicable from the existing content — never invent): ${missingSkills.slice(0, 6).join(', ') || 'none'}

Writing guide for this section: ${guide}

STRICT RULES:
1. Keep all factual content — never add experience, skills, or achievements that are not in the original.
2. Use professional, ATS-friendly English only.
3. Strengthen action verbs and make impact more concrete where possible.
4. Address missing skills ONLY if they can be naturally inferred from the existing content.
5. Return ONLY a valid JSON object — no markdown, no extra text.
6. JSON shape: { "rewritten": "<improved text>", "changes": ["<change 1>", "<change 2>", "<change 3>"] }
7. "changes" must be 2–4 short bullet points that explain exactly what was improved.

Original ${sectionType} content:
${currentContent}`;

  const raw = await runPrompt(prompt, { temperature: 0.45, maxOutputTokens: 1800, timeoutMs: 25000 });

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('AI response did not contain valid JSON');

  let parsed;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    throw new Error('Failed to parse AI JSON response');
  }

  const rewritten = await forceEnglishOnly(String(parsed.rewritten || '').trim(), `Target role: ${targetRole}`, 'resume section');

  return {
    rewritten,
    changes: Array.isArray(parsed.changes) ? parsed.changes.map(String).slice(0, 4) : []
  };
}

/**
 * Validate a single experience entry against the STAR model using AI.
 * Returns a quality score 0–1, per-field scores, and brief feedback.
 *
 * @param {Object} entry - { situation, task, action, result, type }
 *   All text fields may contain Thai or English — they will be evaluated as-is.
 * @returns {Promise<{ starScore: number, fieldScores: { s: number, t: number, a: number, r: number }, feedback: string }>}
 */
async function validateStarEntry(entry) {
  const { situation = '', task = '', action = '', result = '', type = '' } = entry || {};

  // Build a combined text block so the model understands the full entry
  const combined = [
    situation && `Situation: ${situation}`,
    task      && `Task: ${task}`,
    action    && `Action: ${action}`,
    result    && `Result: ${result}`,
  ].filter(Boolean).join('\n');

  if (!combined.trim()) {
    return { starScore: 0, fieldScores: { s: 0, t: 0, a: 0, r: 0 }, feedback: 'No content provided.' };
  }

  const prompt = `You are an expert resume reviewer evaluating how well a work experience entry follows the STAR framework (Situation, Task, Action, Result) for a "${type || 'work'}" experience on a resume.

Evaluate the following STAR experience entry and return ONLY a JSON object with no markdown, no code fences, no extra text.

STAR Entry:
${combined}

Scoring rules:
- Each STAR field (s, t, a, r) is scored 0.0–1.0 based on: clarity, specificity, professional language, quantified impact (where applicable), and ATS-friendliness.
- "s" (Situation): clear context and relevance
- "t" (Task): clear responsibility or challenge stated
- "a" (Action): specific steps the candidate took (use of strong action verbs, own contribution)
- "r" (Result): measurable outcome, impact, or learning
- "starScore": weighted average — Action and Result are weighted more (35% each), Situation and Task 15% each.
- If a field is missing or empty, score it 0.

Return this exact JSON shape:
{
  "starScore": <number 0.0–1.0, 2 decimal places>,
  "fieldScores": {
    "s": <number 0.0–1.0>,
    "t": <number 0.0–1.0>,
    "a": <number 0.0–1.0>,
    "r": <number 0.0–1.0>
  },
  "feedback": "<one concise English sentence (max 20 words) on the single most impactful improvement>"
}`;

  const raw = await runPrompt(prompt, {
    temperature: 0.1,
    maxOutputTokens: 300,
  });

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('AI STAR validation response did not contain valid JSON');

  let parsed;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    throw new Error('Failed to parse AI STAR validation JSON');
  }

  const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));

  const fieldScores = {
    s: clamp(parsed.fieldScores?.s),
    t: clamp(parsed.fieldScores?.t),
    a: clamp(parsed.fieldScores?.a),
    r: clamp(parsed.fieldScores?.r),
  };

  // Re-compute weighted starScore on our side to ensure consistency
  const starScore = Math.round(
    (fieldScores.s * 0.15 + fieldScores.t * 0.15 + fieldScores.a * 0.35 + fieldScores.r * 0.35) * 100
  ) / 100;

  return {
    starScore,
    fieldScores,
    feedback: String(parsed.feedback || '').trim().slice(0, 200),
  };
}

/**
 * Validate a professional summary for quality using AI.
 * Evaluates: clarity, ATS-friendliness, professional tone, length appropriateness,
 * and whether it effectively positions the candidate for their target role.
 *
 * @param {Object} params - { summary, role, skills }
 * @returns {Promise<{ qualityScore: number, dimensionScores: { clarity, relevance, professionalism, impact }, feedback: string }>}
 */
async function validateSummary({ summary = '', role = '', goal = '', skills = [] } = {}) {
  const text = String(summary || '').trim();
  if (!text) {
    return {
      qualityScore: 0,
      dimensionScores: { clarity: 0, relevance: 0, professionalism: 0, impact: 0 },
      feedback: 'Summary is empty.',
    };
  }

  const skillsText = Array.isArray(skills) && skills.length > 0
    ? skills.slice(0, 10).join(', ')
    : 'not specified';

  const prompt = `You are an expert resume reviewer. Evaluate the following professional summary for a "${role || 'general'}" role and return ONLY a JSON object with no markdown, no code fences, no extra text.

Professional Summary:
"""
${text.slice(0, 1500)}
"""

Target Role: ${role || 'not specified'}
Career Goal: ${goal || 'not specified'}
Key Skills: ${skillsText}

Evaluation dimensions (each scored 0.0–1.0):
- "clarity": Is the summary clear, concise, and easy to read? Avoid jargon overload or vague phrases.
- "relevance": Does the summary align with the target role and highlight relevant skills/experience?
- "professionalism": Is the tone professional and ATS-friendly? Strong action verbs, no first-person "I" overuse, correct grammar.
- "impact": Does the summary convey measurable value or differentiation? Does it make the candidate memorable?

"qualityScore" = weighted average: clarity(25%) + relevance(30%) + professionalism(25%) + impact(20%).

Return this exact JSON shape:
{
  "qualityScore": <number 0.0–1.0, 2 decimal places>,
  "dimensionScores": {
    "clarity":         <number 0.0–1.0>,
    "relevance":       <number 0.0–1.0>,
    "professionalism": <number 0.0–1.0>,
    "impact":          <number 0.0–1.0>
  },
  "feedback": "<one concise English sentence (max 20 words) on the single most impactful improvement>"
}`;

  const raw = await runPrompt(prompt, {
    temperature: 0.1,
    maxOutputTokens: 300,
  });

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('AI summary validation response did not contain valid JSON');

  let parsed;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    throw new Error('Failed to parse AI summary validation JSON');
  }

  const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));

  const dim = {
    clarity:         clamp(parsed.dimensionScores?.clarity),
    relevance:       clamp(parsed.dimensionScores?.relevance),
    professionalism: clamp(parsed.dimensionScores?.professionalism),
    impact:          clamp(parsed.dimensionScores?.impact),
  };

  // Re-compute weighted qualityScore client-side for consistency
  const qualityScore = Math.round(
    (dim.clarity * 0.25 + dim.relevance * 0.30 + dim.professionalism * 0.25 + dim.impact * 0.20) * 100
  ) / 100;

  return {
    qualityScore,
    dimensionScores: dim,
    feedback: String(parsed.feedback || '').trim().slice(0, 200),
  };
}

async function analyzeResume(resumeText, jobTitle = '') {
  try {
    const jobTitlePrompt = jobTitle ? `สำหรับตำแหน่ง: ${jobTitle}\n` : '';
    const prompt = `คุณเป็นผู้เชี่ยวชาญด้านการประเมินเรซูเม่ วิเคราะห์เรซูเม่นี้และให้คำแนะนำในการปรับปรุง:
${jobTitlePrompt}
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
    return extractJsonFromResponse(text);
  } catch (error) {
    console.error('Error analyzing resume:', error);
    throw new Error('ไม่สามารถวิเคราะห์เรซูเม่ได้');
  }
}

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
    return extractJsonFromResponse(text);
  } catch (error) {
    console.error('Error generating suggestions:', error);
    throw new Error('ไม่สามารถสร้างคำแนะนำได้');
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

function analyzeResumeLocal(resumeText) {
  const cleaned = String(resumeText || '').replace(/\s+/g, ' ').trim();
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  
  const emails = Array.from(new Set((cleaned.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map(e => e.toLowerCase())));
  const phones = Array.from(new Set((cleaned.match(/(?:\+?\d[\d\s\-()]{7,}\d)/g) || [])));
  
  const lines = resumeText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  
  const skillsList = [];
  const experienceLines = [];
  const projectLines = [];
  const educationLines = [];
  
  let currentSection = '';
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.includes('skill')) {
      currentSection = 'skills';
      continue;
    } else if (lower.includes('experience') || lower.includes('work history') || lower.includes('employment')) {
      currentSection = 'experience';
      continue;
    } else if (lower.includes('project')) {
      currentSection = 'projects';
      continue;
    } else if (lower.includes('education') || lower.includes('university') || lower.includes('academic')) {
      currentSection = 'education';
      continue;
    }
    
    if (currentSection === 'skills') {
      skillsList.push(...line.split(/[,|/]/).map(s => s.trim()).filter(Boolean));
    } else if (currentSection === 'experience') {
      experienceLines.push(line);
    } else if (currentSection === 'projects') {
      projectLines.push(line);
    } else if (currentSection === 'education') {
      educationLines.push(line);
    }
  }

  const resumeData = {
    skills: skillsList.length ? skillsList : ['General skills'],
    experience: experienceLines.slice(0, 10),
    projects: projectLines.slice(0, 8),
    education: educationLines.slice(0, 5)
  };

  const resumeDetails = {
    detectedLanguage: /[\u0E00-\u0E7F]/.test(resumeText) ? 'th' : 'en',
    textStats: {
      lineCount: lines.length,
      wordCount,
      charCount: resumeText.length
    },
    contact: { emails, phones },
    cleanedPreview: cleaned.slice(0, 600)
  };

  const strengths = [];
  const weaknesses = [];
  const suggestions = [];

  if (emails.length && phones.length) {
    strengths.push('มีข้อมูลติดต่อครบถ้วน (อีเมลและเบอร์โทรศัพท์)');
  } else {
    weaknesses.push('ขาดข้อมูลติดต่อที่จำเป็น (อีเมลหรือเบอร์โทรศัพท์)');
    suggestions.push('เพิ่มข้อมูลติดต่อที่ชัดเจน เช่น เบอร์โทรศัพท์และอีเมลระดับมืออาชีพ');
  }

  if (skillsList.length >= 5) {
    strengths.push('มีการระบุทักษะความสามารถชัดเจน');
  } else {
    weaknesses.push('ส่วนทักษะมีข้อมูลค่อนข้างน้อย');
    suggestions.push('เพิ่มทักษะความสามารถหลักและเครื่องมือที่เชี่ยวชาญให้ครอบคลุมตำแหน่งงานมากขึ้น');
  }

  if (experienceLines.length >= 3) {
    strengths.push('มีรายละเอียดประวัติการทำงานเพียงพอ');
  } else {
    weaknesses.push('ประวัติการทำงานมีข้อมูลค่อนข้างน้อย');
    suggestions.push('อธิบายรายละเอียดบทบาทหน้าที่และผลงานที่เคยทำในอดีตเพิ่มเติม');
  }

  return {
    success: true,
    strengths: strengths.length ? strengths : ['มีโครงสร้างพื้นฐานเรซูเม่ที่ดี'],
    weaknesses: weaknesses.length ? weaknesses : ['ไม่พบจุดอ่อนที่เด่นชัดจากการตรวจสอบเบื้องต้น'],
    suggestions: suggestions.length ? suggestions : ['ปรับปรุงรูปแบบและฟอนต์ให้อ่านง่ายขึ้น'],
    overallScore: 5,
    summary: 'ผลการวิเคราะห์เบื้องต้นด้วยระบบคัดกรองอัตโนมัติ (Heuristic Local Analysis)',
    resumeDetails,
    resumeData
  };
}

module.exports = {
  generateProfessionalSummary,
  improveProfessionalSummary,
  generateSkillsForExperience,
  improveExperienceDescription,
  suggestCertifications,
  suggestLanguages,
  suggestAdditionalInfoSection,
  improveAchievementDescription,
  generateInterviewPrep,
  rewriteResumeSection,
  validateStarEntry,
  validateSummary,
  analyzeResume,
  generateResumeSuggestions,
  extractResumeStructure,
  generateGapSummary,
  analyzeResumeLocal,
};
