/**
 * Lightweight text metrics used by readiness/role-fit heuristics.
 * Keep this file dependency-free and CommonJS.
 */

function uniq(arr) {
  return Array.from(new Set(arr));
}

function extractQuantifiedEntities(text) {
  const input = String(text || '');
  if (!input) return [];

  const out = [];

  const pushMatches = (re) => {
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(input))) {
      const s = String(m[0] || '').trim();
      if (s) out.push(s);
    }
  };

  // Percentages / coverage / accuracy
  pushMatches(/\d{1,3}(?:[.,]\d+)?\s*(?:%|percent|percentage)/giu);

  // Ranges / before-after
  pushMatches(/\bfrom\s+\d{1,4}(?:[.,]\d+)?\s+to\s+\d{1,4}(?:[.,]\d+)?\b|\b\d{1,4}(?:[.,]\d+)?\s*(?:to|-|->|→)\s*\d{1,4}(?:[.,]\d+)?\b/giu);

  // Compact suffix numbers: 4k, 2.5M
  pushMatches(/\b\d+(?:[.,]\d+)?\s*[kKmM]\+?\b/giu);

  // Counts with nouns
  pushMatches(/\b\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?\s*(?:users|customers|clients|teams|members|students|requests|transactions|records|applicants|projects|repos|downloads)\b/giu);

  // Ratings / scores
  pushMatches(/\b\d+(?:[.,]\d+)?\s*\/\s*\d+\b|\b(?:rating|score|nps)\s*(?:of\s*)?\d+(?:[.,]\d+)?%?\b/giu);

  // Rank-ish
  pushMatches(/\btop\s*\d+\b|\b(?:1st|2nd|3rd|first|second|third)\s+(?:place|rank)\b|\b(finalist|winner|runner-up)\b/giu);

  // KPI keywords
  pushMatches(/\b(kpi|metric|metrics|conversion rate|retention|churn|coverage|accuracy|latency|uptime)\b/giu);

  return uniq(out);
}

module.exports = { extractQuantifiedEntities };

