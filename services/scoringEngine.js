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

    const structureScore = (
        (resumeData.experience?.length ? 1 : 0) +
        (resumeData.projects?.length ? 1 : 0)
    ) / 2;

    const missingPenalty = requiredTotal > 0
        ? safeRatio(missingRequired.length, requiredTotal) * missingRequiredPenaltyWeight
        : 0;

    const rawScore =
        (requiredScore * requiredWeight) +
        (optionalScore * optionalWeight) +
        (structureScore * structureWeight) -
        missingPenalty;

    const normalized = clamp(rawScore, 0, 1);
    const score = Math.round(normalized * 100);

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
    return clamp(score - penalty, 0, 100);
}

module.exports = {
    calculateScore,
    interpretScore,
    calculateRankingScore
};
