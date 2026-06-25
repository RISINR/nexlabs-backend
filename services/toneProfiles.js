const TONE_PROFILES = {
  professional: {
    label: 'Professional',
    level: 'C1-like recruiter-ready English',
    style: 'Formal, authoritative, concise, and ATS-safe.',
    audience: 'Suitable for corporate, finance, consulting, and traditional industries.',
    rules: [
      'Use precise grammar, controlled sentence structure, and neutral vocabulary.',
      'Prefer strong action verbs, measurable outcomes, and industry-standard terminology.',
      'Keep the output polished and recruiter-safe; avoid slang, filler, or overly casual phrasing.',
      'Preserve quantified evidence, KPIs, metrics, awards, ranks, and time savings.',
    ],
    proficiency: 'Target language quality: C1-like, not native-equivalent.',
  },
  friendly: {
    label: 'Friendly',
    level: 'B2+/C1 conversational professional English',
    style: 'Warm, approachable, and conversational while still recruiter-safe.',
    audience: 'Suitable for startups, creative roles, and tech-forward teams.',
    rules: [
      'Use a lighter, human voice without losing professionalism or credibility.',
      'Keep sentences natural and easy to read; do not over-formalize.',
      'Preserve all numbers, metrics, KPIs, scale indicators, and impact statements.',
      'Do not let the tone change reduce evidence density or measurable outcomes.',
    ],
    proficiency: 'Target language quality: B2+/C1 conversational English.',
  },
  entry: {
    label: 'Entry',
    level: 'B2 supportive English',
    style: 'Clear, encouraging, and simple.',
    audience: 'Suitable for students, fresh graduates, and early-career applicants.',
    rules: [
      'Use short, clear sentences and approachable wording.',
      'Keep the grammar simple and direct.',
      'Preserve concrete details even if the language is simplified.',
      'Avoid complex jargon unless it is clearly supported by the experience.',
    ],
    proficiency: 'Target language quality: B2 supportive English.',
  },
  experienced: {
    label: 'Experienced',
    level: 'C1/C2 impact-first English',
    style: 'Confident, results-driven, and leadership-oriented.',
    audience: 'Suitable for mid-level to senior professionals.',
    rules: [
      'Use concise high-density phrasing with strong impact verbs.',
      'Emphasise measurable impact, domain expertise, and strategic thinking.',
      'Keep the language authoritative but natural.',
      'Preserve evidence and avoid inflating claims beyond the source material.',
    ],
    proficiency: 'Target language quality: C1/C2 impact-first English.',
  },
};

function formatToneInstruction(tone = 'professional', context = 'general') {
  const key = String(tone || '').toLowerCase();
  const profile = TONE_PROFILES[key] || TONE_PROFILES.professional;
  const scope = String(context || 'general').toLowerCase();
  let contextInstruction = '';

  if (scope === 'summary') {
    contextInstruction = 'For the professional summary, write one polished recruiter-facing paragraph that leads with the candidate\'s value proposition, role fit, and measurable impact while staying concise.';
  } else if (scope === 'experience') {
    contextInstruction = 'For STAR experience bullets, keep each field compact, evidence-rich, and easy for recruiters to scan quickly.';
  }

  return [
    `${profile.label}: ${profile.level}.`,
    profile.style,
    profile.audience,
    profile.proficiency,
    contextInstruction,
    'Rules:',
    ...profile.rules.map((rule) => `- ${rule}`),
  ].filter(Boolean).join(' ');
}

module.exports = {
  TONE_PROFILES,
  formatToneInstruction,
};
