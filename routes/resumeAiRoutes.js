const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const router = express.Router();
const {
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
} = require('../services/resumeAIService');
const UserLog = require('../models/UserLog');
const JobDescription = require('../models/JobDescription');
const Resume = require('../models/Resume');
const InterviewPrepHistory = require('../models/InterviewPrepHistory');

// Middleware: Verify user is authenticated
const verifyAuth = (req, res, next) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

// Apply auth middleware to all routes
router.use(verifyAuth);

// Rate limiting helper
const requestBuckets = new Map();
const RATE_LIMIT_WINDOW_MS = 60000; // 1 minute
const RATE_LIMIT_MAX = 10; // 10 requests per minute

function checkRateLimit(req) {
  const identity = req.user.id;
  const now = Date.now();

  const existing = requestBuckets.get(identity) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  if (now > existing.resetAt) {
    existing.count = 0;
    existing.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }

  existing.count += 1;
  requestBuckets.set(identity, existing);

  return existing.count <= RATE_LIMIT_MAX;
}

// Helper: Create audit log
async function logAiUsage(userId, action, metadata = {}) {
  try {
    await UserLog.create({
      userId: userId || null,
      action: `resume_ai_${action}`,
      aiTokensUsed: 0,
      metadata
    });
  } catch (error) {
    console.error('Error logging AI usage:', error);
  }
}

function buildResumeFingerprint(experiences = [], overallSkills = []) {
  const payload = {
    experiences: (Array.isArray(experiences) ? experiences : []).map((experience) => ({
      title: String(experience?.title || '').trim(),
      organization: String(experience?.organization || '').trim(),
      role: String(experience?.role || '').trim(),
      startDate: String(experience?.startDate || '').trim(),
      endDate: String(experience?.endDate || '').trim(),
      situation: String(experience?.situation || '').trim(),
      action: String(experience?.action || '').trim(),
      result: String(experience?.result || '').trim(),
      skills: Array.isArray(experience?.skills) ? experience.skills.map((skill) => String(skill).trim()).filter(Boolean) : []
    })),
    overallSkills: Array.isArray(overallSkills) ? overallSkills.map((skill) => String(skill).trim()).filter(Boolean) : []
  };

  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function withRouteTimeout(promise, timeoutMs, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), timeoutMs)),
  ]);
}

function formatPrepHistory(doc) {
  return {
    id: String(doc._id),
    prepHistoryId: String(doc._id),
    resumeId: doc.resumeId ? String(doc.resumeId) : null,
    result: {
      targetRole: doc.targetRole,
      company: doc.company || '',
      questions: doc.questions || []
    },
    tone: doc.tone || 'entry',
    questionCount: doc.questionCount || (doc.questions || []).length,
    generatedAt: doc.createdAt ? new Date(doc.createdAt).getTime() : Date.now(),
    source: 'db'
  };
}

const fallbackRoleSkillMap = {
  'frontend developer': ['React', 'TypeScript', 'JavaScript', 'Next.js', 'HTML', 'CSS', 'Tailwind CSS', 'Redux', 'Accessibility'],
  'backend developer': ['Node.js', 'Express', 'REST API', 'PostgreSQL', 'MongoDB', 'Redis', 'Docker', 'AWS', 'System Design'],
  'ui/ux design': ['Figma', 'UX Design', 'UI Design', 'Design Systems', 'User Research', 'Wireframing', 'Prototyping', 'Accessibility'],
  'full-stack developer': ['React', 'TypeScript', 'Node.js', 'Express', 'REST API', 'PostgreSQL', 'MongoDB', 'Docker', 'CI/CD'],
  'devops engineer': ['Docker', 'Kubernetes', 'Terraform', 'AWS', 'CI/CD', 'Monitoring', 'Linux', 'SRE'],
  'data scientist': ['Python', 'Machine Learning', 'Statistics', 'SQL', 'Data Visualization', 'Pandas', 'Scikit-learn', 'Deep Learning'],
  'data analyst': ['SQL', 'Excel', 'Data Analysis', 'Data Visualization', 'Statistics', 'Power BI', 'Tableau', 'Python'],
  'product manager': ['Product Management', 'Roadmapping', 'Stakeholder Management', 'Agile', 'Communication', 'User Research', 'Analytics', 'A/B Testing'],
  'qa engineer': ['Testing', 'Automation', 'Bug Reporting', 'Test Planning', 'Cypress', 'Playwright', 'Jest', 'Selenium'],
  'mobile developer': ['Swift', 'Kotlin', 'React Native', 'Flutter', 'Mobile UI', 'Firebase', 'REST API'],
  'security engineer': ['Security', 'Threat Modeling', 'Incident Response', 'Risk Assessment', 'OWASP', 'IAM', 'SIEM'],
  'cloud engineer': ['AWS', 'Azure', 'GCP', 'Infrastructure as Code', 'Networking', 'Terraform', 'Kubernetes'],
  'business analyst': ['Business Analysis', 'Requirements Gathering', 'Documentation', 'Process Mapping', 'UAT', 'SQL'],
  'solution architect': ['System Design', 'Architecture', 'Cloud', 'API Design', 'Scalability', 'Security'],
  'technical writer': ['Technical Writing', 'Documentation', 'Editing', 'Research', 'Markdown', 'API Documentation'],
  'digital marketing specialist': ['Digital Marketing', 'SEO', 'Content Marketing', 'Campaign Management', 'Analytics', 'Social Media', 'Copywriting'],
};

const normalizeRole = (value) => String(value || '').trim().toLowerCase();

const getFallbackSkillsForRole = (roleTitle) => {
  const role = normalizeRole(roleTitle);
  if (!role) return [];
  if (fallbackRoleSkillMap[role]) return fallbackRoleSkillMap[role];

  if (role.includes('frontend')) return fallbackRoleSkillMap['frontend developer'];
  if (role.includes('backend')) return fallbackRoleSkillMap['backend developer'];
  if (role.includes('full-stack') || role.includes('full stack')) return fallbackRoleSkillMap['full-stack developer'];
  if (role.includes('ui') || role.includes('ux') || role.includes('design')) return fallbackRoleSkillMap['ui/ux design'];
  if (role.includes('devops') || role.includes('site reliability') || role.includes('platform')) {
    return fallbackRoleSkillMap['devops engineer'];
  }
  if (role.includes('data scientist') || role.includes('ml engineer') || role.includes('machine learning')) return fallbackRoleSkillMap['data scientist'];
  if (role.includes('data analyst') || role.includes('bi analyst')) return fallbackRoleSkillMap['data analyst'];
  if (role.includes('product manager') || role.includes('product owner')) return fallbackRoleSkillMap['product manager'];
  if (role.includes('qa') || role.includes('quality assurance') || role.includes('test automation')) return fallbackRoleSkillMap['qa engineer'];
  if (role.includes('mobile') || role.includes('ios') || role.includes('android') || role.includes('react native') || role.includes('flutter')) return fallbackRoleSkillMap['mobile developer'];
  if (role.includes('security') || role.includes('cyber')) return fallbackRoleSkillMap['security engineer'];
  if (role.includes('cloud') || role.includes('infra') || role.includes('infrastructure')) return fallbackRoleSkillMap['cloud engineer'];
  if (role.includes('business analyst') || role.includes('ba')) return fallbackRoleSkillMap['business analyst'];
  if (role.includes('solution architect') || role.includes('architect')) return fallbackRoleSkillMap['solution architect'];
  if (role.includes('technical writer') || role.includes('documentation')) return fallbackRoleSkillMap['technical writer'];
  if (role.includes('marketing') || role.includes('seo') || role.includes('growth')) return fallbackRoleSkillMap['digital marketing specialist'];

  return [];
};

function normalizeText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9+.#\s/-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function scoreJobMatch(job, roleTitle) {
  const role = normalizeText(roleTitle);
  if (!role) return 0;

  const fields = [
    normalizeText(job.jobTitle),
    normalizeText(job.description),
    normalizeText(job.industry),
    normalizeText(job.level),
    normalizeText([...(job.requiredSkills || []), ...(job.optionalSkills || [])].join(' ')),
  ].join(' ');

  const tokens = role.split(' ').filter(Boolean);
  let score = 0;

  if (fields.includes(role)) score += 10;

  tokens.forEach((token) => {
    if (token.length < 2) return;
    if (fields.includes(token)) score += 2;
  });

  if (normalizeText(job.jobTitle) === role) score += 15;
  if (normalizeText(job.industry) && role.includes(normalizeText(job.industry))) score += 3;

  return score;
}

// POST - Generate professional summary
router.post('/generate-summary', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { role, yearsOfExperience, skills, education, goal, tone, wordLimit } = req.body;

    if (!role) {
      return res.status(400).json({ error: 'Role is required' });
    }

    const summary = await generateProfessionalSummary({
      role,
      yearsOfExperience,
      skills,
      education,
      goal,
      tone: tone || 'professional',
      wordLimit: wordLimit || 'medium',
    });

    await logAiUsage(req.user.id, 'generate_summary', { role });

    res.json({
      success: true,
      summary
    });
  } catch (error) {
    console.error('Error generating summary:', error);
    res.status(500).json({ error: error.message || 'Failed to generate summary' });
  }
});

// POST - Improve professional summary
router.post('/improve-summary', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { summary, role, skills, goal, tone, wordLimit } = req.body;

    if (!summary) {
      return res.status(400).json({ error: 'Summary text is required' });
    }

    const improvedSummary = await improveProfessionalSummary(summary, {
      role,
      skills,
      goal,
      tone: tone || 'professional',
      wordLimit: wordLimit || 'medium',
    });

    await logAiUsage(req.user.id, 'improve_summary', { role });

    res.json({
      success: true,
      improvedSummary
    });
  } catch (error) {
    console.error('Error improving summary:', error);
    res.status(500).json({ error: error.message || 'Failed to improve summary' });
  }
});

// POST - Generate skills for experience
router.post('/generate-skills', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { experience, profession } = req.body;

    if (!experience) {
      return res.status(400).json({ error: 'Experience data is required' });
    }

    const skills = await generateSkillsForExperience(experience, profession);

    await logAiUsage(req.user.id, 'generate_skills', { profession });

    res.json({
      success: true,
      skills
    });
  } catch (error) {
    console.error('Error generating skills:', error);
    res.status(500).json({ error: error.message || 'Failed to generate skills' });
  }
});

// POST - Suggest role-matched skills from JobDescription data
router.post('/suggest-skills-for-role', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const roleTitle = String(req.body?.roleTitle || '').trim();
    if (!roleTitle) {
      return res.status(400).json({ error: 'Role title is required' });
    }

    const jobs = await JobDescription.find({ isActive: true })
      .select('jobId jobTitle description requiredSkills optionalSkills level industry')
      .lean();

    const sortedMatches = jobs
      .map((job) => ({
        ...job,
        matchScore: scoreJobMatch(job, roleTitle),
      }))
      .filter((job) => job.matchScore > 0)
      .sort((a, b) => b.matchScore - a.matchScore);

    const matchedJobs = sortedMatches.slice(0, 3);
    const requiredSkills = [...new Set(matchedJobs.flatMap((job) => Array.isArray(job.requiredSkills) ? job.requiredSkills : []))];
    const optionalSkills = [...new Set(matchedJobs.flatMap((job) => Array.isArray(job.optionalSkills) ? job.optionalSkills : []))];

    const fallbackSkills = getFallbackSkillsForRole(roleTitle);
    const suggestedSkills = [...new Set([...requiredSkills, ...optionalSkills, ...fallbackSkills])]
      .filter((item) => typeof item === 'string' && item.trim() !== '')
      .slice(0, 32);

    await logAiUsage(req.user.id, 'suggest_skills_for_role', {
      roleTitle,
      matchedJobTitle: matchedJobs[0]?.jobTitle || null,
      matchedJobTitles: matchedJobs.map((job) => job.jobTitle),
      suggestionCount: suggestedSkills.length,
    });

    return res.json({
      success: true,
      roleTitle,
      matchedJobTitle: matchedJobs[0]?.jobTitle || null,
      matchedJobTitles: matchedJobs.map((job) => job.jobTitle),
      requiredSkills,
      optionalSkills,
      suggestedSkills,
    });
  } catch (error) {
    console.error('Error suggesting skills for role:', error);
    return res.status(500).json({ error: error.message || 'Failed to suggest skills for role' });
  }
});

// POST - Improve experience description
router.post('/improve-experience', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { experience, profession, experienceType, tone, wordLimit, charLimit } = req.body;

    if (!experience) {
      return res.status(400).json({ error: 'Experience data is required' });
    }

    const improvedExperience = await improveExperienceDescription(experience, {
      profession,
      experienceType,
      tone: tone || 'professional',
      charLimit: charLimit ?? wordLimit ?? 'balanced',
    });

    await logAiUsage(req.user.id, 'improve_experience', { profession, experienceType });

    res.json({
      success: true,
      improvedExperience
    });
  } catch (error) {
    console.error('Error improving experience:', error);
    res.status(500).json({ error: error.message || 'Failed to improve experience' });
  }
});

// POST - Suggest certifications
router.post('/suggest-certifications', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { profession, skills, yearsOfExperience } = req.body;

    if (!profession) {
      return res.status(400).json({ error: 'Profession is required' });
    }

    const certifications = await suggestCertifications({
      profession,
      skills,
      yearsOfExperience
    });

    await logAiUsage(req.user.id, 'suggest_certifications', { profession });

    res.json({
      success: true,
      certifications
    });
  } catch (error) {
    console.error('Error suggesting certifications:', error);
    res.status(500).json({ error: error.message || 'Failed to suggest certifications' });
  }
});

// POST - Suggest languages
router.post('/suggest-languages', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { profession, location, yearsOfExperience } = req.body;

    const languages = await suggestLanguages({
      profession,
      location,
      yearsOfExperience
    });

    await logAiUsage(req.user.id, 'suggest_languages', { profession, location });

    res.json({
      success: true,
      languages
    });
  } catch (error) {
    console.error('Error suggesting languages:', error);
    res.status(500).json({ error: error.message || 'Failed to suggest languages' });
  }
});

// POST - Suggest additional info items from the full resume snapshot
router.post('/suggest-section', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { activeSection, resumeSnapshot, tone, maxItems } = req.body || {};
    const section = String(activeSection || '').trim();

    if (!section) {
      return res.status(400).json({ error: 'activeSection is required' });
    }

    const result = await suggestAdditionalInfoSection({
      activeSection: section,
      resumeSnapshot,
      tone: tone || 'professional',
      maxItems,
    });

    await logAiUsage(req.user.id, 'suggest_additional_info', {
      section,
      itemCount: Array.isArray(result.items) ? result.items.length : 0,
      fallbackUsed: Boolean(result.fallbackUsed),
    });

    return res.json(result);
  } catch (error) {
    console.error('Error suggesting additional info section:', error);
    return res.status(500).json({ error: error.message || 'Failed to suggest additional info section' });
  }
});

// POST - Improve achievement description
router.post('/improve-achievement', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { achievement, profession } = req.body;

    if (!achievement) {
      return res.status(400).json({ error: 'Achievement description is required' });
    }

    const improvedAchievement = await improveAchievementDescription(achievement, profession);

    await logAiUsage(req.user.id, 'improve_achievement', { profession });

    res.json({
      success: true,
      improvedAchievement
    });
  } catch (error) {
    console.error('Error improving achievement:', error);
    res.status(500).json({ error: error.message || 'Failed to improve achievement' });
  }
});

// GET - Autocomplete job titles from JobDescription collection
router.get('/job-titles', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();

    const jobs = await JobDescription.find({ isActive: true })
      .select('jobTitle')
      .lean();

    let titles = [...new Set(jobs.map((j) => j.jobTitle).filter(Boolean))];

    if (q) {
      titles = titles.filter((t) => t.toLowerCase().includes(q));
      // Sort: starts-with first, then contains
      titles.sort((a, b) => {
        const aStarts = a.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.toLowerCase().startsWith(q) ? 0 : 1;
        return aStarts - bStarts || a.localeCompare(b);
      });
    } else {
      titles.sort((a, b) => a.localeCompare(b));
    }

    return res.json({ success: true, titles: titles.slice(0, 15) });
  } catch (error) {
    console.error('Error fetching job titles:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch job titles' });
  }
});

// POST - Generate interview prep questions & answer guidelines
router.post('/interview-prep', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const {
      experiences,
      targetRole,
      company,
      companyName,
      tone,
      careerLevel,
      questionCount,
      questionFocus,
      overallSkills,
      resumeId,
      resumeContext,
      companyContext,
      jobDescription,
      language,
    } = req.body;
    const selectedCompany = String(companyName || company || '').trim();
    const selectedCareerLevel = String(careerLevel || tone || 'entry').trim() === 'experienced' ? 'experienced' : 'entry';

    if (!targetRole || !String(targetRole).trim()) {
      return res.status(400).json({ error: 'targetRole is required' });
    }
    if (!Array.isArray(experiences) || experiences.length === 0) {
      return res.status(400).json({ error: 'At least one experience entry is required' });
    }

    let safeResumeId = null;
    if (resumeId && mongoose.Types.ObjectId.isValid(resumeId)) {
      const resume = await Resume.findOne({ _id: resumeId, userId: req.user.id }).select('_id').lean();
      if (resume) safeResumeId = resume._id;
    }

    const normalizedExperiences = experiences.map((experience) => ({
      title: experience?.title || '',
      organization: experience?.organization || '',
      role: experience?.role || '',
      startDate: experience?.startDate || '',
      endDate: experience?.endDate || '',
      situation: experience?.situation || '',
      action: experience?.action || '',
      result: experience?.result || '',
      skills: Array.isArray(experience?.skills) ? experience.skills : [],
    }));
    const normalizedSkills = Array.isArray(overallSkills) ? overallSkills : [];

    const result = await generateInterviewPrep(normalizedExperiences, {
      targetRole,
      company: selectedCompany,
      companyName: selectedCompany,
      careerLevel: selectedCareerLevel,
      tone: selectedCareerLevel,
      questionCount: questionCount || 6,
      questionFocus: questionFocus || 'balanced',
      language: language || 'th',
      resumeContext,
      companyContext,
      jobDescription,
      overallSkills: normalizedSkills,
    });

    let history = null;
    try {
      history = await withRouteTimeout(InterviewPrepHistory.create({
        userId: req.user.id,
        resumeId: safeResumeId,
        resumeFingerprint: buildResumeFingerprint(normalizedExperiences, normalizedSkills),
        targetRole: result.targetRole,
        company: result.company || '',
        tone: selectedCareerLevel,
        questionCount: result.questions.length,
        questions: result.questions,
        source: 'generated'
      }), 8000, 'Saving interview prep history timed out');
    } catch (historyErr) {
      console.warn('Interview prep history save skipped:', historyErr.message);
    }

    logAiUsage(req.user.id, 'interview_prep', {
      targetRole,
      company: selectedCompany || null,
      questionCount: result.questions.length,
      questionFocus: questionFocus || 'balanced',
      careerLevel: selectedCareerLevel,
      language: language || 'th',
      prepHistoryId: history ? String(history._id) : null,
      resumeId: safeResumeId ? String(safeResumeId) : null,
      fallback: Boolean(result.fallback),
    }).catch((logErr) => {
      console.warn('Interview prep audit log skipped:', logErr.message);
    });

    res.json({
      success: true,
      ...result,
      prepHistoryId: history ? String(history._id) : undefined,
      resumeId: safeResumeId ? String(safeResumeId) : null,
      generatedAt: history?.createdAt || new Date(),
      source: result.fallback ? 'fallback' : 'generated',
    });
  } catch (error) {
    console.error('Error generating interview prep:', error);
    res.status(500).json({ error: error.message || 'Failed to generate interview prep' });
  }
});

// GET - List generated interview prep history for one resume or uploaded resume fingerprint
router.get('/interview-prep/history', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const query = { userId: req.user.id };

    if (req.query.resumeId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.resumeId)) {
        return res.status(400).json({ error: 'Invalid resumeId' });
      }

      const resume = await Resume.findOne({ _id: req.query.resumeId, userId: req.user.id }).select('_id').lean();
      if (!resume) return res.status(404).json({ error: 'Resume not found' });
      query.resumeId = resume._id;
    } else if (req.query.resumeFingerprint) {
      query.resumeFingerprint = String(req.query.resumeFingerprint).trim();
      query.resumeId = null;
    }

    const histories = await InterviewPrepHistory.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    res.json({ success: true, sessions: histories.map(formatPrepHistory) });
  } catch (error) {
    console.error('Error loading interview prep history:', error);
    res.status(500).json({ error: error.message || 'Failed to load interview prep history' });
  }
});

// DELETE - Hide/remove one generated prep history item owned by the current user
router.delete('/interview-prep/history/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid history id' });
    }

    const deleted = await InterviewPrepHistory.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    }).lean();

    if (!deleted) return res.status(404).json({ error: 'History item not found' });
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting interview prep history:', error);
    res.status(500).json({ error: error.message || 'Failed to delete interview prep history' });
  }
});

// POST /resume-ai/rewrite-section — AI rewrites a single resume section
router.post('/rewrite-section', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }

    const { sectionType, currentContent, targetRole, missingSkills, matchedSkills } = req.body;

    if (!sectionType || !String(sectionType).trim()) {
      return res.status(400).json({ error: 'sectionType is required' });
    }
    if (!currentContent || !String(currentContent).trim()) {
      return res.status(400).json({ error: 'currentContent is required' });
    }
    if (!targetRole || !String(targetRole).trim()) {
      return res.status(400).json({ error: 'targetRole is required' });
    }

    const validSections = ['experience', 'summary', 'skills', 'projects'];
    if (!validSections.includes(String(sectionType))) {
      return res.status(400).json({ error: `sectionType must be one of: ${validSections.join(', ')}` });
    }

    const result = await rewriteResumeSection({
      sectionType: String(sectionType),
      currentContent: String(currentContent).slice(0, 4000),
      targetRole: String(targetRole).slice(0, 120),
      missingSkills: Array.isArray(missingSkills) ? missingSkills.map(String) : [],
      matchedSkills: Array.isArray(matchedSkills) ? matchedSkills.map(String) : [],
    });

    await logAiUsage(req.user.id, 'rewrite_section', { sectionType, targetRole });

    return res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error rewriting resume section:', error);
    return res.status(500).json({ error: error.message || 'Failed to rewrite section. Please try again.' });
  }
});

// POST /resume-ai/validate-summary
// Validates a professional summary for quality using AI.
// Body: { summary, role, skills[] }
// Response: { success, data: { qualityScore, dimensionScores: { clarity, relevance, professionalism, impact }, feedback } }
router.post('/validate-summary', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a minute before trying again.' });
    }

    const { summary, role, skills, goal } = req.body || {};

    if (!String(summary || '').trim()) {
      return res.status(400).json({ error: 'summary field is required' });
    }

    const data = await validateSummary({
      summary: String(summary).slice(0, 2000),
      role:    String(role || '').slice(0, 120),
      goal:    String(goal || '').slice(0, 300),
      skills:  Array.isArray(skills) ? skills.map(String).slice(0, 20) : [],
    });

    await logAiUsage(req.user.id, 'validate_summary', { role });

    return res.json({ success: true, data });
  } catch (error) {
    console.error('Error validating summary:', error);
    return res.status(500).json({ error: error.message || 'Failed to validate summary. Please try again.' });
  }
});

// POST /resume-ai/validate-star
// Validates a single STAR experience entry and returns a quality score 0–1.
// Body: { situation, task, action, result, type }
// Response: { success, data: { starScore, fieldScores: { s, t, a, r }, feedback } }
router.post('/validate-star', async (req, res) => {
  try {
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a minute before trying again.' });
    }

    const { situation, task, action, result, type } = req.body || {};

    // At minimum, action must be present to do anything meaningful
    if (!String(action || '').trim()) {
      return res.status(400).json({ error: 'action field is required for STAR validation' });
    }

    const data = await validateStarEntry({
      situation: String(situation || '').slice(0, 1000),
      task:      String(task      || '').slice(0, 1000),
      action:    String(action    || '').slice(0, 1000),
      result:    String(result    || '').slice(0, 1000),
      type:      String(type      || '').slice(0, 100),
    });

    await logAiUsage(req.user.id, 'validate_star', { type });

    return res.json({ success: true, data });
  } catch (error) {
    console.error('Error validating STAR entry:', error);
    return res.status(500).json({ error: error.message || 'Failed to validate STAR entry. Please try again.' });
  }
});

module.exports = router;
