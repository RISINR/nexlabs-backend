const test = require('node:test');
const assert = require('node:assert/strict');

const {
    normalizeSkill,
    uniqueNormalizedSkills,
    matchSkills
} = require('../../services/skillNormalization');

test('normalizeSkill: returns empty for falsy input', () => {
    assert.equal(normalizeSkill(''), '');
    assert.equal(normalizeSkill(null), '');
    assert.equal(normalizeSkill(undefined), '');
});

test('normalizeSkill: lowercase + strip non-alphanumeric', () => {
    assert.equal(normalizeSkill('JavaScript'), 'javascript');
    assert.equal(normalizeSkill('Node.js'), 'nodejs');
    assert.equal(normalizeSkill('CI/CD'), 'cicd');
    assert.equal(normalizeSkill('Next.js'), 'nextjs');
    assert.equal(normalizeSkill('REST API'), 'restapi');
    assert.equal(normalizeSkill('System Design'), 'systemdesign');
});

test('normalizeSkill: converts + to plus (e.g. C++)', () => {
    assert.equal(normalizeSkill('C++'), 'cplusplus');
});

test('normalizeSkill: maps synonyms to canonical form', () => {
    assert.equal(normalizeSkill('JS'), 'javascript');
    assert.equal(normalizeSkill('reactjs'), 'react');
    assert.equal(normalizeSkill('mongo'), 'mongodb');
    assert.equal(normalizeSkill('postgres'), 'postgresql');
    assert.equal(normalizeSkill('amazon web services'), 'aws');
});

test('uniqueNormalizedSkills: dedupes after normalization', () => {
    const result = uniqueNormalizedSkills(['JS', 'JavaScript', 'js', 'React', 'reactjs']);
    assert.deepEqual(result.sort(), ['javascript', 'react'].sort());
});

test('uniqueNormalizedSkills: skips empty/null', () => {
    const result = uniqueNormalizedSkills(['', null, 'Python', undefined]);
    assert.deepEqual(result, ['python']);
});

test('matchSkills: returns matched + missing', () => {
    const jd = ['JavaScript', 'Docker', 'AWS'];
    const resume = ['js', 'react', 'python'];
    const { matched, missing } = matchSkills(jd, resume);
    assert.deepEqual(matched, ['javascript']);
    assert.deepEqual(missing.sort(), ['aws', 'docker'].sort());
});

test('matchSkills: handles empty inputs', () => {
    assert.deepEqual(matchSkills([], []), { matched: [], missing: [] });
    assert.deepEqual(matchSkills(['Docker'], []), { matched: [], missing: ['docker'] });
    assert.deepEqual(matchSkills([], ['Docker']), { matched: [], missing: [] });
});
