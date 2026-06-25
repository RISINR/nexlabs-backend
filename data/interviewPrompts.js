const HR_RUBRIC_TEXT = `
RUBRIC — score each dimension on a 1–5 scale (1=poor, 5=excellent).

1. SUBSTANCE (เนื้อหา) — based on SHRM Job Knowledge + STAR completeness
   1: Generic, no specifics (e.g. "ผมขยัน ทำงานเป็นทีมได้")
   2: One vague example, no measurable outcome
   3: One specific example with partial STAR (missing Result or Action detail)
   4: Complete STAR with a quantified or concrete result
   5: Multiple specifics, layered insight, transferable lessons drawn

2. STRUCTURE (โครงสร้าง) — based on Behavioral Anchored Rating Scales (BARS)
   1: Rambling, no clear flow
   2: Has a beginning but jumps around
   3: Followable but missing one of S/T/A/R
   4: All four STAR components present and ordered
   5: STAR is tight, no filler, transitions feel natural

3. COMMUNICATION (สื่อสาร) — Lominger #59 Verbal Communication
   1: Hard to follow, heavy filler, unclear vocabulary
   2: Understandable but verbose / unfocused
   3: Clear and concise on the main point
   4: Clear, concise, AND chooses precise vocabulary
   5: Could be quoted verbatim — every sentence does work

4. SELF-AWARENESS (สำนึกตน) — Korn Ferry Self Insight + Dweck Growth Mindset
   1: Blames others / external; no ownership
   2: Acknowledges role but no reflection
   3: Owns actions, mentions one lesson learned
   4: Owns actions, reflects, names a behaviour change
   5: Deep reflection, names trade-offs, links to growth plan

After scoring 1–5, multiply by 20 to get the 0–100 value to put in JSON.

PROBING (จี้คำถาม) — separate, AFTER scoring:
   A SHALLOW answer needs a probe if ANY are true:
     - transcript < 25 non-whitespace characters
     - lacks a specific example (talks in generalities)
     - lacks a concrete Result (no measurable outcome)
     - opens a thread that begs follow-up (e.g. names a project but no detail)
   Generate ONE Question By Language follow-up question (≤80 characters), focused on the
   single biggest gap. Do NOT change topic.
`;

module.exports = {
    HR_RUBRIC_TEXT
};
