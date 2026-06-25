const test = require('node:test');
const assert = require('node:assert/strict');

const {
    calculateScore,
    interpretScore,
    calculateRankingScore
} = require('../../services/scoringEngine');

test('calculateScore: perfect match → high score', () => {
    // With rich experience text, structureScore approaches 1.0 → near 100
    const result = calculateScore({
        matchedRequired: ['react', 'node'],
        missingRequired: [],
        matchedOptional: ['docker'],
        missingOptional: [],
        resumeData: {
            experience: ['Built a scalable backend that increased performance by 50% and reduced latency'],
            projects:   ['Developed a React app deployed to 5000 users with improved conversion rate']
        }
    });
    // requiredScore=1, optionalScore=1, structureScore≈1 → score ≈ 100
    assert.ok(result.score >= 95, `Expected score ≥ 95, got ${result.score}`);
    assert.equal(result.requiredScore, 1);
    assert.equal(result.missingRequiredPenalty, 0);
});

test('calculateScore: zero match required → very low score', () => {
    const result = calculateScore({
        matchedRequired: [],
        missingRequired: ['react', 'node', 'aws'],
        matchedOptional: [],
        missingOptional: [],
        resumeData: {}
    });
    // requiredScore=0, structureScore=0, penalty=1*0.08
    assert.equal(result.score, 0);
});

test('calculateScore: half-match required', () => {
    const result = calculateScore({
        matchedRequired: ['react', 'node'],
        missingRequired: ['aws', 'docker'],
        matchedOptional: [],
        missingOptional: [],
        resumeData: { experience: [{}], projects: [{}] }
    });
    // 0.5*0.7 + 0*0.2 + 0.4*0.1 - 0.5*0.08 = 0.35 + 0.04 - 0.04 = 0.35 → 35
    // (structureScore=0.4: presence 0.3 + volume 2/6*0.3=0.1, no STAR keywords in empty objects)
    assert.equal(result.score, 35);
});

test('calculateScore: structure boost when has experience+projects', () => {
    const noStructure = calculateScore({
        matchedRequired: ['x'],
        missingRequired: [],
        resumeData: {}
    });
    const withStructure = calculateScore({
        matchedRequired: ['x'],
        missingRequired: [],
        resumeData: { experience: [{}], projects: [{}] }
    });
    assert.ok(withStructure.score > noStructure.score);
});

test('calculateScore: handles no required (returns 1 by convention)', () => {
    const result = calculateScore({
        matchedRequired: [],
        missingRequired: [],
        resumeData: { experience: [{}], projects: [{}] }
    });
    assert.equal(result.requiredScore, 1);
});

test('interpretScore: bands', () => {
    assert.equal(interpretScore(95).band, 'excellent');
    assert.equal(interpretScore(85).band, 'excellent');
    assert.equal(interpretScore(75).band, 'good');
    assert.equal(interpretScore(60).band, 'fair');
    assert.equal(interpretScore(20).band, 'low');
});

test('calculateRankingScore: penalizes missing required', () => {
    const noMissing = calculateRankingScore({ score: 80, missingRequired: [] });
    const oneMissing = calculateRankingScore({ score: 80, missingRequired: ['react'] });
    const threeMissing = calculateRankingScore({ score: 80, missingRequired: ['a', 'b', 'c'] });

    assert.equal(noMissing, 80);
    assert.equal(oneMissing, 78);
    assert.equal(threeMissing, 74);
});

test('calculateRankingScore: clamps at 0', () => {
    const result = calculateRankingScore({ score: 5, missingRequired: ['a', 'b', 'c', 'd', 'e'] });
    assert.equal(result, 0);
});
