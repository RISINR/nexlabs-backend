const crypto = require('crypto');
const JobDescription = require('../models/JobDescription');
const aiCacheService = require('./aiCacheService');
const {
    detectLanguage,
    translateToEnglish,
    cleanText
} = require('./geminiAI');
const {
    extractResumeStructure,
    generateGapSummary
} = require('./resumeAIService');
const {
    uniqueNormalizedSkills,
    matchSkills,
    normalizeSkill,
    normalizeToken
} = require('./skillNormalization');
const {
    calculateScore,
    interpretScore,
    calculateRankingScore
} = require('./scoringEngine');
const { computeRoleFit, computeJobMatch } = require('./roleFitEngine');
const { computeReadiness } = require('./readinessEngine');

const MAX_TEXT_FOR_AI = parseInt(process.env.MAX_TEXT_FOR_AI || '4000', 10);
const AI_CACHE_TTL_HOURS = parseInt(process.env.AI_CACHE_TTL_HOURS || '12', 10);
// Bump this when scoring/matching logic changes to avoid serving stale analyses.
const PIPELINE_CACHE_VERSION = '2026-05-28-v4';

function hashPayload(payload) {
    return aiCacheService.generateCacheKey({
        _pipelineVersion: PIPELINE_CACHE_VERSION,
        ...payload
    });
}

const getCachedResult = aiCacheService.getCachedResult;

async function setCachedResult(cacheId, result, cacheMetadata = {}) {
    await aiCacheService.setCachedResult(cacheId, result, {
        ...cacheMetadata,
        metadata: {
            jobIds: cacheMetadata.jobIds || [],
            ...cacheMetadata.metadata
        }
    });
}

function clipText(text, maxChars = MAX_TEXT_FOR_AI) {
    const input = String(text || '');
    if (input.length <= maxChars) {
        return input;
    }
    return `${input.slice(0, maxChars)}\n...[truncated]`;
}

function extractContactInfo(text) {
    const emails = Array.from(new Set((text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])));
    const phones = Array.from(new Set((text.match(/(?:\+?\d[\d\s\-()]{7,}\d)/g) || [])));
    return { emails: emails.slice(0, 5), phones: phones.slice(0, 5) };
}

function getTextStats(text) {
    const value = String(text || '');
    return {
        lineCount: value ? value.split(/\r?\n/).length : 0,
        wordCount: value ? value.split(/\s+/).filter(Boolean).length : 0,
        charCount: value.length
    };
}

function heuristicExtractResumeStructure(cleanedResume, jobs) {
    const skillsPool = Array.from(new Set(jobs.flatMap((job) => [
        ...(job.requiredSkills || []),
        ...(job.optionalSkills || [])
    ])));

    // Canonical skill matching: avoid punctuation/spacing misses (Next.js vs nextjs)
    const normalizedText = normalizeToken(cleanedResume);
    const skills = skillsPool
        .map((skill) => normalizeSkill(skill))
        .filter(Boolean)
        .filter((skill) => normalizedText.includes(skill));

    const lines = cleanedResume.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const actionResultPattern = /\b(built|developed|designed|implemented|optimized|led|improved|created|managed|analyzed|automated|delivered|resolved|increased|reduced|architected|launched|deployed|mentored|achieved|impact|outcome|result)\b/i;
    const durationPattern = /\b\d{4}\b|years?|months?/i;
    const experience = lines
        .filter((line) => durationPattern.test(line) || actionResultPattern.test(line))
        .slice(0, 12);
    const projects = lines.filter((line) => /project|portfolio|application|platform/i.test(line)).slice(0, 8);
    const education = lines.filter((line) => /bachelor|master|phd|university|college|education/i.test(line)).slice(0, 8);

    return {
        skills,
        experience,
        projects,
        education
    };
}

function buildRuleBasedSummary(missingRequired, missingOptional) {
    if (!missingRequired.length && !missingOptional.length) {
        return {
            summary: 'เรซูเม่ครอบคลุมทักษะตามตำแหน่งที่เลือกค่อนข้างครบถ้วนแล้ว',
            priorities: ['คงความชัดเจนของผลงานที่วัดผลได้'],
            nextSteps: ['ปรับ bullet points ให้ระบุ impact ที่เป็นตัวเลข']
        };
    }

    return {
        summary: `ทักษะที่ยังขาดหลักๆ มี ${missingRequired.length} รายการ และ optional ${missingOptional.length} รายการ`,
        priorities: missingRequired.slice(0, 3),
        nextSteps: [
            'เติมประสบการณ์หรือโปรเจกต์ที่สะท้อนทักษะที่ขาด',
            'เพิ่ม keyword ของทักษะสำคัญในส่วน Skills และ Experience',
            'จัดลำดับเรซูเม่ให้ทักษะที่ตรง JD แสดงก่อน'
        ]
    };
}

function buildStepRecorder() {
    const pipelineSteps = [];

    async function runStep(stepName, fn) {
        const startedAt = Date.now();
        try {
            const output = await fn();
            pipelineSteps.push({
                stepName,
                status: 'success',
                durationMs: Date.now() - startedAt,
                output
            });
            return output;
        } catch (error) {
            pipelineSteps.push({
                stepName,
                status: 'error',
                durationMs: Date.now() - startedAt,
                errorMessage: error.message,
                output: {}
            });
            throw error;
        }
    }

    return { pipelineSteps, runStep };
}

function aggregateJobSkills(jobs) {
    const required = [];
    const optional = [];

    for (const job of jobs) {
        required.push(...(job.requiredSkills || []));
        optional.push(...(job.optionalSkills || []));
    }

    return {
        requiredSkills: uniqueNormalizedSkills(required),
        optionalSkills: uniqueNormalizedSkills(optional)
    };
}

async function runResumeSkillGapPipeline({ resumeText, jobIds, cacheContext = {} }) {
    const { pipelineSteps, runStep } = buildStepRecorder();
    const cacheMetadataBase = {
        resumeId: cacheContext.resumeId || null,
        resumeFingerprint: cacheContext.resumeFingerprint || '',
        userId: cacheContext.userId || null,
        source: cacheContext.source || 'resume-analysis',
        jobIds: [...(jobIds || [])].map((item) => String(item || '')).filter(Boolean).sort()
    };

    const input = await runStep('input', async () => ({
        resumeTextLength: (resumeText || '').length,
        jobIds
    }));

    const language = await runStep('detect-language', async () => detectLanguage(resumeText));

    const translatedResume = await runStep('translate-if-needed', async () => {
        if (language === 'en') {
            return resumeText;
        }
        return translateToEnglish(resumeText);
    });

    const cleanedResume = await runStep('clean-text', async () => cleanText(translatedResume));

    const jobs = await runStep('extract-jd-skills', async () => {
        const records = await JobDescription.find({ jobId: { $in: jobIds }, isActive: true }).lean();
        if (!records.length) {
            throw new Error('ไม่พบข้อมูลตำแหน่งงานที่เลือก');
        }
        return records;
    });

    let usedHeuristicExtraction = false;

    const resumeData = await runStep('extract-resume-structure', async () => {
        const heuristic = heuristicExtractResumeStructure(cleanedResume, jobs);
        if ((heuristic.skills || []).length >= 3) {
            usedHeuristicExtraction = true;
            return heuristic;
        }

        const extractionPayload = {
            step: 'extract-resume-structure',
            text: clipText(cleanedResume),
            jobIds: jobs.map((job) => job.jobId).sort()
        };
        const extractionCacheId = hashPayload(extractionPayload);
        const extractionCached = await getCachedResult(extractionCacheId);
        if (extractionCached) {
            return extractionCached;
        }

        const extracted = await extractResumeStructure(clipText(cleanedResume));
        await setCachedResult(extractionCacheId, extracted, {
            ...cacheMetadataBase,
            stepName: 'extract-resume-structure'
        });
        return extracted;
    });

    const combinedJd = await runStep('normalize-skills-jd-and-resume', async () => {
        const merged = aggregateJobSkills(jobs);
        const extractedResumeSkills = uniqueNormalizedSkills(resumeData.skills || []);
        const jdSkillUniverse = uniqueNormalizedSkills([
            ...(merged.requiredSkills || []),
            ...(merged.optionalSkills || [])
        ]);
        const normalizedResumeText = normalizeToken(cleanedResume || '');
        const inferredFromResumeText = jdSkillUniverse.filter((skill) =>
            normalizedResumeText.includes(normalizeSkill(skill))
        );
        const resumeSkills = uniqueNormalizedSkills([
            ...extractedResumeSkills,
            ...inferredFromResumeText
        ]);

        return {
            resumeSkills,
            requiredSkills: merged.requiredSkills,
            optionalSkills: merged.optionalSkills
        };
    });

    const matching = await runStep('match-skills-exact-and-synonym', async () => {
        const requiredMatch = matchSkills(combinedJd.requiredSkills, combinedJd.resumeSkills);
        const optionalMatch = matchSkills(combinedJd.optionalSkills, combinedJd.resumeSkills);

        return {
            matchedRequired: requiredMatch.matched,
            missingRequired: requiredMatch.missing,
            matchedOptional: optionalMatch.matched,
            missingOptional: optionalMatch.missing
        };
    });

    const gapResult = await runStep('find-missing-skills', async () => ({
        missingRequired: matching.missingRequired,
        missingOptional: matching.missingOptional
    }));

    const shouldUseAiSummary = (gapResult.missingRequired.length + gapResult.missingOptional.length) > 2;

    const skillGapSummary = await runStep('ai-skill-gap-summary', async () => {
        if (!shouldUseAiSummary) {
            return buildRuleBasedSummary(gapResult.missingRequired, gapResult.missingOptional);
        }

        const summaryPayload = {
            step: 'ai-skill-gap-summary',
            matchedRequired: matching.matchedRequired,
            matchedOptional: matching.matchedOptional,
            missingRequired: gapResult.missingRequired,
            missingOptional: gapResult.missingOptional
        };
        const summaryCacheId = hashPayload(summaryPayload);
        const summaryCached = await getCachedResult(summaryCacheId);
        if (summaryCached) {
            return summaryCached;
        }

        const summary = await generateGapSummary(summaryPayload);
        await setCachedResult(summaryCacheId, summary, {
            ...cacheMetadataBase,
            stepName: 'ai-skill-gap-summary'
        });
        return summary;
    });

    const perJob = await runStep('compose-output', async () => {
        const scoredJobs = jobs.map((job) => {
            const requiredMatch = matchSkills(job.requiredSkills || [], combinedJd.resumeSkills);
            const optionalMatch = matchSkills(job.optionalSkills || [], combinedJd.resumeSkills);
            const scoreBreakdown = calculateScore({
                matchedRequired: requiredMatch.matched,
                missingRequired: requiredMatch.missing,
                matchedOptional: optionalMatch.matched,
                missingOptional: optionalMatch.missing,
                resumeData
            });
            const scoreInterpretation = interpretScore(scoreBreakdown.score);
            const rankingScore = calculateRankingScore({
                score: scoreBreakdown.score,
                missingRequired: requiredMatch.missing
            });

                        // compute roleFit using roleFitEngine
                        let roleFitResult = { roleFit: 0, breakdown: {} };
                        try {
                            const roleFitResumeData = {
                                ...resumeData,
                                // Ensure role-fit dimensions can read full normalized resume text.
                                rawText: cleanedResume,
                                cleanedPreview: clipText(cleanedResume, 1200)
                            };
                            roleFitResult = computeRoleFit({
                                job,
                                resumeData: roleFitResumeData,
                                matchedRequired: requiredMatch.matched,
                                missingRequired: requiredMatch.missing,
                                matchedOptional: optionalMatch.matched,
                                missingOptional: optionalMatch.missing
                            });
                        } catch (err) {
                            roleFitResult = { roleFit: 0, breakdown: {} };
                        }

            return {
                jobId: job.jobId,
                jobTitle: job.jobTitle,
                requiredSkills: uniqueNormalizedSkills(job.requiredSkills || []),
                optionalSkills: uniqueNormalizedSkills(job.optionalSkills || []),
                matchedRequiredSkills: requiredMatch.matched,
                matchedOptionalSkills: optionalMatch.matched,
                missingRequiredSkills: requiredMatch.missing,
                missingOptionalSkills: optionalMatch.missing,
                matchScore: scoreBreakdown.score,
                rankingScore,
                roleFit: roleFitResult.roleFit,
                roleFitBreakdown: roleFitResult.breakdown,
                scoreBreakdown,
                scoreInterpretation
            };
        });

        return scoredJobs
            .sort((a, b) => b.rankingScore - a.rankingScore)
            .map((item, index) => ({
                ...item,
                rank: index + 1
            }));
    });

    const finalOutput = {
        language,
        resumeDetails: {
            detectedLanguage: language,
            textStats: getTextStats(cleanedResume),
            contact: extractContactInfo(cleanedResume),
            rawPreview: clipText(resumeText, 600),
            translatedPreview: clipText(translatedResume, 600),
            cleanedPreview: clipText(cleanedResume, 600),
            extractionMode: usedHeuristicExtraction ? 'heuristic' : 'ai'
        },
        normalizedResumeSkills: combinedJd.resumeSkills,
        matchedRequiredSkills: matching.matchedRequired,
        matchedOptionalSkills: matching.matchedOptional,
        missingRequiredSkills: matching.missingRequired,
        missingOptionalSkills: matching.missingOptional,
        skillGapSummary,
        resumeData,
        jobResults: perJob,
        readiness: 0,
        readinessBreakdown: {},
        recommendationsBySection: {
            resumeSummary: [
                'เริ่มต้นด้วย summary ที่อธิบาย domain และ impact ใน 2-3 บรรทัด',
                'ใส่ keyword หลักจาก JD ในประโยคแรก'
            ],
            experience: [
                'ใช้รูปแบบ Action + Result + Metric ในแต่ละ bullet',
                'ดันงานที่เกี่ยวกับ required skills ขึ้นบนสุด'
            ],
            projects: [
                'เพิ่มโปรเจกต์ที่ปิด gap ของ required skills',
                'ระบุ stack, role และผลลัพธ์ที่วัดได้'
            ],
            skills: [
                'แยก Skills เป็น Core / Tools / Cloud ให้ชัด',
                'แสดงระดับความมั่นใจต่อทักษะหลักอย่างสั้นๆ'
            ]
        },
        // overallScore is the primary resume-quality score exposed to the UI.
        // Keep the job-match average separately so legacy consumers can still
        // access it without confusing it with READINESS.
        overallScore: 0,
        jobMatchAverageScore: perJob.length
            ? Math.round((perJob.reduce((sum, item) => sum + item.rankingScore, 0) / perJob.length) * 100) / 100
            : 0,
        input,
        aiUsage: {
            summarySource: shouldUseAiSummary ? 'ai' : 'rule-based',
            tokenSaving: {
                clippedTextForAiChars: MAX_TEXT_FOR_AI,
                usedHeuristicExtraction,
                skippedAiSummary: !shouldUseAiSummary
            }
        }
    };

        // compute role-agnostic readiness quality score (0–100)
        try {
            const readinessResult = computeReadiness({
                resumeText: cleanedResume,
                resumeDetails: finalOutput.resumeDetails,
                resumeData,
            });
            finalOutput.readiness = readinessResult.readiness;
            finalOutput.readinessBreakdown = readinessResult.breakdown;
            finalOutput.overallScore = readinessResult.readiness;
        } catch (err) {
            finalOutput.readiness = 0;
            finalOutput.readinessBreakdown = {};
            finalOutput.overallScore = finalOutput.jobMatchAverageScore || 0;
        }

        // compute jobMatch for each job using finalOutput.overallScore as readiness baseline
        try {
            // Use readiness quality (resume-only) for blending; fall back to overallScore for legacy
            const readiness = finalOutput.readiness || finalOutput.overallScore || 0;
            if (Array.isArray(finalOutput.jobResults)) {
                finalOutput.jobResults = finalOutput.jobResults.map((j) => {
                    const jm = computeJobMatch(readiness, j.roleFit || 0);
                    return {
                        ...j,
                        jobMatch: jm
                    };
                })
                .sort((a, b) => b.jobMatch - a.jobMatch)
                .map((item, idx) => ({ ...item, rank: idx + 1 }));

                finalOutput.bestJob = finalOutput.jobResults.length ? {
                    jobId: finalOutput.jobResults[0].jobId,
                    jobTitle: finalOutput.jobResults[0].jobTitle,
                    jobMatch: finalOutput.jobResults[0].jobMatch,
                    roleFit: finalOutput.jobResults[0].roleFit
                } : null;
            }
        } catch (err) {
            // silently continue if computeJobMatch fails
        }

        return {
                pipelineSteps,
                finalOutput
        };
}

module.exports = {
    runResumeSkillGapPipeline
};
