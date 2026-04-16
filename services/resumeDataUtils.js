const TYPE_ORDER = {
  project: 0,
  work: 1,
  camp: 2,
  competition: 3,
};

function extractYear(value) {
  const match = String(value || '').match(/(19|20)\d{2}/g);
  if (!match || match.length === 0) return 0;
  return Number(match[match.length - 1]);
}

function splitNameFromFullName(fullName) {
  const raw = String(fullName || '').trim();
  if (!raw) return { firstName: '', lastName: '' };

  const parts = raw.split(/\s+/);
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
  };
}

function sortExperiencesByTypeAndYear(items) {
  if (!Array.isArray(items)) return [];

  return [...items].sort((a, b) => {
    const typeA = TYPE_ORDER[a?.type] ?? 99;
    const typeB = TYPE_ORDER[b?.type] ?? 99;
    if (typeA !== typeB) return typeA - typeB;

    const yearA = Math.max(extractYear(a?.startDate), extractYear(a?.endDate));
    const yearB = Math.max(extractYear(b?.startDate), extractYear(b?.endDate));
    if (yearA !== yearB) return yearB - yearA;

    return String(a?.title || '').localeCompare(String(b?.title || ''));
  });
}

function normalizeAdditionalEducationEntries(entries) {
  if (!Array.isArray(entries)) return [];

  return entries.map((entry) => {
    const gpaxRaw = String(entry?.gpax || '').trim();
    const gpaxNum = Number(gpaxRaw);

    return {
      university: typeof entry?.university === 'string' ? entry.university : '',
      degree: typeof entry?.degree === 'string' ? entry.degree : '',
      major: typeof entry?.major === 'string' ? entry.major : '',
      graduationYear: typeof entry?.graduationYear === 'string' ? entry.graduationYear : '',
      gpax: gpaxRaw === '' || Number.isNaN(gpaxNum) ? '' : gpaxNum.toFixed(2),
      coursework: Array.isArray(entry?.coursework)
        ? entry.coursework.filter((item) => typeof item === 'string')
        : [],
    };
  });
}

module.exports = {
  splitNameFromFullName,
  sortExperiencesByTypeAndYear,
  normalizeAdditionalEducationEntries,
};
