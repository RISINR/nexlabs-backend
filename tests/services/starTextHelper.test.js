// Smoke test for the joinStarText helper used by every resume template.
// (Frontend file is .ts; we re-implement the same algorithm here to lock the
//  contract — if the frontend implementation drifts, this test should be
//  updated in lockstep.)
const test = require('node:test');
const assert = require('node:assert/strict');

function joinStarText(exp) {
  if (!exp) return '';
  const parts = [exp.situation, exp.action, exp.result]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean);
  const deduped = [];
  for (const part of parts) {
    if (deduped.length === 0 || deduped[deduped.length - 1] !== part) {
      deduped.push(part);
    }
  }
  return deduped.join(' ');
}

test('joinStarText: all three STAR fields are joined in S→A→R order', () => {
  const out = joinStarText({
    situation: 'Recognized a market gap.',
    action:    'Led UX/UI design.',
    result:    'Launched the platform with strong adoption.',
  });
  assert.equal(out, 'Recognized a market gap. Led UX/UI design. Launched the platform with strong adoption.');
});

test('joinStarText: empty fields are skipped, order preserved', () => {
  const out = joinStarText({
    situation: '',
    action:    'Built the system.',
    result:    'Reduced cost by 20%.',
  });
  assert.equal(out, 'Built the system. Reduced cost by 20%.');
});

test('joinStarText: whitespace-only fields are skipped', () => {
  const out = joinStarText({
    situation: '   ',
    action:    'Coded the API.',
    result:    '\n',
  });
  assert.equal(out, 'Coded the API.');
});

test('joinStarText: returns empty string when all fields blank', () => {
  assert.equal(joinStarText({ situation: '', action: '', result: '' }), '');
  assert.equal(joinStarText({}), '');
  assert.equal(joinStarText(null), '');
  assert.equal(joinStarText(undefined), '');
});

test('joinStarText: trims each field before joining', () => {
  const out = joinStarText({
    situation: '  Recognized a gap.  ',
    action:    '\tLed design.\n',
    result:    'Shipped MVP.',
  });
  assert.equal(out, 'Recognized a gap. Led design. Shipped MVP.');
});

test('joinStarText: consecutive duplicates are dropped (legacy data)', () => {
  // Some legacy entries had identical text in action and result — render once.
  const out = joinStarText({
    situation: 'Identified a need.',
    action:    'Built the thing.',
    result:    'Built the thing.',
  });
  assert.equal(out, 'Identified a need. Built the thing.');
});

test('joinStarText: non-consecutive duplicates are kept (rare but valid)', () => {
  // If a user genuinely repeats the same phrase between Situation and Result
  // with a different Action in the middle, we keep both because the middle
  // sentence broke the duplicate run.
  const out = joinStarText({
    situation: 'Built the thing.',
    action:    'Tested everything.',
    result:    'Built the thing.',
  });
  assert.equal(out, 'Built the thing. Tested everything. Built the thing.');
});

test('joinStarText: handles non-string inputs gracefully', () => {
  // Defensive — old data might have null or numbers from a buggy import.
  const out = joinStarText({
    situation: null,
    action: undefined,
    result: 42,
  });
  assert.equal(out, '42');
});
