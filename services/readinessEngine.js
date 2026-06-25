const { extractQuantifiedEntities } = require('./textMetrics');

function clamp(n, min = 0, max = 100) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Compute a role-agnostic Resume Readiness score (0–100).
 * This is intentionally NOT job-fit; it measures resume quality signals:
 * - structure (STAR-ish)
 * - quantified evidence
 * - format/contact completeness
 * - education/credentials presence
 * - skills hygiene (clear skills section with non-trivial breadth)
 */
function computeReadiness({ resumeText = '', resumeDetails = {}, resumeData = {} } = {}) {
  const text = String(resumeText || '');
  const cleanedPreview = String(resumeDetails?.cleanedPreview || '');
  const rawPreview = String(resumeDetails?.rawPreview || '');
  const combinedText = `${text}\n${cleanedPreview}\n${rawPreview}`;

  const wordCount = Number(resumeDetails?.textStats?.wordCount || 0);
  const hasEmail = Array.isArray(resumeDetails?.contact?.emails) ? resumeDetails.contact.emails.length > 0 : false;
  const hasPhone = Array.isArray(resumeDetails?.contact?.phones) ? resumeDetails.contact.phones.length > 0 : false;

  // ---- A) Structure / STAR proxy (0–25)
  const expEntries = Array.isArray(resumeData.experience) ? resumeData.experience.length : 0;
  const projEntries = Array.isArray(resumeData.projects) ? resumeData.projects.length : 0;
  const presence = (expEntries > 0 ? 0.5 : 0) + (projEntries > 0 ? 0.5 : 0);
  const volume = clamp((Math.min(expEntries + projEntries, 6) / 6), 0, 1);
  const allExpText = [
    ...(Array.isArray(resumeData.experience) ? resumeData.experience : []),
    ...(Array.isArray(resumeData.projects) ? resumeData.projects : []),
  ].join(' ').toLowerCase();
  const actionVerbs = (allExpText.match(/\b(built|developed|designed|implemented|optimized|led|improved|created|managed|analyzed|automated|delivered|resolved|increased|reduced|architected|launched|deployed|mentored)\b/g) || []).length;
  const resultWords = (allExpText.match(/\b(result|outcome|achieved|improved|reduced|increased|impact|successfully|awarded|won|ranked)\b/g) || []).length;
  const signals = Math.min(actionVerbs + resultWords, 10);
  const starSignal = signals / 10; // 0..1
  const structureScore01 = clamp((presence * 0.35) + (volume * 0.35) + (starSignal * 0.30), 0, 1);
  const structurePts = structureScore01 * 25;

  // ---- B) Quantified evidence (0–25)
  // Calibrated saturation: 8 strong quantified signals are enough for full score.
  const entities = extractQuantifiedEntities(combinedText);
  const evidencePts = clamp((entities.length / 8) * 25, 0, 25);

  // ---- C) Format & Contact (0–10)
  const emailPts = hasEmail ? 3 : 0;
  const phonePts = hasPhone ? 3 : 0;
  const wordPts = wordCount >= 400 ? 4 : wordCount >= 300 ? 3 : wordCount >= 200 ? 2 : wordCount >= 120 ? 1 : 0;
  const formatPts = clamp(emailPts + phonePts + wordPts, 0, 10);

  // ---- D) Education & credentials presence (0–20)
  const eduCount = Array.isArray(resumeData.education) ? resumeData.education.length : 0;
  const certHints = (combinedText.match(/certif|certificate|certified|aws|google|microsoft|coursera|udemy|ielts|toeic/gi) || []).length;
  const hasGpa = /(?:gpax|gpa)[:\s]*[0-4](?:\.\d+)?/i.test(combinedText);
  const eduPts =
    (eduCount > 0 ? 10 : /university|college|education|bachelor|master|phd/i.test(combinedText) ? 6 : 0) +
    (hasGpa ? 4 : 0) +
    (certHints >= 3 ? 6 : certHints >= 2 ? 4 : certHints >= 1 ? 2 : 0);
  const educationPts = clamp(eduPts, 0, 20);

  // ---- E) Skills hygiene (0–20)
  // Calibrated to role-specific reality:
  // many strong roles have ~10-15 canonical skills in JD pools, so requiring 18+
  // made practical 100-scores unreachable.
  const skillList = Array.isArray(resumeData.skills) ? resumeData.skills : [];
  const uniqueSkills = Array.from(new Set(skillList.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)));
  const breadthPts = uniqueSkills.length >= 14 ? 10 : uniqueSkills.length >= 10 ? 9 : uniqueSkills.length >= 7 ? 7 : uniqueSkills.length >= 5 ? 5 : uniqueSkills.length >= 3 ? 3 : 0;
  const hasSkillSectionKeyword = /\bskills?\b/i.test(combinedText);
  const skillsPts = clamp(breadthPts + (hasSkillSectionKeyword ? 10 : 0), 0, 20);

  const total = clamp(structurePts + evidencePts + formatPts + educationPts + skillsPts, 0, 100);

  return {
    readiness: Math.round(total * 100) / 100,
    breakdown: {
      structure: Math.round(structurePts * 100) / 100,
      evidence: Math.round(evidencePts * 100) / 100,
      format: Math.round(formatPts * 100) / 100,
      education: Math.round(educationPts * 100) / 100,
      skills: Math.round(skillsPts * 100) / 100,
      quantifiedEntities: entities.length,
      starSignals: signals,
      wordCount,
      hasEmail,
      hasPhone,
      skillsCount: uniqueSkills.length,
    },
  };
}

module.exports = { computeReadiness };

