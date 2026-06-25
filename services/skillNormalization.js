const SKILL_SYNONYMS = {
    javascript: ['js', 'java script'],
    typescript: ['ts'],
    react: ['reactjs', 'react.js'],
    nextjs: ['next', 'next.js', 'next js'],
    nodejs: ['node', 'node.js'],
    express: ['expressjs', 'express.js'],
    tailwindcss: ['tailwind', 'tailwind css', 'tailwind-css'],
    mongodb: ['mongo', 'mongo db'],
    postgresql: ['postgres', 'postgresql db', 'postgre sql'],
    aws: ['amazon web services'],
    docker: ['containerization'],
    cicd: ['ci/cd', 'ci cd', 'continuous integration', 'continuous delivery'],
    restapi: ['rest api', 'restful api', 'rest-api'],
    systemdesign: ['system design', 'system-design']
};

function normalizeSkill(skill) {
    if (!skill) {
        return '';
    }

    const base = String(skill)
        .toLowerCase()
        .replace(/[+]/g, 'plus')
        .replace(/[^a-z0-9]/g, '');

    if (!base) {
        return '';
    }

    const synonymEntry = Object.entries(SKILL_SYNONYMS).find(([, values]) =>
        values.some((candidate) => normalizeToken(candidate) === base)
    );

    if (synonymEntry) {
        return synonymEntry[0];
    }

    return base;
}

function normalizeToken(value) {
    return String(value)
        .toLowerCase()
        .replace(/[+]/g, 'plus')
        .replace(/[^a-z0-9]/g, '');
}

function uniqueNormalizedSkills(skills) {
    const seen = new Set();
    const output = [];

    for (const skill of skills || []) {
        const normalized = normalizeSkill(skill);
        if (!normalized || seen.has(normalized)) {
            continue;
        }
        seen.add(normalized);
        output.push(normalized);
    }

    return output;
}

function matchSkills(jdSkills, resumeSkills) {
    const resumeSet = new Set(uniqueNormalizedSkills(resumeSkills));
    const normalizedJdSkills = uniqueNormalizedSkills(jdSkills);

    const matched = [];
    const missing = [];

    for (const skill of normalizedJdSkills) {
        if (resumeSet.has(skill)) {
            matched.push(skill);
        } else {
            missing.push(skill);
        }
    }

    return { matched, missing };
}

module.exports = {
    normalizeSkill,
    normalizeToken,
    uniqueNormalizedSkills,
    matchSkills
};
