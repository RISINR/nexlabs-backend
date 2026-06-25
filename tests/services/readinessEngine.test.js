const test = require('node:test');
const assert = require('node:assert/strict');

const { computeReadiness } = require('../../services/readinessEngine');

test('computeReadiness: returns 0..100 and breakdown', () => {
  const res = computeReadiness({
    resumeText: 'Improved conversion by 35% and reduced latency from 800ms to 120ms. Reached 99.9% uptime.',
    resumeDetails: {
      textStats: { wordCount: 450 },
      contact: { emails: ['a@b.com'], phones: ['+66 123 456 789'] },
      cleanedPreview: '',
      rawPreview: '',
    },
    resumeData: {
      skills: ['React', 'TypeScript', 'Next.js', 'CI/CD', 'AWS', 'PostgreSQL', 'Docker'],
      experience: ['Built a service that improved performance by 50% for 250k requests/day'],
      projects: ['Developed a platform deployed to 10k users'],
      education: ['BSc Computer Science, GPAX 3.45'],
    },
  });

  assert.ok(res.readiness >= 0 && res.readiness <= 100);
  assert.ok(res.breakdown);
  assert.ok(typeof res.breakdown.structure === 'number');
  assert.ok(typeof res.breakdown.evidence === 'number');
  assert.ok(typeof res.breakdown.format === 'number');
  assert.ok(typeof res.breakdown.education === 'number');
  assert.ok(typeof res.breakdown.skills === 'number');
});

test('computeReadiness: evidence grows with quantified entities', () => {
  const low = computeReadiness({
    resumeText: 'Built internal tools for the team.',
    resumeDetails: { textStats: { wordCount: 250 }, contact: { emails: [], phones: [] } },
    resumeData: { skills: ['React'], experience: ['Built tool'], projects: [], education: [] },
  });
  const high = computeReadiness({
    resumeText: 'Improved conversion by 20% and served 200k users. Reduced latency from 800ms to 120ms.',
    resumeDetails: { textStats: { wordCount: 250 }, contact: { emails: [], phones: [] } },
    resumeData: { skills: ['React'], experience: ['Improved conversion by 20%'], projects: [], education: [] },
  });

  assert.ok(high.breakdown.evidence > low.breakdown.evidence);
});

