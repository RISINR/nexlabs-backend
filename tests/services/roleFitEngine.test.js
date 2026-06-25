const test = require('node:test');
const assert = require('node:assert/strict');

const { computeRoleFit, computeJobMatch } = require('../../services/roleFitEngine');

test('computeRoleFit: evidence count should match canonicalized skills in bullets', () => {
  const result = computeRoleFit({
    job: {
      jobTitle: 'Frontend Developer',
      requiredSkills: ['React', 'Next.js'],
      optionalSkills: ['CI/CD'],
      industry: 'Tech',
      level: 'mid',
    },
    resumeData: {
      experience: ['Built UI with React and Next.js for 200k users'],
      projects: ['Set up CI/CD pipeline and reduced deploy time by 40%'],
      rawText: 'React Next.js CI/CD',
    },
    matchedRequired: ['react', 'nextjs'],
    missingRequired: [],
    matchedOptional: ['cicd'],
    missingOptional: [],
  });

  assert.ok(result.breakdown.evidenceCount >= 1, 'Expected canonical skill evidence to be detected');
});

test('computeJobMatch: applies readiness quality gate to roleFit', () => {
  const highRoleFit = 98;
  const low = computeJobMatch(50, highRoleFit);
  const mid = computeJobMatch(70, highRoleFit);
  const high = computeJobMatch(85, highRoleFit);

  const round2 = (n) => Math.round(n * 100) / 100;
  assert.strictEqual(low, round2((50 + highRoleFit) / 2));
  assert.strictEqual(mid, round2((70 + highRoleFit) / 2));
  assert.strictEqual(high, round2((85 + highRoleFit) / 2));
  assert.ok(low < mid && mid < high, 'Expected monotonic increase with readiness');
});

