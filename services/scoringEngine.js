/**
 * scoringEngine.js — Engine A: Job-Match Scoring
 * ─────────────────────────────────────────────────────────────────────────────
 *  PURPOSE: "How well does this resume fit a SPECIFIC job?"
 *  USED FOR: Candidate ranking in job search, fit-band display (Strong/Good/Fair/Low)
 *
 *  FORMULA: requiredScore×0.7 + optionalScore×0.2 + structureScore×0.1 − penalty
 *  OUTPUT:  0–100 integer, scoreBreakdown { requiredScore, optionalScore, structureScore }
 *
 *  ALIGNMENT WITH ENGINE B (resumeScoringEngine.ts):
 *  ┌─────────────────────┬─────────────────────────────────────────────────────┐
 *  │ Dimension           │ Authoritative source                                │
 *  ├─────────────────────┼─────────────────────────────────────────────────────┤
 *  │ Job-fit ranking     │ Engine A  (primary — used for backend sorting)      │
 *  │ Skills match        │ Engine A  (job-specific binary match)               │
 *  │ STAR/structure      │ Engine A  structureScore → feeds Engine B           │
 *  │                     │ aiStructureScore on upload path                     │
 *  │ Resume quality      │ Engine B  (primary — D1–D5 breakdown + tips)        │
 *  │ Dashboard score     │ Engine B  (student-facing readiness score)          │
 *  │ D3 Evidence         │ Engine B  only (A has no evidence dimension)        │
 *  │ D4 Format/Contact   │ Engine B  only                                      │
 *  │ D5 Education        │ Engine B  only                                      │
 *  └─────────────────────┴─────────────────────────────────────────────────────┘
 *
 *  DO NOT merge these engines. They serve complementary purposes.
 *  Engine A output (scoreBreakdown.structureScore) is piped to Engine B
 *  via ResumeAnalysisUploadPage.tsx → aiStructureScore parameter.
 * ─────────────────────────────────────────────────────────────────────────────
 */

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function safeRatio(numerator, denominator) {
    if (!denominator || denominator <= 0) {
        return 0;
    }
    return numerator / denominator;
}

function calculateScore({
    matchedRequired = [],
    missingRequired = [],
    matchedOptional = [],
    missingOptional = [],
    resumeData = {},
    requiredWeight = 0.7,
    optionalWeight = 0.2,
    structureWeight = 0.1,
    missingRequiredPenaltyWeight = 0.08
}) {
    const requiredTotal = matchedRequired.length + missingRequired.length;
    const optionalTotal = matchedOptional.length + missingOptional.length;

    const requiredScore = requiredTotal > 0
        ? safeRatio(matchedRequired.length, requiredTotal)
        : 1;

    const optionalScore = optionalTotal > 0
        ? safeRatio(matchedOptional.length, optionalTotal)
        : 0;

    // ── structureScore: STAR-quality heuristic (0–1, feeds D2 on upload path) ──
    // Signals:
    //   1. Presence: experience + projects sections exist           (0–0.3)
    //   2. Volume:   total number of experience/project entries     (0–0.3)
    //   3. STAR keywords: action verbs + result words in text       (0–0.4)
    const expEntries  = (resumeData.experience || []).length;
    const projEntries = (resumeData.projects   || []).length;
    const presencePts = ((expEntries > 0 ? 0.15 : 0) + (projEntries > 0 ? 0.15 : 0));

    const volumeRaw   = Math.min(expEntries + projEntries, 6); // cap at 6 entries
    const volumePts   = (volumeRaw / 6) * 0.3;

    const allExpText  = [
        ...(resumeData.experience || []),
        ...(resumeData.projects   || []),
    ].join(' ').toLowerCase();
    const actionVerbs  = (allExpText.match(/\b(built|developed|designed|implemented|optimized|led|improved|created|managed|analyzed|automated|delivered|resolved|increased|reduced|architected|launched|deployed|mentored)\b/g) || []).length;
    const resultWords  = (allExpText.match(/\b(result|outcome|achieved|improved|reduced|increased|impact|successfully|awarded|won|ranked)\b/g) || []).length;
    const starSignals  = Math.min(actionVerbs + resultWords, 10);
    const starPts      = (starSignals / 10) * 0.4;

    const structureScore = clamp(presencePts + volumePts + starPts, 0, 1);

    const missingPenalty = requiredTotal > 0
        ? safeRatio(missingRequired.length, requiredTotal) * missingRequiredPenaltyWeight
        : 0;

    const rawScore =
        (requiredScore * requiredWeight) +
        (optionalScore * optionalWeight) +
        (structureScore * structureWeight) -
        missingPenalty;

    const normalized = clamp(rawScore, 0, 1);
    const score = Math.round((normalized * 100) * 100) / 100;

    return {
        score,
        requiredScore: Number(requiredScore.toFixed(4)),
        optionalScore: Number(optionalScore.toFixed(4)),
        structureScore: Number(structureScore.toFixed(4)),
        missingRequiredPenalty: Number(missingPenalty.toFixed(4))
    };
}

function interpretScore(score) {
    if (score >= 85) {
        return {
            band: 'excellent',
            label: 'Strong Fit',
            summary: 'โปรไฟล์โดยรวมสอดคล้องกับตำแหน่งสูงมาก'
        };
    }

    if (score >= 70) {
        return {
            band: 'good',
            label: 'Good Fit',
            summary: 'มีความสอดคล้องดี แต่ยังมีช่องว่างที่ควรเสริม'
        };
    }

    if (score >= 50) {
        return {
            band: 'fair',
            label: 'Moderate Fit',
            summary: 'มีพื้นฐานที่ใช้ได้ แต่ควรเพิ่มทักษะหลักก่อนสมัคร'
        };
    }

    return {
        band: 'low',
        label: 'Low Fit',
        summary: 'ยังไม่สอดคล้องกับ JD เพียงพอ ควรเร่งปิด skill gap สำคัญ'
    };
}

function calculateRankingScore({
    score,
    missingRequired = []
}) {
    // Ranking score emphasizes penalty for missing required skills.
    const penalty = missingRequired.length * 2;
    const result = clamp(score - penalty, 0, 100);
    return Math.round(result * 100) / 100;
}

module.exports = {
    calculateScore,
    interpretScore,
    calculateRankingScore
};
