const express = require('express');
const University = require('../models/Universities');
const Program = require('../models/Program');
const UniversityStudent = require('../models/UniversityStudent');
const User = require('../models/User');
const ResumeAnalysis = require('../models/ResumeAnalysis');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// ─── Helpers (ภายใน — ในอนาคตควรย้ายไป services/universityAnalytics.js) ──────

function normalizeFacultyText(value) {
    return String(value || '').trim().toLowerCase();
}

function normalizeSkillLabel(skill) {
    return String(skill || '')
        .trim()
        .toLowerCase()
        .replace(/[+]/g, 'plus')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const SOFT_SKILLS = new Set([
    'communication', 'tone management', 'presentation', 'leadership',
    'teamwork', 'collaboration', 'critical thinking', 'adaptability',
    'problem solving', 'time management'
]);

function classifySkillType(skill) {
    return SOFT_SKILLS.has(normalizeSkillLabel(skill)) ? 'soft' : 'hard';
}

function clampScore(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function averageScore(values) {
    if (!values.length) return 0;
    return Math.round((values.reduce((sum, n) => sum + n, 0) / values.length) * 10) / 10;
}

function extractScoreFromFinalOutput(finalOutput) {
    if (!finalOutput || typeof finalOutput !== 'object') return null;

    const directCandidates = [
        finalOutput.overallScore,
        finalOutput.rankingScore,
        finalOutput.matchScore,
        finalOutput.quickMetrics && finalOutput.quickMetrics.readinessScore
    ].map(clampScore).filter((score) => score !== null);

    if (directCandidates.length) return directCandidates[0];

    const collectionCandidates = [
        Array.isArray(finalOutput.jobResults) ? finalOutput.jobResults : [],
        Array.isArray(finalOutput.jobMatches) ? finalOutput.jobMatches : []
    ];

    for (const collection of collectionCandidates) {
        const scores = collection
            .map((item) => clampScore(item && (item.rankingScore || item.matchScore || item.readinessScore)))
            .filter((score) => score !== null);
        if (scores.length) return averageScore(scores);
    }

    return null;
}

function extractMissingSkills(finalOutput) {
    if (!finalOutput || typeof finalOutput !== 'object') return [];

    const collected = [];
    const topLevelArrays = [
        finalOutput.missingRequiredSkills,
        finalOutput.missingOptionalSkills,
        finalOutput.skill_gaps
    ];
    for (const arr of topLevelArrays) {
        if (Array.isArray(arr)) collected.push(...arr);
    }

    if (finalOutput.skillMapping && finalOutput.skillMapping.missing) {
        const missing = finalOutput.skillMapping.missing;
        if (Array.isArray(missing.required)) collected.push(...missing.required);
        if (Array.isArray(missing.optional)) collected.push(...missing.optional);
    }

    const nestedCollections = [
        Array.isArray(finalOutput.jobResults) ? finalOutput.jobResults : [],
        Array.isArray(finalOutput.jobMatches) ? finalOutput.jobMatches : []
    ];

    nestedCollections.forEach((jobs) => {
        jobs.forEach((job) => {
            if (Array.isArray(job && job.missingRequiredSkills)) collected.push(...job.missingRequiredSkills);
            if (Array.isArray(job && job.missingOptionalSkills)) collected.push(...job.missingOptionalSkills);
        });
    });

    return collected.map((s) => String(s || '').trim()).filter(Boolean);
}

function buildDefaultRadarData() {
    return [
        { skill: 'Docker', type: 'Hard', competent: 68, gap: 32 },
        { skill: 'Cloud AWS', type: 'Hard', competent: 60, gap: 40 },
        { skill: 'CI/CD', type: 'Hard', competent: 58, gap: 42 },
        { skill: 'Communication', type: 'Soft', competent: 72, gap: 28 },
        { skill: 'Tone Management', type: 'Soft', competent: 66, gap: 34 },
        { skill: 'Problem Solving', type: 'Soft', competent: 74, gap: 26 }
    ];
}

function formatMonthLabel(date) {
    return date.toLocaleDateString('en-US', { month: 'short' });
}

// ─── Public list endpoints ─────────────────────────────────────────────────

router.get('/universities', async (req, res) => {
    try {
        const universities = await University.find({ isActive: true }).sort({ name: 1 }).select('-adminId');
        res.json({ success: true, data: universities });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/universities/:id', async (req, res) => {
    try {
        const university = await University.findById(req.params.id);
        if (!university) return res.status(404).json({ success: false, error: 'University not found' });

        const programs = await Program.find({ universityId: req.params.id });
        const students = await UniversityStudent.find({ universityId: req.params.id });

        res.json({
            success: true,
            data: {
                ...university.toObject(),
                programs,
                studentCount: students.length,
                programCount: programs.length
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/programs', async (req, res) => {
    try {
        const universityId = req.query.universityId;
        const query = universityId ? { universityId } : {};
        const programs = await Program.find(query).populate('universityId', 'name shortName');

        if (universityId && programs.length === 0) {
            const samplePrograms = await Program.find({ isActive: true })
                .select('name code level duration faculty')
                .lean();

            const facultyBuckets = new Map();
            for (const program of samplePrograms) {
                const facultyName = Array.isArray(program.faculty) && program.faculty[0] ? program.faculty[0] : 'General';
                if (!facultyBuckets.has(facultyName)) facultyBuckets.set(facultyName, new Set());
                facultyBuckets.get(facultyName).add(program.name);
            }

            const fallbackPrograms = [];
            for (const [facultyName, majors] of facultyBuckets.entries()) {
                Array.from(majors)
                    .sort((a, b) => a.localeCompare(b, 'th', { sensitivity: 'base' }))
                    .slice(0, 12)
                    .forEach((majorName, index) => {
                        fallbackPrograms.push({
                            _id: `fallback-${facultyName}-${index}`,
                            name: majorName,
                            code: 'N/A',
                            level: 'Bachelor',
                            duration: 4,
                            faculty: [facultyName],
                            isFallback: true,
                        });
                    });
            }

            return res.json({
                success: true,
                data: fallbackPrograms,
                meta: { fallback: true, message: 'No university-specific programs found. Returning fallback faculty-major data.' }
            });
        }

        res.json({ success: true, data: programs });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/university-students', async (req, res) => {
    try {
        const universityId = req.query.universityId;
        const query = universityId ? { universityId } : {};
        const students = await UniversityStudent.find(query)
            .populate('studentId', 'displayName email')
            .populate('universityId', 'name shortName')
            .populate('programId', 'name code');
        res.json({ success: true, data: students });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/university/dashboard-public', async (req, res) => {
    try {
        const universities = await University.find({ isActive: true });
        const programs = await Program.find();
        const students = await UniversityStudent.find();

        const stats = {
            universityCount: universities.length,
            totalPrograms: programs.length,
            totalStudents: students.length,
            stats: { students: students.length, activeSessions: Math.floor(Math.random() * 10) + 5 }
        };

        const data = {
            welcome: 'Welcome to University Dashboard',
            universities, programs, students, stats,
            metrics: {
                readinessPercent: 85,
                activeUsers: students.length,
                resumesCreated: Math.floor(students.length * 1.5),
                interviews: Math.floor(students.length * 0.7)
            }
        };
        res.json({ message: 'OK', data });
    } catch (err) {
        console.error('University dashboard error', err);
        res.status(500).json({ message: 'Could not load dashboard' });
    }
});

// ─── Faculty Career Readiness Dashboard ────────────────────────────────────

router.get('/university/faculty-dashboard', requireAuth, async (req, res) => {
    try {
        const user = await User.findById(req.userId).lean();
        if (!user) return res.status(404).json({ success: false, message: 'User not found' });

        if (user.role !== 'university' && user.role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Access denied. University or Admin role required.' });
        }

        const requestedFaculty = String(req.query.faculty || 'Information & Communication Technology (ICT)').trim();
        const facultyKey = normalizeFacultyText(requestedFaculty);
        const months = Math.max(4, Math.min(parseInt(req.query.months || '5', 10), 8));

        const scopedUniversities = user.role === 'admin'
            ? await University.find().select('_id').lean()
            : await University.find({ adminId: req.userId }).select('_id').lean();

        const scopedUniversityIds = scopedUniversities.map((u) => u._id);
        const programQuery = scopedUniversityIds.length ? { universityId: { $in: scopedUniversityIds } } : {};
        const programs = await Program.find(programQuery).lean();

        const facultyPrograms = programs.filter((program) => {
            const faculties = Array.isArray(program.faculty) ? program.faculty : [];
            if (!faculties.length) return false;
            return faculties.some((f) => normalizeFacultyText(f).includes(facultyKey) || facultyKey.includes(normalizeFacultyText(f)));
        });

        const facultyProgramIds = new Set(facultyPrograms.map((p) => String(p._id)));
        const studentsQuery = scopedUniversityIds.length ? { universityId: { $in: scopedUniversityIds } } : {};
        const allStudents = await UniversityStudent.find(studentsQuery).lean();

        const facultyStudents = allStudents.filter((student) => {
            const byProgram = student.programId && facultyProgramIds.has(String(student.programId));
            const byMajor = normalizeFacultyText(student.major).includes(facultyKey);
            return Boolean(byProgram || byMajor);
        });

        const scopeStudentIds = Array.from(new Set(allStudents.map((s) => String(s.studentId)).filter(Boolean)));
        const facultyStudentIds = Array.from(new Set(facultyStudents.map((s) => String(s.studentId)).filter(Boolean)));

        const resumeAnalyses = scopeStudentIds.length
            ? await ResumeAnalysis.find({ userId: { $in: scopeStudentIds }, status: 'completed' })
                .select('userId finalOutput createdAt')
                .sort({ createdAt: -1 })
                .lean()
            : [];

        const latestScoreByUser = new Map();
        for (const analysis of resumeAnalyses) {
            const userId = String(analysis.userId || '');
            if (!userId || latestScoreByUser.has(userId)) continue;
            const score = extractScoreFromFinalOutput(analysis.finalOutput);
            if (score !== null) latestScoreByUser.set(userId, score);
        }

        const facultyScores = facultyStudentIds.map((id) => latestScoreByUser.get(id)).filter((s) => s !== undefined);
        const universityScores = scopeStudentIds.map((id) => latestScoreByUser.get(id)).filter((s) => s !== undefined);

        const facultyAverage = facultyScores.length ? averageScore(facultyScores) : 78;
        const universityAverage = universityScores.length ? averageScore(universityScores) : 72;
        const studentsAssessed = facultyScores.length;
        const studentsTotal = facultyStudentIds.length || 450;

        const last14Days = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
        const activeSessions = new Set(
            resumeAnalyses
                .filter((a) => facultyStudentIds.includes(String(a.userId)) && new Date(a.createdAt) >= last14Days)
                .map((a) => String(a.userId))
        ).size || 12;

        const hardGapFreq = new Map();
        const softGapFreq = new Map();

        for (const analysis of resumeAnalyses) {
            const userId = String(analysis.userId || '');
            if (!facultyStudentIds.includes(userId)) continue;
            const missingSkills = extractMissingSkills(analysis.finalOutput);
            missingSkills.forEach((skillRaw) => {
                const skill = String(skillRaw || '').trim();
                if (!skill) return;
                const bucket = classifySkillType(skill) === 'soft' ? softGapFreq : hardGapFreq;
                bucket.set(skill, (bucket.get(skill) || 0) + 1);
            });
        }

        const topHardGaps = Array.from(hardGapFreq.entries())
            .sort((a, b) => b[1] - a[1]).slice(0, 5)
            .map(([skill, count]) => ({ skill, count, type: 'Hard' }));
        const topSoftGaps = Array.from(softGapFreq.entries())
            .sort((a, b) => b[1] - a[1]).slice(0, 5)
            .map(([skill, count]) => ({ skill, count, type: 'Soft' }));

        const radarSeed = buildDefaultRadarData();
        const radarData = radarSeed.map((entry) => {
            const source = entry.type === 'Hard' ? hardGapFreq : softGapFreq;
            const gapCount = source.get(entry.skill) || 0;
            const gapPct = studentsAssessed > 0
                ? Math.min(95, Math.max(5, Math.round((gapCount / studentsAssessed) * 100)))
                : entry.gap;
            return { skill: entry.skill, type: entry.type, gap: gapPct, competent: 100 - gapPct };
        });

        const trend = [];
        const now = new Date();
        for (let i = months - 1; i >= 0; i -= 1) {
            const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const monthEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);

            const monthScores = resumeAnalyses
                .filter((a) => {
                    const ts = new Date(a.createdAt);
                    return facultyStudentIds.includes(String(a.userId)) && ts >= monthStart && ts < monthEnd;
                })
                .map((a) => extractScoreFromFinalOutput(a.finalOutput))
                .filter((s) => s !== null);

            const postTest = monthScores.length ? averageScore(monthScores) : Math.max(55, Math.min(95, facultyAverage - 2 + (i % 3)));
            const delta = 7 + (i % 4);
            trend.push({
                month: formatMonthLabel(monthStart),
                preTest: Math.max(45, postTest - delta),
                postTest,
                simulated: monthScores.length === 0
            });
        }

        const userProfiles = facultyStudentIds.length
            ? await User.find({ _id: { $in: facultyStudentIds } }).select('name displayName firstName lastName').lean()
            : [];
        const profileMap = new Map(userProfiles.map((p) => [String(p._id), p]));
        const programMap = new Map(programs.map((p) => [String(p._id), p]));

        const topTalent = facultyStudents
            .map((student) => {
                const studentId = String(student.studentId || '');
                const profile = profileMap.get(studentId) || {};
                const program = programMap.get(String(student.programId || '')) || {};
                const baseScore = latestScoreByUser.get(studentId) ?? 70;
                const gpa = Number(student.gpa);
                const gpaScore = Number.isFinite(gpa) ? Math.max(0, Math.min(100, (gpa / 4) * 100)) : 70;
                const overallScore = Math.round((baseScore * 0.8 + gpaScore * 0.2) * 10) / 10;

                const fullName = profile.displayName || profile.name
                    || `${profile.firstName || ''} ${profile.lastName || ''}`.trim() || 'Student';

                return {
                    studentId,
                    name: fullName,
                    major: student.major || program.name || 'ICT',
                    overallScore,
                    resumeActionId: studentId,
                    interviewActionId: studentId
                };
            })
            .sort((a, b) => b.overallScore - a.overallScore)
            .slice(0, 5);

        const fallbackTopTalent = [
            { studentId: 'mock-1', name: 'Nicha Vong', major: 'Computer Engineering', overallScore: 94, resumeActionId: 'mock-1', interviewActionId: 'mock-1' },
            { studentId: 'mock-2', name: 'Krit M.', major: 'Information Systems', overallScore: 92, resumeActionId: 'mock-2', interviewActionId: 'mock-2' },
            { studentId: 'mock-3', name: 'Ploy S.', major: 'Software Engineering', overallScore: 90, resumeActionId: 'mock-3', interviewActionId: 'mock-3' },
            { studentId: 'mock-4', name: 'Anan K.', major: 'Data Science', overallScore: 89, resumeActionId: 'mock-4', interviewActionId: 'mock-4' },
            { studentId: 'mock-5', name: 'Fah P.', major: 'Digital Business', overallScore: 88, resumeActionId: 'mock-5', interviewActionId: 'mock-5' }
        ];

        return res.json({
            success: true,
            data: {
                faculty: requestedFaculty,
                summary: { facultyAverage, universityAverage, studentsAssessed, studentsTotal, activeSessions },
                skillGaps: {
                    radarData,
                    topMissingSkills: {
                        hard: topHardGaps.length ? topHardGaps : [
                            { skill: 'Cloud AWS', count: 31, type: 'Hard' },
                            { skill: 'Docker', count: 27, type: 'Hard' },
                            { skill: 'CI/CD', count: 23, type: 'Hard' }
                        ],
                        soft: topSoftGaps.length ? topSoftGaps : [
                            { skill: 'Communication', count: 22, type: 'Soft' },
                            { skill: 'Tone Management', count: 19, type: 'Soft' },
                            { skill: 'Problem Solving', count: 15, type: 'Soft' }
                        ]
                    }
                },
                trend,
                topTalent: topTalent.length ? topTalent : fallbackTopTalent,
                dataMode: {
                    usesRealScores: facultyScores.length > 0,
                    usesSimulatedTrend: trend.some((item) => item.simulated),
                    usesFallbackTalent: topTalent.length === 0
                }
            }
        });
    } catch (err) {
        console.error('Faculty dashboard error', err);
        return res.status(500).json({ success: false, message: 'Could not load faculty dashboard' });
    }
});

// Protected dashboard (university/admin only)
router.get('/university/dashboard', requireAuth, async (req, res) => {
    try {
        const user = await User.findById(req.userId);
        if (!user) return res.status(404).json({ message: 'User not found' });

        if (user.role !== 'university' && user.role !== 'admin') {
            return res.status(403).json({ message: 'Access denied. University or Admin role required.' });
        }

        const universities = user.role === 'admin'
            ? await University.find()
            : await University.find({ adminId: req.userId });

        const programs = await Program.find();
        const students = await UniversityStudent.find();

        const stats = {
            universityCount: universities.length,
            totalPrograms: programs.length,
            totalStudents: students.length,
            stats: { students: students.length, activeSessions: Math.floor(Math.random() * 10) + 5 }
        };

        for (const uni of universities) {
            const uniPrograms = await Program.countDocuments({ universityId: uni._id });
            const uniStudents = await UniversityStudent.countDocuments({ universityId: uni._id });
            stats.totalPrograms += uniPrograms;
            stats.totalStudents += uniStudents;
        }

        const data = {
            welcome: `Hello ${user?.role === 'admin' ? 'Admin' : 'University Admin'} ${user?.displayName || user?.name}`,
            universities, programs, students, stats,
            metrics: {
                readinessPercent: 85,
                activeUsers: students.length,
                resumesCreated: Math.floor(students.length * 1.5),
                interviews: Math.floor(students.length * 0.7)
            }
        };
        res.json({ message: 'OK', data });
    } catch (err) {
        console.error('University dashboard error', err);
        res.status(500).json({ message: 'Could not load dashboard' });
    }
});

module.exports = router;
