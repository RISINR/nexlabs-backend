const express = require('express');
const router = express.Router();
const Resume = require('../models/Resume');
const User = require('../models/User');
const mongoose = require('mongoose');
const {
  splitNameFromFullName,
  sortExperiencesByTypeAndYear,
  normalizeAdditionalEducationEntries,
} = require('../services/resumeDataUtils');

const SOCIAL_PLATFORMS = ['linkedin', 'github', 'portfolio', 'behance', 'dribbble', 'other'];
const PHOTO_FRAME_SHAPES = ['square', 'rounded', 'circle', 'none'];
const EXPERIENCE_TYPES = ['project', 'work', 'camp', 'competition'];
const EMPLOYMENT_TYPES = ['full-time', 'internship', 'part-time'];
const AWARD_TYPES = ['winner', 'runner-up', 'finalist', 'participant', 'special'];
const ACTIVITY_TYPES = ['tech-camp', 'volunteer', 'leadership', 'social-impact', 'other'];

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

const getResumeProgress = (resume) => {
  const items = [
    {
      label: 'Basic Info',
      completed: Boolean(
        resume?.basicInfo &&
        hasText(resume.basicInfo.fullName) &&
        hasText(resume.basicInfo.professionalTitle) &&
        hasText(resume.basicInfo.email) &&
        hasText(resume.basicInfo.phone)
      )
    },
    {
      label: 'Education',
      completed: Boolean(
        resume?.education &&
        hasText(resume.education.university) &&
        hasText(resume.education.major) &&
        hasText(resume.education.graduationYear) &&
        hasText(resume.education.gpax)
      )
    },
    {
      label: 'Experience',
      completed: Array.isArray(resume?.experiences) && resume.experiences.some((experience) => (
        hasText(experience?.title) &&
        hasText(experience?.organization) &&
        (hasText(experience?.startDate) || hasText(experience?.endDate) || hasText(experience?.role)) &&
        (hasText(experience?.situation) || hasText(experience?.action) || hasText(experience?.result) || (experience?.skills || []).length > 0)
      ))
    },
    {
      label: 'Professional Summary',
      completed: Boolean(
        resume?.professionalSummary &&
        hasText(resume.professionalSummary.role) &&
        hasText(resume.professionalSummary.experience) &&
        hasText(resume.professionalSummary.goal) &&
        hasText(resume.professionalSummary.description) &&
        (resume.professionalSummary.skills || []).some((skill) => hasText(skill))
      )
    },
    {
      label: 'Additional Info',
      completed: Boolean(
        (resume?.certifications || []).some((item) => hasText(item?.name) || hasText(item?.issuer) || hasText(item?.year)) ||
        (resume?.languages || []).some((item) => hasText(item?.name) || hasText(item?.level)) ||
        (resume?.awards || []).some((item) => hasText(item?.title) || hasText(item?.issuer) || hasText(item?.year)) ||
        (resume?.interests || []).some((item) => hasText(item))
      )
    }
  ];

  const completedCount = items.filter((item) => item.completed).length;
  const totalCount = items.length;
  const percentage = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return { items, completedCount, totalCount, percentage };
};

const asTrimmedString = (value) => {
  if (typeof value !== 'string') return '';
  return value.trim();
};

const sanitizeBasicInfo = (basicInfo) => {
  if (!basicInfo || typeof basicInfo !== 'object') return undefined;

  const socialProfiles = Array.isArray(basicInfo.socialProfiles)
    ? basicInfo.socialProfiles
        .map((profile) => {
          const username = asTrimmedString(profile?.username);
          if (!username) return null;

          const platform = asTrimmedString(profile?.platform);
          return {
            platform: SOCIAL_PLATFORMS.includes(platform) ? platform : 'other',
            username,
          };
        })
        .filter(Boolean)
    : [];

  const photoFrameShape = asTrimmedString(basicInfo.photoFrameShape);
  const providedFirstName = typeof basicInfo.firstName === 'string' ? basicInfo.firstName.trim() : '';
  const providedLastName = typeof basicInfo.lastName === 'string' ? basicInfo.lastName.trim() : '';
  const fallbackName = splitNameFromFullName(typeof basicInfo.fullName === 'string' ? basicInfo.fullName : '');
  const firstName = providedFirstName || fallbackName.firstName;
  const lastName = providedLastName || fallbackName.lastName;
  const fullName = `${firstName} ${lastName}`.trim();

  return {
    profilePicture: typeof basicInfo.profilePicture === 'string' ? basicInfo.profilePicture : '',
    photoFrameShape: PHOTO_FRAME_SHAPES.includes(photoFrameShape) ? photoFrameShape : 'square',
    fullName,
    firstName,
    lastName,
    professionalTitle: typeof basicInfo.professionalTitle === 'string' ? basicInfo.professionalTitle : '',
    futureGoal: typeof basicInfo.futureGoal === 'string' ? basicInfo.futureGoal : '',
    email: typeof basicInfo.email === 'string' ? basicInfo.email : '',
    phone: typeof basicInfo.phone === 'string' ? basicInfo.phone : '',
    location: typeof basicInfo.location === 'string' ? basicInfo.location : '',
    socialProfiles,
  };
};

const sanitizeExperiences = (experiences) => {
  if (!Array.isArray(experiences)) return undefined;

  const normalized = experiences.map((exp, index) => {
    const type = asTrimmedString(exp?.type);
    const id = asTrimmedString(exp?.id) || `${Date.now()}_${index}`;

    const starQualityScore = Number(exp?.starQualityScore);
    const employmentType = asTrimmedString(exp?.employmentType);
    const award = asTrimmedString(exp?.award);
    const activityType = asTrimmedString(exp?.activityType);

    return {
      id,
      type: EXPERIENCE_TYPES.includes(type) ? type : 'work',
      title: typeof exp?.title === 'string' ? exp.title : '',
      organization: typeof exp?.organization === 'string' ? exp.organization : '',
      role: typeof exp?.role === 'string' ? exp.role : '',
      startDate: typeof exp?.startDate === 'string' ? exp.startDate : '',
      endDate: typeof exp?.endDate === 'string' ? exp.endDate : '',
      situation: typeof exp?.situation === 'string' ? exp.situation : '',
      task: typeof exp?.task === 'string' ? exp.task : '',
      action: typeof exp?.action === 'string' ? exp.action : '',
      result: typeof exp?.result === 'string' ? exp.result : '',
      skills: Array.isArray(exp?.skills)
        ? exp.skills.filter((skill) => typeof skill === 'string' && skill.trim() !== '')
        : [],
      aiPolished: Boolean(exp?.aiPolished),
      ...(Number.isFinite(starQualityScore)
        ? { starQualityScore: Math.min(1, Math.max(0, starQualityScore)) }
        : {}),
      starValidatedAt: typeof exp?.starValidatedAt === 'string' ? exp.starValidatedAt : '',
      ...(EMPLOYMENT_TYPES.includes(employmentType) ? { employmentType } : {}),
      projectUrl: typeof exp?.projectUrl === 'string' ? exp.projectUrl : '',
      ...(AWARD_TYPES.includes(award) ? { award } : {}),
      ...(ACTIVITY_TYPES.includes(activityType) ? { activityType } : {}),
    };
  });

  return sortExperiencesByTypeAndYear(normalized);
};

const sanitizeSimpleObjectArray = (value, fields) => {
  if (!Array.isArray(value)) return undefined;

  return value.map((item) => {
    const sanitized = {};
    fields.forEach((field) => {
      sanitized[field] = typeof item?.[field] === 'string' ? item[field] : '';
    });
    return sanitized;
  });
};

const sanitizeResumeUpdate = (updateData) => {
  if (!updateData || typeof updateData !== 'object') return {};

  const sanitized = {};

  if (typeof updateData.selectedTemplate === 'string') sanitized.selectedTemplate = updateData.selectedTemplate;
  if (typeof updateData.templateColor === 'string') sanitized.templateColor = updateData.templateColor;
  if (typeof updateData.headingFont === 'string') sanitized.headingFont = updateData.headingFont;
  if (typeof updateData.bodyFont === 'string') sanitized.bodyFont = updateData.bodyFont;

  const basicInfo = sanitizeBasicInfo(updateData.basicInfo);
  if (basicInfo) sanitized.basicInfo = basicInfo;

  if (updateData.education && typeof updateData.education === 'object') {
    const additionalEntries = normalizeAdditionalEducationEntries(updateData.education.additionalEntries);

    sanitized.education = {
      university: typeof updateData.education.university === 'string' ? updateData.education.university : '',
      degree: typeof updateData.education.degree === 'string' ? updateData.education.degree : '',
      major: typeof updateData.education.major === 'string' ? updateData.education.major : '',
      graduationYear: typeof updateData.education.graduationYear === 'string' ? updateData.education.graduationYear : '',
      gpax: typeof updateData.education.gpax === 'string' ? updateData.education.gpax : '',
      coursework: Array.isArray(updateData.education.coursework)
        ? updateData.education.coursework.filter((item) => typeof item === 'string')
        : [],
      additionalEntries,
    };
  }

  const experiences = sanitizeExperiences(updateData.experiences);
  if (experiences) sanitized.experiences = experiences;

  if (updateData.professionalSummary && typeof updateData.professionalSummary === 'object') {
    sanitized.professionalSummary = {
      role: typeof updateData.professionalSummary.role === 'string' ? updateData.professionalSummary.role : '',
      experience: typeof updateData.professionalSummary.experience === 'string' ? updateData.professionalSummary.experience : '',
      skills: Array.isArray(updateData.professionalSummary.skills)
        ? updateData.professionalSummary.skills.filter((item) => typeof item === 'string')
        : [],
      goal: typeof updateData.professionalSummary.goal === 'string' ? updateData.professionalSummary.goal : '',
      description: typeof updateData.professionalSummary.description === 'string' ? updateData.professionalSummary.description : '',
      aiGenerated: Boolean(updateData.professionalSummary.aiGenerated),
      aiGeneratedAt: updateData.professionalSummary.aiGeneratedAt || null,
      ...(Number.isFinite(Number(updateData.professionalSummary.summaryQualityScore))
        ? { summaryQualityScore: Math.min(1, Math.max(0, Number(updateData.professionalSummary.summaryQualityScore))) }
        : {}),
      summaryValidatedAt: typeof updateData.professionalSummary.summaryValidatedAt === 'string'
        ? updateData.professionalSummary.summaryValidatedAt
        : '',
    };
  }

  const certifications = sanitizeSimpleObjectArray(updateData.certifications, ['name', 'issuer', 'year']);
  if (certifications) sanitized.certifications = certifications;

  const languages = sanitizeSimpleObjectArray(updateData.languages, ['name', 'level']);
  if (languages) sanitized.languages = languages;

  const awards = sanitizeSimpleObjectArray(updateData.awards, ['title', 'issuer', 'year']);
  if (awards) sanitized.awards = awards;

  if (Array.isArray(updateData.interests)) {
    sanitized.interests = updateData.interests
      .filter((interest) => typeof interest === 'string')
      .map((interest) => interest.trim())
      .filter(Boolean);
  }

  if (typeof updateData.status === 'string' && ['draft', 'completed'].includes(updateData.status)) {
    sanitized.status = updateData.status;
  }

  return sanitized;
};

// Middleware: Verify user is authenticated
const verifyAuth = (req, res, next) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

// Apply auth middleware to all routes
router.use(verifyAuth);

// GET - List all resumes for authenticated user
router.get('/list', async (req, res) => {
  try {
    const userId = req.user.id;
    const resumes = await Resume.find({ userId })
      .sort({ createdAt: -1 })
      .select('_id resumeName status selectedTemplate templateColor templatePreview headingFont bodyFont sectionFontSizes createdAt updatedAt basicInfo education experiences professionalSummary certifications languages awards interests');

    const resumesWithProgress = resumes.map((resume) => ({
      ...resume.toObject(),
      progressSummary: getResumeProgress(resume),
    }));
    
    res.json({ success: true, resumes: resumesWithProgress });
  } catch (error) {
    console.error('Error fetching resumes:', error);
    res.status(500).json({ error: 'Failed to fetch resumes' });
  }
});

// GET - Get single resume by ID
router.get('/:resumeId', async (req, res) => {
  try {
    const { resumeId } = req.params;
    const userId = req.user.id;

    if (!mongoose.Types.ObjectId.isValid(resumeId)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }

    const resume = await Resume.findOne({ _id: resumeId, userId });
    if (!resume) {
      return res.status(404).json({ error: 'Resume not found' });
    }

    res.json({ success: true, resume });
  } catch (error) {
    console.error('Error fetching resume:', error);
    res.status(500).json({ error: 'Failed to fetch resume' });
  }
});

// POST - Create new resume
router.post('/create', async (req, res) => {
  try {
    const userId = req.user?.id;
    const { resumeName, selectedTemplate } = req.body || {};

    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized: missing user context' });
    }

    if (!mongoose.Types.ObjectId.isValid(String(userId))) {
      return res.status(400).json({ error: 'Invalid user ID format' });
    }

    if (typeof resumeName !== 'string' || resumeName.trim() === '') {
      return res.status(400).json({ error: 'Resume name is required' });
    }

    const userExists = await User.exists({ _id: userId });
    if (!userExists) {
      return res.status(401).json({ error: 'User not found. Please login again.' });
    }

    const newResume = new Resume({
      userId,
      resumeName: resumeName.trim(),
      selectedTemplate: selectedTemplate || '',
      status: 'draft'
    });

    await newResume.save();

    res.status(201).json({
      success: true,
      message: 'Resume created successfully',
      resume: {
        _id: newResume._id,
        resumeName: newResume.resumeName,
        status: newResume.status,
        selectedTemplate: newResume.selectedTemplate,
        createdAt: newResume.createdAt
      }
    });
  } catch (error) {
    console.error('Error creating resume:', {
      message: error?.message,
      name: error?.name,
      code: error?.code,
      errors: error?.errors,
      stack: error?.stack,
    });

    const errorMessage = process.env.NODE_ENV === 'development'
      ? (error?.message || 'Failed to create resume')
      : 'Failed to create resume';

    res.status(500).json({ error: errorMessage });
  }
});

// PUT - Update entire resume or specific section
router.put('/:resumeId', async (req, res) => {
  try {
    const { resumeId } = req.params;
    const userId = req.user.id;
    const updateData = sanitizeResumeUpdate(req.body);

    if (!mongoose.Types.ObjectId.isValid(resumeId)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }

    const resume = await Resume.findOneAndUpdate(
      { _id: resumeId, userId },
      { $set: updateData },
      { new: true, runValidators: true }
    );

    if (!resume) {
      return res.status(404).json({ error: 'Resume not found' });
    }

    res.json({
      success: true,
      message: 'Resume updated successfully',
      resume
    });
  } catch (error) {
    console.error('Error updating resume:', {
      message: error?.message,
      name: error?.name,
      errors: error?.errors,
      stack: error?.stack,
    });

    if (error?.name === 'ValidationError') {
      const details = Object.values(error.errors || {}).map((item) => item.message);
      return res.status(400).json({
        error: 'Validation failed while saving resume',
        details,
      });
    }

    res.status(500).json({ error: 'Failed to update resume' });
  }
});

// PATCH - Update resume status (draft/completed)
router.patch('/:resumeId/status', async (req, res) => {
  try {
    const { resumeId } = req.params;
    const { status } = req.body;
    const userId = req.user.id;

    if (!['draft', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status. Must be draft or completed' });
    }

    if (!mongoose.Types.ObjectId.isValid(resumeId)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }

    const resume = await Resume.findOneAndUpdate(
      { _id: resumeId, userId },
      { status },
      { new: true }
    );

    if (!resume) {
      return res.status(404).json({ error: 'Resume not found' });
    }

    res.json({
      success: true,
      message: `Resume status updated to ${status}`,
      resume: {
        _id: resume._id,
        resumeName: resume.resumeName,
        status: resume.status
      }
    });
  } catch (error) {
    console.error('Error updating resume status:', error);
    res.status(500).json({ error: 'Failed to update resume status' });
  }
});

// DELETE - Delete resume
router.delete('/:resumeId', async (req, res) => {
  try {
    const { resumeId } = req.params;
    const userId = req.user.id;

    if (!mongoose.Types.ObjectId.isValid(resumeId)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }

    const result = await Resume.findOneAndDelete({ _id: resumeId, userId });

    if (!result) {
      return res.status(404).json({ error: 'Resume not found' });
    }

    res.json({
      success: true,
      message: 'Resume deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting resume:', error);
    res.status(500).json({ error: 'Failed to delete resume' });
  }
});

// PATCH - Update specific section of resume
router.patch('/:resumeId/section/:sectionName', async (req, res) => {
  try {
    const { resumeId, sectionName } = req.params;
    const userId = req.user.id;
    const sectionData = req.body;

    if (!mongoose.Types.ObjectId.isValid(resumeId)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }

    // Allow only specific section names
    const validSections = ['basicInfo', 'education', 'experiences', 'professionalSummary', 'certifications', 'languages', 'awards', 'interests'];
    if (!validSections.includes(sectionName)) {
      return res.status(400).json({ error: 'Invalid section name' });
    }

    const updateObj = { [sectionName]: sectionData };
    const resume = await Resume.findOneAndUpdate(
      { _id: resumeId, userId },
      { $set: updateObj },
      { new: true, runValidators: true }
    );

    if (!resume) {
      return res.status(404).json({ error: 'Resume not found' });
    }

    res.json({
      success: true,
      message: `${sectionName} updated successfully`,
      resume
    });
  } catch (error) {
    console.error('Error updating resume section:', error);
    res.status(500).json({ error: 'Failed to update resume section' });
  }
});

module.exports = router;
