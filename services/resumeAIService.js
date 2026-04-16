const { GoogleGenerativeAI } = require('@google/generative-ai');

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

async function runPrompt(prompt, options = {}) {
  const result = await withTimeout(
    model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: options.temperature ?? 0.7,
        topP: 0.9,
        maxOutputTokens: options.maxOutputTokens ?? 1000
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

async function normalizeSummaryLength(summaryText, contextPrompt) {
  const words = countWords(summaryText);
  const englishOnly = await forceEnglishOnly(summaryText, contextPrompt, 'professional summary');
  if (words >= 300 && words <= 450 && !containsThai(englishOnly)) {
    return englishOnly.trim();
  }

  const rewritePrompt = `Rewrite the following professional summary to be between 300 and 450 words.

Rules:
1. Keep all factual meaning and career context.
2. Keep professional tone and ATS-friendly wording.
3. Do not add bullet points or labels.
4. Return plain paragraph text only.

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
    const { role, yearsOfExperience = 'Not specified', skills = [], education = '' } = context;

    if (!role || role.trim() === '') {
      throw new Error('Role is required to generate professional summary');
    }

    const skillsText = Array.isArray(skills) && skills.length > 0 ? skills.join(', ') : 'General technical skills';

    const prompt = `You are a professional resume writer. Generate a compelling professional summary for a ${role} professional.

Context:
- Position: ${role}
- Experience Level: ${yearsOfExperience}
- Key Skills: ${skillsText}
- Education: ${education || 'Not provided'}

Requirements:
1. Professional and concise, but in paragraph style with strong transitions
2. Highlight unique value proposition
3. Action-oriented language
4. Suitable for ATS (Applicant Tracking System)
5. Must be between 300 and 450 words

Generate ONLY the summary text, no labels or extra formatting.`;

    const summary = await runPrompt(prompt, {
      temperature: 0.7,
      maxOutputTokens: 1200
    });

    const normalizedSummary = await normalizeSummaryLength(summary, `Role: ${role}\nExperience: ${yearsOfExperience}\nSkills: ${skillsText}\nEducation: ${education || 'Not provided'}`);
    return forceEnglishOnly(normalizedSummary, `Role: ${role}\nExperience: ${yearsOfExperience}\nSkills: ${skillsText}\nEducation: ${education || 'Not provided'}`, 'professional summary');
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

    const prompt = `You are a professional resume writer. Improve this professional summary to be more impactful and attractive to recruiters.

Current Summary:
"${existingSummary}"

Improvements to make:
1. Use strong action verbs
2. Make it more specific and quantifiable
3. Highlight unique value and achievements
4. Keep it between 300 and 450 words
5. Ensure it's ATS-friendly

Provide ONLY the improved summary text, no explanations.`;

    const improvedSummary = await runPrompt(prompt, {
      temperature: 0.6,
      maxOutputTokens: 1200
    });

    const normalizedSummary = await normalizeSummaryLength(improvedSummary, `Role: ${context.role || 'Not provided'}\nSkills: ${(context.skills || []).join(', ') || 'Not provided'}`);
    return forceEnglishOnly(normalizedSummary, `Role: ${context.role || 'Not provided'}\nSkills: ${(context.skills || []).join(', ') || 'Not provided'}`, 'professional summary');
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

/**
 * Improve experience description using STAR method
 * @param {Object} experience - { situation, action, result }
 * @returns {Promise<Object>} { improvedSituation, improvedAction, improvedResult }
 */
async function improveExperienceDescription(experience, context = {}) {
  try {
    const { situation = '', action = '', result = '' } = experience;
    const profession = String(context.profession || '').trim();
    const experienceType = String(context.experienceType || '').trim();

    const prompt = `You are a professional resume writer. Improve this experience description using the STAR method (Situation, Action, Result).

Current:
- Situation: ${situation || 'Not provided'}
- Action: ${action || 'Not provided'}
- Result: ${result || 'Not provided'}
${profession ? `- Target Job Role: ${profession}` : ''}
${experienceType ? `- Experience Category: ${experienceType}` : ''}

Requirements:
1. Use action verbs and quantifiable results
2. Make it concise and impactful
3. Keep each part 1-2 sentences max
4. Align wording with the target job role if provided
5. If the input contains Thai, translate it into natural professional English before improving it
6. Return the final answer in English only
7. Format as JSON object with keys: situation, action, result

Example format:
{"situation": "...", "action": "...", "result": "..."}`;

    const response = await runPrompt(prompt, {
      temperature: 0.6,
      maxOutputTokens: 500
    });

    try {
      const match = response.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed && typeof parsed === 'object') {
          return {
            situation: await forceEnglishOnly(parsed.situation || situation, `Target Role: ${profession || 'Not provided'}\nCategory: ${experienceType || 'Not provided'}`, 'STAR situation'),
            action: await forceEnglishOnly(parsed.action || action, `Target Role: ${profession || 'Not provided'}\nCategory: ${experienceType || 'Not provided'}`, 'STAR action'),
            result: await forceEnglishOnly(parsed.result || result, `Target Role: ${profession || 'Not provided'}\nCategory: ${experienceType || 'Not provided'}`, 'STAR result'),
          };
        }
      }
    } catch (parseErr) {
      console.warn('Could not parse STAR response');
    }

    const sanitizeText = (value) => String(value || '').trim();
    return {
      situation: await forceEnglishOnly(sanitizeText(situation), `Target Role: ${profession || 'Not provided'}\nCategory: ${experienceType || 'Not provided'}`, 'STAR situation'),
      action: await forceEnglishOnly(sanitizeText(action), `Target Role: ${profession || 'Not provided'}\nCategory: ${experienceType || 'Not provided'}`, 'STAR action'),
      result: await forceEnglishOnly(sanitizeText(result), `Target Role: ${profession || 'Not provided'}\nCategory: ${experienceType || 'Not provided'}`, 'STAR result'),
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

module.exports = {
  generateProfessionalSummary,
  improveProfessionalSummary,
  generateSkillsForExperience,
  improveExperienceDescription,
  suggestCertifications,
  suggestLanguages,
  improveAchievementDescription
};
