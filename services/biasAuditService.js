const ResumeAnalysis = require('../models/ResumeAnalysis');
const UniversityStudent = require('../models/UniversityStudent');
const Program = require('../models/Program');
const AIMonitorLog = require('../models/AIMonitorLog');
const AIGovernanceLog = require('../models/AIGovernanceLog');
const BiasThreshold = require('../models/BiasThreshold');

function round(value, digits = 4) {
    if (!Number.isFinite(value)) return 0;
    const scale = Math.pow(10, digits);
    return Math.round(value * scale) / scale;
}

function mean(values) {
    if (!values.length) return 0;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function variance(values) {
    if (!values.length) return 0;
    const avg = mean(values);
    return mean(values.map((value) => Math.pow(value - avg, 2)));
}

function standardDeviation(values) {
    return Math.sqrt(variance(values));
}

function linearRegression(points) {
    if (!points.length) {
        return { slope: 0, intercept: 0, r2: 0 };
    }

    if (points.length === 1) {
        return { slope: 0, intercept: points[0].y, r2: 1 };
    }

    const xMean = mean(points.map((point) => point.x));
    const yMean = mean(points.map((point) => point.y));

    let numerator = 0;
    let denominator = 0;
    for (const point of points) {
        numerator += (point.x - xMean) * (point.y - yMean);
        denominator += Math.pow(point.x - xMean, 2);
    }

    const slope = denominator === 0 ? 0 : numerator / denominator;
    const intercept = yMean - (slope * xMean);

    const predicted = points.map((point) => intercept + (slope * point.x));
    const totalSS = points.reduce((acc, point) => acc + Math.pow(point.y - yMean, 2), 0);
    const residualSS = points.reduce((acc, point, index) => acc + Math.pow(point.y - predicted[index], 2), 0);
    const r2 = totalSS === 0 ? 1 : 1 - (residualSS / totalSS);

    return {
        slope,
        intercept,
        r2
    };
}

function extractOverallScore(finalOutput) {
    const score = Number(finalOutput?.overallScore);
    if (!Number.isFinite(score)) {
        return null;
    }
    return score;
}

function splitBaselineAndCurrent(values) {
    if (!values.length) {
        return { baseline: [], current: [] };
    }

    const splitAt = Math.max(1, Math.floor(values.length * 0.5));
    return {
        baseline: values.slice(0, splitAt),
        current: values.slice(splitAt)
    };
}

async function mapUserToFaculty(userIds) {
    if (!userIds.length) {
        return new Map();
    }

    const students = await UniversityStudent.find({ studentId: { $in: userIds } })
        .select('studentId programId major')
        .lean();

    const programIds = students
        .map((student) => String(student.programId || ''))
        .filter(Boolean);

    const programs = await Program.find({ _id: { $in: programIds } })
        .select('faculty')
        .lean();

    const programMap = new Map(
        programs.map((program) => {
            const faculty = Array.isArray(program.faculty) && program.faculty.length
                ? String(program.faculty[0])
                : '';
            return [String(program._id), faculty];
        })
    );

    const facultyByUser = new Map();
    for (const student of students) {
        const major = String(student.major || '').trim();
        const programFaculty = programMap.get(String(student.programId || '')) || '';
        const faculty = major || programFaculty || 'unknown';
        facultyByUser.set(String(student.studentId), faculty);
    }

    return facultyByUser;
}

function toReportByFaculty(pointsByFaculty) {
    const sdByFaculty = {};
    const avgByFaculty = {};
    const regressionByFaculty = {};
    const baselineComparison = {};

    for (const [faculty, scores] of Object.entries(pointsByFaculty)) {
        const sortedScores = [...scores].sort((a, b) => a.createdAt - b.createdAt);
        const numericScores = sortedScores.map((row) => row.score);
        const avg = mean(numericScores);
        const sd = standardDeviation(numericScores);

        const points = sortedScores.map((row, index) => ({
            x: index,
            y: row.score
        }));
        const regression = linearRegression(points);

        const split = splitBaselineAndCurrent(numericScores);
        const baselineMean = mean(split.baseline);
        const currentMean = mean(split.current.length ? split.current : split.baseline);

        let baselineProjection = baselineMean;
        let residual = 0;
        if (split.baseline.length >= 2) {
            const baselinePoints = split.baseline.map((value, index) => ({ x: index, y: value }));
            const baselineRegression = linearRegression(baselinePoints);
            baselineProjection = baselineRegression.intercept + (baselineRegression.slope * (numericScores.length - 1));
            residual = currentMean - baselineProjection;
        }

        avgByFaculty[faculty] = round(avg, 2);
        sdByFaculty[faculty] = round(sd, 2);
        regressionByFaculty[faculty] = {
            slope: round(regression.slope, 6),
            intercept: round(regression.intercept, 4),
            r2: round(regression.r2, 4)
        };
        baselineComparison[faculty] = {
            baselineMean: round(baselineMean, 2),
            currentMean: round(currentMean, 2),
            delta: round(currentMean - baselineMean, 2),
            projectedFromBaselineRegression: round(baselineProjection, 2),
            residualVsProjection: round(residual, 2)
        };
    }

    return {
        avgByFaculty,
        sdByFaculty,
        regressionByFaculty,
        baselineComparison
    };
}

function detectDrift({ sdByFaculty, baselineComparison }) {
    const sdFlags = Object.values(sdByFaculty).some((value) => Number(value) >= 15);
    const baselineFlags = Object.values(baselineComparison).some((item) => {
        return Math.abs(Number(item.delta || 0)) >= 8 || Math.abs(Number(item.residualVsProjection || 0)) >= 10;
    });
    return sdFlags || baselineFlags;
}

function parseThresholdValue(value, fallback) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

async function loadThresholdMap(jobIds) {
    const docs = await BiasThreshold.find({ jobId: { $in: jobIds } }).lean();
    const map = new Map();
    for (const doc of docs) {
        map.set(String(doc.jobId), {
            jobId: String(doc.jobId),
            sdThreshold: parseThresholdValue(doc.sdThreshold, 15),
            deltaThreshold: parseThresholdValue(doc.deltaThreshold, 8),
            residualThreshold: parseThresholdValue(doc.residualThreshold, 10),
            fairnessMinThreshold: parseThresholdValue(doc.fairnessMinThreshold, 0.85),
            enabled: doc.enabled !== false
        });
    }
    return map;
}

function detectDriftWithThresholds({ sdByFaculty, baselineComparison, fairnessIndex, threshold }) {
    if (!threshold || threshold.enabled === false) {
        return {
            driftFlag: false,
            reasons: []
        };
    }

    const reasons = [];

    const maxSd = Object.values(sdByFaculty)
        .map((value) => Number(value))
        .reduce((max, value) => (value > max ? value : max), 0);
    if (maxSd >= threshold.sdThreshold) {
        reasons.push(`sd_exceeds_${threshold.sdThreshold}`);
    }

    const baselineTriggered = Object.values(baselineComparison).some((item) => {
        return Math.abs(Number(item.delta || 0)) >= threshold.deltaThreshold ||
            Math.abs(Number(item.residualVsProjection || 0)) >= threshold.residualThreshold;
    });
    if (baselineTriggered) {
        reasons.push(`baseline_deviation_exceeds_delta_${threshold.deltaThreshold}_or_residual_${threshold.residualThreshold}`);
    }

    if (Number(fairnessIndex) < threshold.fairnessMinThreshold) {
        reasons.push(`fairness_below_${threshold.fairnessMinThreshold}`);
    }

    return {
        driftFlag: reasons.length > 0,
        reasons
    };
}

async function runBiasAudit({ windowDays = 30 } = {}) {
    const fromDate = new Date(Date.now() - (windowDays * 24 * 60 * 60 * 1000));

    const analyses = await ResumeAnalysis.find({
        status: 'completed',
        createdAt: { $gte: fromDate }
    })
        .select('userId jobIds finalOutput.overallScore createdAt')
        .lean();

    const normalized = analyses
        .map((doc) => ({
            userId: doc.userId ? String(doc.userId) : '',
            jobIds: Array.isArray(doc.jobIds) ? doc.jobIds : [],
            score: extractOverallScore(doc.finalOutput),
            createdAt: new Date(doc.createdAt)
        }))
        .filter((row) => row.score !== null && row.jobIds.length);

    if (!normalized.length) {
        return {
            success: true,
            generatedAt: new Date().toISOString(),
            windowDays,
            totalAnalyses: 0,
            jobs: []
        };
    }

    const userIds = Array.from(new Set(normalized.map((row) => row.userId).filter(Boolean)));
    const facultyByUser = await mapUserToFaculty(userIds);

    const pointsByJobFaculty = {};

    for (const row of normalized) {
        const faculty = facultyByUser.get(row.userId) || 'unknown';
        for (const jobId of row.jobIds) {
            if (!pointsByJobFaculty[jobId]) {
                pointsByJobFaculty[jobId] = {};
            }
            if (!pointsByJobFaculty[jobId][faculty]) {
                pointsByJobFaculty[jobId][faculty] = [];
            }
            pointsByJobFaculty[jobId][faculty].push({
                score: row.score,
                createdAt: row.createdAt
            });
        }
    }

    const jobReports = [];
    const thresholdMap = await loadThresholdMap(Object.keys(pointsByJobFaculty));

    for (const [jobId, facultyPoints] of Object.entries(pointsByJobFaculty)) {
        const report = toReportByFaculty(facultyPoints);
        const facultyMeans = Object.values(report.avgByFaculty).map((value) => Number(value));
        const allScores = Object.values(facultyPoints).flat().map((point) => point.score);

        const overallMean = mean(allScores);
        const overallVariance = variance(allScores);
        const minMean = facultyMeans.length ? Math.min(...facultyMeans) : overallMean;
        const maxMean = facultyMeans.length ? Math.max(...facultyMeans) : overallMean;
        const spread = maxMean - minMean;
        const fairnessIndex = Math.max(0, Math.min(1, 1 - (spread / 100)));
        const legacyDriftFlag = detectDrift({
            sdByFaculty: report.sdByFaculty,
            baselineComparison: report.baselineComparison
        });
        const threshold = thresholdMap.get(jobId) || {
            jobId,
            sdThreshold: 15,
            deltaThreshold: 8,
            residualThreshold: 10,
            fairnessMinThreshold: 0.85,
            enabled: true
        };

        const thresholdDecision = detectDriftWithThresholds({
            sdByFaculty: report.sdByFaculty,
            baselineComparison: report.baselineComparison,
            fairnessIndex,
            threshold
        });

        const driftFlag = thresholdDecision.driftFlag || legacyDriftFlag;

        const monitorPayload = {
            jobId,
            avgScoreByFaculty: report.avgByFaculty,
            sdByFaculty: report.sdByFaculty,
            regressionByFaculty: report.regressionByFaculty,
            baselineComparison: report.baselineComparison,
            thresholdUsed: threshold,
            driftReasons: thresholdDecision.reasons,
            variance: round(overallVariance, 4),
            driftFlag
        };

        const governancePayload = {
            jobId,
            avgScore: round(overallMean, 4),
            variance: round(overallVariance, 4),
            fairnessIndex: round(fairnessIndex, 4),
            sdByFaculty: report.sdByFaculty,
            regressionByFaculty: report.regressionByFaculty,
            baselineComparison: report.baselineComparison,
            thresholdUsed: threshold,
            driftReasons: thresholdDecision.reasons,
            driftFlag
        };

        await Promise.all([
            AIMonitorLog.create(monitorPayload),
            AIGovernanceLog.create(governancePayload)
        ]);

        jobReports.push({
            jobId,
            avgScore: governancePayload.avgScore,
            variance: governancePayload.variance,
            fairnessIndex: governancePayload.fairnessIndex,
            driftFlag,
            byFaculty: {
                average: report.avgByFaculty,
                sd: report.sdByFaculty,
                regression: report.regressionByFaculty,
                baselineComparison: report.baselineComparison
            },
            thresholdUsed: threshold,
            driftReasons: thresholdDecision.reasons
        });
    }

    return {
        success: true,
        generatedAt: new Date().toISOString(),
        windowDays,
        totalAnalyses: normalized.length,
        jobs: jobReports
    };
}

function formatDateKey(date) {
    const d = new Date(date);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function buildDateRange(fromDate, toDate) {
    const dates = [];
    const cursor = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate()));
    const end = new Date(Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), toDate.getUTCDate()));

    while (cursor <= end) {
        dates.push(formatDateKey(cursor));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return dates;
}

function rollingAverage(points, index, windowSize = 7) {
    const start = Math.max(0, index - windowSize + 1);
    const slice = points.slice(start, index + 1).map((point) => point.avgScore).filter((value) => value !== null);
    if (!slice.length) {
        return null;
    }
    return round(mean(slice), 2);
}

async function getBiasDailySeries({ days = 30, jobIds = [] } = {}) {
    const safeDays = Math.min(Math.max(parseInt(days, 10) || 30, 1), 365);
    const fromDate = new Date(Date.now() - (safeDays * 24 * 60 * 60 * 1000));
    const toDate = new Date();

    const analyses = await ResumeAnalysis.find({
        status: 'completed',
        createdAt: { $gte: fromDate, $lte: toDate }
    })
        .select('jobIds finalOutput.overallScore createdAt')
        .lean();

    const selectedJobIds = Array.isArray(jobIds)
        ? jobIds.map((jobId) => String(jobId || '').trim()).filter(Boolean)
        : [];

    const dayJobAccumulator = {};

    for (const doc of analyses) {
        const score = extractOverallScore(doc.finalOutput);
        if (score === null) {
            continue;
        }

        const dateKey = formatDateKey(doc.createdAt);
        const docJobIds = Array.isArray(doc.jobIds) ? doc.jobIds : [];
        for (const jobId of docJobIds) {
            const normalizedJobId = String(jobId || '').trim();
            if (!normalizedJobId) continue;
            if (selectedJobIds.length && !selectedJobIds.includes(normalizedJobId)) continue;

            if (!dayJobAccumulator[normalizedJobId]) {
                dayJobAccumulator[normalizedJobId] = {};
            }
            if (!dayJobAccumulator[normalizedJobId][dateKey]) {
                dayJobAccumulator[normalizedJobId][dateKey] = { sum: 0, count: 0 };
            }

            dayJobAccumulator[normalizedJobId][dateKey].sum += score;
            dayJobAccumulator[normalizedJobId][dateKey].count += 1;
        }
    }

    const xAxis = buildDateRange(fromDate, toDate);
    const series = Object.keys(dayJobAccumulator)
        .sort()
        .map((jobId) => {
            const points = xAxis.map((date) => {
                const bucket = dayJobAccumulator[jobId][date];
                if (!bucket || bucket.count === 0) {
                    return {
                        date,
                        avgScore: null,
                        count: 0,
                        baselineMean: null,
                        deltaFromBaseline: null,
                        rolling7: null
                    };
                }

                const avgScore = round(bucket.sum / bucket.count, 2);
                return {
                    date,
                    avgScore,
                    count: bucket.count,
                    baselineMean: null,
                    deltaFromBaseline: null,
                    rolling7: null
                };
            });

            const observed = points.map((point) => point.avgScore).filter((value) => value !== null);
            const baselineMean = observed.length ? round(mean(observed.slice(0, Math.max(1, Math.floor(observed.length * 0.5)))), 2) : null;

            const pointsWithMetrics = points.map((point, index) => {
                if (point.avgScore === null || baselineMean === null) {
                    return {
                        ...point,
                        baselineMean,
                        deltaFromBaseline: null,
                        rolling7: rollingAverage(points, index, 7)
                    };
                }

                return {
                    ...point,
                    baselineMean,
                    deltaFromBaseline: round(point.avgScore - baselineMean, 2),
                    rolling7: rollingAverage(points, index, 7)
                };
            });

            return {
                jobId,
                points: pointsWithMetrics
            };
        });

    return {
        fromDate: fromDate.toISOString(),
        toDate: toDate.toISOString(),
        days: safeDays,
        xAxis,
        series
    };
}

async function getLatestBiasReports({ limit = 20 } = {}) {
    const monitorLogs = await AIMonitorLog.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

    const governanceLogs = await AIGovernanceLog.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

    return {
        monitorLogs,
        governanceLogs
    };
}

module.exports = {
    runBiasAudit,
    getLatestBiasReports,
    getBiasDailySeries
};