const test = require('node:test');
const assert = require('node:assert/strict');

const {
  splitNameFromFullName,
  sortExperiencesByTypeAndYear,
  normalizeAdditionalEducationEntries,
} = require('../services/resumeDataUtils');

test('splitNameFromFullName splits first and last names', () => {
  const result = splitNameFromFullName('Narin Chaiyaporn');
  assert.equal(result.firstName, 'Narin');
  assert.equal(result.lastName, 'Chaiyaporn');
});

test('splitNameFromFullName supports multi-part surnames', () => {
  const result = splitNameFromFullName('Somchai Van Der Berg');
  assert.equal(result.firstName, 'Somchai');
  assert.equal(result.lastName, 'Van Der Berg');
});

test('sortExperiencesByTypeAndYear sorts by type then by latest year desc', () => {
  const input = [
    { id: '1', type: 'work', title: 'Work Old', startDate: '2019', endDate: '2020' },
    { id: '2', type: 'project', title: 'Project New', startDate: '2023', endDate: 'Present' },
    { id: '3', type: 'project', title: 'Project Old', startDate: '2021', endDate: '2021' },
    { id: '4', type: 'camp', title: 'Camp', startDate: '2022', endDate: '2022' },
  ];

  const sorted = sortExperiencesByTypeAndYear(input);
  assert.deepEqual(sorted.map((item) => item.id), ['2', '3', '1', '4']);
});

test('normalizeAdditionalEducationEntries normalizes gpax and coursework', () => {
  const entries = [
    {
      university: 'A University',
      degree: 'BSc',
      major: 'CS',
      graduationYear: '2022',
      gpax: '3.5',
      coursework: ['Algo', 42, 'DB'],
    },
    {
      university: 'B University',
      gpax: 'not-number',
      coursework: null,
    },
  ];

  const normalized = normalizeAdditionalEducationEntries(entries);
  assert.equal(normalized[0].gpax, '3.50');
  assert.deepEqual(normalized[0].coursework, ['Algo', 'DB']);
  assert.equal(normalized[1].gpax, '');
  assert.deepEqual(normalized[1].coursework, []);
});
