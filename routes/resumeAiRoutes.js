const express = require('express');
const router = express.Router();
const {
  generateProfessionalSummary,
  improveProfessionalSummary,
  generateSkillsForExperience,
  improveExperienceDescription,
  suggestCertifications,
  suggestLanguages,
  improveAchievementDescription
} = require('../services/resumeAIService');
const UserLog = require('../models/UserLog');
const JobDescription = require('../models/JobDescription');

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

    const { role, yearsOfExperience, skills, education } = req.body;

    if (!role) {
      return res.status(400).json({ error: 'Role is required' });
    }

    const summary = await generateProfessionalSummary({
      role,
      yearsOfExperience,
      skills,
      education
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

    const { summary, role, skills } = req.body;

    if (!summary) {
      return res.status(400).json({ error: 'Summary text is required' });
    }

    const improvedSummary = await improveProfessionalSummary(summary, { role, skills });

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

    const { experience, profession, experienceType } = req.body;

    if (!experience) {
      return res.status(400).json({ error: 'Experience data is required' });
    }

    const improvedExperience = await improveExperienceDescription(experience, {
      profession,
      experienceType,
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

module.exports = router;
