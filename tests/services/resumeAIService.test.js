const test = require('node:test');
const assert = require('node:assert/strict');

// ─── Stub @google/generative-ai before requiring the service ──────────────
// The stub returns whatever the next-queued response is, captures the prompts
// it was given, and lets each test reset the queue for the scenario it
// wants to exercise.

const fakeGeminiState = {
  responses: [],
  prompts: [],
};

function queueResponses(...texts) {
  fakeGeminiState.responses = [...texts];
  fakeGeminiState.prompts = [];
}

const sdkPath = require.resolve('@google/generative-ai');
require.cache[sdkPath] = {
  id: sdkPath,
  filename: sdkPath,
  loaded: true,
  exports: {
    GoogleGenerativeAI: class {
      getGenerativeModel() {
        return {
          async generateContent({ contents }) {
            const promptText = contents?.[0]?.parts?.[0]?.text || '';
            fakeGeminiState.prompts.push(promptText);

            if (fakeGeminiState.responses.length === 0) {
              throw new Error('Gemini stub: no response queued');
            }
            const next = fakeGeminiState.responses.shift();
            if (next instanceof Error) throw next;

            return {
              response: {
                text: () => next,
              },
            };
          },
        };
      }
    },
  },
};

process.env.GEMINI_API_KEY = 'test-key';

// Lazy-require AFTER the SDK has been stubbed
delete require.cache[require.resolve('../../services/resumeAIService')];
const svc = require('../../services/resumeAIService');

// ─── improveExperienceDescription ──────────────────────────────────────────

const baseExp = {
  title: 'AI Chatbot',
  role: 'Team Lead',
  organization: 'Tech Lab',
  startDate: '2023',
  endDate: '2024',
  situation: 'I built a chatbot',
  action: 'I coded it in python',
  result: 'It works fine',
};
const baseCtx = {
  profession: 'Backend Developer',
  experienceType: 'project',
  tone: 'professional',
  wordLimit: 'balanced',
};

test('improveExperienceDescription: returns improved STAR on first-attempt success', async () => {
  queueResponses(JSON.stringify({
    situation: 'Identified a recurring support workload that demanded an automated assistant.',
    action: 'Architected and shipped a Python NLP chatbot integrated into the support workflow.',
    result: 'Cut average response time by 38% and freed 15 engineering hours each week.',
  }));

  const out = await svc.improveExperienceDescription(baseExp, baseCtx);

  assert.match(out.situation, /Identified a recurring/);
  assert.match(out.action,    /Architected and shipped/);
  assert.match(out.result,    /Cut average response time/);
  assert.equal(out._meta.fieldStatus.situation, 'ai');
  assert.equal(out._meta.fieldStatus.action,    'ai');
  assert.equal(out._meta.fieldStatus.result,    'ai');
  assert.equal(out._meta.retried, false);
  assert.equal(fakeGeminiState.prompts.length, 1, 'should not retry on success');
});

test('improveExperienceDescription: retries when first attempt has an empty field', async () => {
  queueResponses(
    // Attempt 1: situation is empty
    JSON.stringify({
      situation: '',
      action: 'Some action',
      result: 'Some result',
    }),
    // Attempt 2: full result
    JSON.stringify({
      situation: 'Diagnosed a workflow gap blocking user onboarding.',
      action: 'Designed and shipped a Python service to streamline onboarding.',
      result: 'Reduced onboarding time by 40% across the team.',
    }),
  );

  const out = await svc.improveExperienceDescription(baseExp, baseCtx);

  assert.match(out.situation, /Diagnosed/);
  assert.equal(out._meta.fieldStatus.situation, 'ai');
  assert.equal(out._meta.fieldStatus.action,    'ai');
  assert.equal(out._meta.fieldStatus.result,    'ai');
  assert.equal(out._meta.retried, true);
  assert.equal(fakeGeminiState.prompts.length, 2);
  assert.match(fakeGeminiState.prompts[1], /CRITICAL/i,
    'retry prompt should include the stricter "CRITICAL" instruction');
});

test('suggestAdditionalInfoSection: scans the resume snapshot and returns structured items', async () => {
  queueResponses(JSON.stringify({
    items: [
      { name: 'AWS Certified Solutions Architect', issuer: 'Amazon Web Services', year: '2024' },
    ],
    evidenceHits: ['AWS migration work'],
    confidence: 0.89,
    fallbackUsed: false,
  }));

  const out = await svc.suggestAdditionalInfoSection({
    activeSection: 'certifications',
    resumeSnapshot: {
      basicInfo: {
        fullName: 'Jane Doe',
        professionalTitle: 'Backend Developer',
        location: 'Bangkok, Thailand',
      },
      experiences: [
        {
          title: 'Cloud Migration Project',
          organization: 'Tech Lab',
          action: 'Migrated infrastructure to AWS and improved deployment reliability.',
          result: 'Cut deployment time by 20%.',
        },
      ],
      certifications: [],
      languages: [],
      awards: [],
      interests: [],
    },
    tone: 'professional',
    maxItems: 5,
  });

  assert.equal(out.section, 'certifications');
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].name, 'AWS Certified Solutions Architect');
  assert.equal(out.fallbackUsed, false);
  assert.match(fakeGeminiState.prompts[0], /Certifications \/ Courses/);
  assert.match(fakeGeminiState.prompts[0], /full resume snapshot/i);
});

test('improveExperienceDescription: throws clear error when both attempts echo user input verbatim', async () => {
  // Both attempts echo the user's exact input
  const echo = JSON.stringify({
    situation: baseExp.situation,
    action:    baseExp.action,
    result:    baseExp.result,
  });
  queueResponses(echo, echo);

  await assert.rejects(
    () => svc.improveExperienceDescription(baseExp, baseCtx),
    (err) => {
      assert.match(err.message, /could not improve|same content/i);
      return true;
    },
  );
  assert.equal(fakeGeminiState.prompts.length, 2, 'should retry once');
});

test('improveExperienceDescription: partial echo — at least one field improved → succeeds with mixed fieldStatus', async () => {
  queueResponses(
    // Attempt 1: situation echoed, action+result improved → triggers retry
    JSON.stringify({
      situation: baseExp.situation,
      action:    'Engineered a Python NLP pipeline with rigorous evaluation.',
      result:    'Boosted automated resolution rate to 71%.',
    }),
    // Attempt 2: situation still echoed, action+result preserved
    JSON.stringify({
      situation: baseExp.situation,
      action:    'Engineered a Python NLP pipeline with rigorous evaluation.',
      result:    'Boosted automated resolution rate to 71%.',
    }),
  );

  const out = await svc.improveExperienceDescription(baseExp, baseCtx);

  assert.equal(out._meta.fieldStatus.situation, 'fallback_original');
  assert.equal(out._meta.fieldStatus.action,    'ai');
  assert.equal(out._meta.fieldStatus.result,    'ai');
  assert.equal(out._meta.retried, true);
  // The fallback substitutes the user's original Situation
  assert.equal(out.situation, baseExp.situation);
});

test('improveExperienceDescription: retries on malformed JSON in attempt 1', async () => {
  queueResponses(
    'not even close to JSON ¯\\_(ツ)_/¯',
    JSON.stringify({
      situation: 'Recovered from a malformed AI response by retrying.',
      action: 'Hardened the resume polish service with a retry layer.',
      result: 'Eliminated silent fallbacks that confused users.',
    }),
  );

  const out = await svc.improveExperienceDescription(baseExp, baseCtx);

  assert.match(out.situation, /Recovered from/);
  assert.equal(out._meta.retried, true);
});

test('improveExperienceDescription: throws when both attempts fail to return parseable JSON', async () => {
  queueResponses('garbage 1', 'garbage 2');

  await assert.rejects(
    () => svc.improveExperienceDescription(baseExp, baseCtx),
    /empty STAR fields|could not improve/i,
  );
});

test('improveExperienceDescription: per-field empty fallback uses ORIGINAL user text (not echoed value)', async () => {
  // Attempt 1 has empty action AND result — retry should fix
  queueResponses(
    JSON.stringify({
      situation: 'Polished situation text.',
      action: '',
      result: '',
    }),
    // Attempt 2 still leaves action+result blank → those fall back to the user input
    JSON.stringify({
      situation: 'Polished situation text.',
      action: '',
      result: '',
    }),
  );

  const out = await svc.improveExperienceDescription(baseExp, baseCtx);
  assert.match(out.situation, /Polished situation/);
  assert.equal(out.action, baseExp.action, 'empty AI action should fall back to user input');
  assert.equal(out.result, baseExp.result, 'empty AI result should fall back to user input');
  assert.equal(out._meta.fieldStatus.situation, 'ai');
  assert.equal(out._meta.fieldStatus.action,    'fallback_original');
  assert.equal(out._meta.fieldStatus.result,    'fallback_original');
});

// ─── resolveWordLimit aliases ──────────────────────────────────────────────

test('improveExperienceDescription: tone+charLimit are reflected in the prompt', async () => {
  queueResponses(JSON.stringify({
    situation: 'OK situation.',
    action:    'OK action.',
    result:    'OK result.',
  }));

  await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    tone: 'friendly',
    charLimit: 'detailed', // 150 non-whitespace chars (max 225 with 1.5×)
  });

  const prompt = fakeGeminiState.prompts[0];
  assert.match(prompt, /Warm, approachable/i, 'friendly tone instruction should appear');
  assert.match(prompt, /target 150/i, 'prompt should mention the char target');
  assert.match(prompt, /120–225 NON-WHITESPACE CHARACTERS/i, 'prompt should bound to 0.8×–1.5× char window');
  assert.match(prompt, /spaces, tabs, and newlines do NOT count/i,
    'prompt must clarify whitespace exclusion (mirrors the textarea badge)');
});

test('improveExperienceDescription: friendly tone preserves quantified evidence in the prompt', async () => {
  queueResponses(JSON.stringify({
    situation: 'Understood the support bottleneck.',
    action: 'Built a friendlier chatbot workflow.',
    result: 'Reduced response time by 38% and saved 15 hours per week.',
  }));

  await svc.improveExperienceDescription(
    {
      ...baseExp,
      situation: 'Support requests were growing quickly.',
      action: 'We handled them manually.',
      result: 'Cut response time by 38% and saved 15 hours per week.',
    },
    {
      ...baseCtx,
      tone: 'friendly',
      charLimit: 'balanced',
    }
  );

  const prompt = fakeGeminiState.prompts[0];
  assert.match(prompt, /Warm, approachable/i, 'friendly tone instruction should appear');
  assert.match(prompt, /Preserve all quantified evidence/i, 'prompt should preserve metrics and KPI facts');
  assert.match(prompt, /Friendly tone must not reduce measurable evidence/i,
    'prompt should state that friendly tone cannot reduce evidence');
});

test('improveExperienceDescription: falls back to original STAR when friendly polish lowers quantified evidence score', async () => {
  queueResponses(JSON.stringify({
    situation: 'Support requests were growing quickly.',
    action: 'Made the chatbot friendlier and easier to read.',
    result: 'Improved the workflow for the team.',
  }));

  const out = await svc.improveExperienceDescription(
    {
      ...baseExp,
      action: 'Built a chatbot workflow.',
      result: 'Cut response time by 38% and saved 15 hours per week.',
    },
    {
      ...baseCtx,
      tone: 'friendly',
      charLimit: 'balanced',
    }
  );

  assert.equal(out.action, 'Built a chatbot workflow.');
  assert.equal(out.result, 'Cut response time by 38% and saved 15 hours per week.');
  assert.equal(out._meta.finalEvidenceScore, out._meta.originalEvidenceScore);
});

test('improveExperienceDescription: concise charLimit → 60 chars per field (window 48–90)', async () => {
  queueResponses(JSON.stringify({
    situation: 'OK situation.',
    action:    'OK action.',
    result:    'OK result.',
  }));

  await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    charLimit: 'concise',
  });

  // 60 × 0.8 = 48, 60 × 1.5 = 90
  assert.match(fakeGeminiState.prompts[0], /target 60/i);
  assert.match(fakeGeminiState.prompts[0], /48–90 NON-WHITESPACE CHARACTERS/i);
});

test('improveExperienceDescription: balanced charLimit → 100 chars per field (window 80–150)', async () => {
  queueResponses(JSON.stringify({
    situation: 'OK situation.',
    action:    'OK action.',
    result:    'OK result.',
  }));

  await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    charLimit: 'balanced',
  });

  assert.match(fakeGeminiState.prompts[0], /target 100/i);
  assert.match(fakeGeminiState.prompts[0], /80–150 NON-WHITESPACE CHARACTERS/i);
});

test("improveExperienceDescription: legacy 'wordLimit' field still works (forwarded to char resolver)", async () => {
  // Older frontend builds send `wordLimit` in the request body. The backend
  // accepts it as a synonym for `charLimit` so we don't break in-flight clients.
  queueResponses(JSON.stringify({
    situation: 'OK situation.',
    action:    'OK action.',
    result:    'OK result.',
  }));

  await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    wordLimit: 'detailed',
  });

  assert.match(fakeGeminiState.prompts[0], /target 150/i);
});

test("improveExperienceDescription: legacy 'medium' alias maps to balanced (100 chars)", async () => {
  queueResponses(JSON.stringify({
    situation: 'OK situation.',
    action:    'OK action.',
    result:    'OK result.',
  }));

  await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    charLimit: 'medium',
  });

  assert.match(fakeGeminiState.prompts[0], /target 100/i);
});

// ─── Char-budget enforcement (post-process) ────────────────────────────────

test('improveExperienceDescription: oversized AI output triggers per-field compression call', async () => {
  // Repro of user's bug: user picks Concise (60 chars) but Gemini returns ~120+
  // (well past the 1.5× = 90 char ceiling). Enforcement pass should kick in.
  const charCount = (s) => String(s || '').replace(/\s+/g, '').length;
  const oversized = 'Identified critical market void for sustainable e-commerce platform demanding strategic product design leadership innovation';
  assert.ok(charCount(oversized) > 90, 'fixture must exceed 60 × 1.5 = 90');

  queueResponses(
    // Initial improve call returns oversized fields
    JSON.stringify({
      situation: oversized,
      action:    oversized,
      result:    oversized,
    }),
    // 3 compression calls (one per field), each returns a tighter version
    'Identified key gap in sustainable e-commerce design.',     // ~44 chars
    'Led strategic UX/UI redesign with the design team.',       // ~42 chars
    'Launched the platform; gained 500+ vendor signups fast.',  // ~46 chars
  );

  const out = await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    charLimit: 'concise', // 60 chars → max 90 (1.5×)
  });

  assert.ok(charCount(out.situation) <= 90, `situation ${charCount(out.situation)} must be ≤ 90`);
  assert.ok(charCount(out.action)    <= 90, `action ${charCount(out.action)} must be ≤ 90`);
  assert.ok(charCount(out.result)    <= 90, `result ${charCount(out.result)} must be ≤ 90`);
  // Should have called Gemini 4 times: 1 initial + 3 compressions
  assert.equal(fakeGeminiState.prompts.length, 4);
  // Each compression prompt should mention the per-field length budget
  for (let i = 1; i < 4; i++) {
    assert.match(fakeGeminiState.prompts[i], /Rewrite this single resume STAR/i);
    assert.match(fakeGeminiState.prompts[i], /≤ 90 non-whitespace characters/i);
  }
});

test('improveExperienceDescription: AI output WITHIN 1.5× window does NOT trigger compression', async () => {
  // The 1.5× window is the whole point of this loosening — Gemini's natural
  // ~85-char output for Concise (60) should now pass through without an extra
  // compression call (both faster and preserves quality).
  const charCount = (s) => String(s || '').replace(/\s+/g, '').length;
  const within = JSON.stringify({
    situation: 'Identified critical scaling bottleneck across the order pipeline.',  // ~57 chars
    action:    'Led API migration to a distributed event-driven model with team.',   // ~57 chars
    result:    'Cut p99 latency by 60% and reduced error rate by 35% in services.',  // ~57 chars
  });
  queueResponses(within);

  const out = await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    charLimit: 'concise', // target 60, max 90
  });

  // Each field is between 48 (min) and 90 (max).
  for (const field of ['situation', 'action', 'result']) {
    const cc = charCount(out[field]);
    assert.ok(cc >= 48 && cc <= 90, `${field} ${cc} must be in 48–90 window`);
  }
  assert.equal(fakeGeminiState.prompts.length, 1, 'no compression call needed when fields already fit the loosened window');
});

test('improveExperienceDescription: hard-truncates if Gemini compression still overshoots', async () => {
  const charCount = (s) => String(s || '').replace(/\s+/g, '').length;
  const oversized = 'a'.repeat(200); // 200 chars no-space
  queueResponses(
    JSON.stringify({ situation: oversized, action: 'Short.', result: 'Short.' }),
    // Compression call still returns oversized — fallback truncation must kick in
    oversized,
  );

  const out = await svc.improveExperienceDescription(baseExp, {
    ...baseCtx,
    charLimit: 'concise', // target 60, max 90
  });

  // Even though Gemini failed, post-process truncate guarantees the budget.
  assert.ok(charCount(out.situation) <= 90,
    `situation ${charCount(out.situation)} must be ≤ 90 even when Gemini overshoots`);
});

test('approxWordsForChars / max-words guard: detailed (150 chars) → 30 / 45 words', async () => {
  // The 1.5× window is 225 chars → ~45 words upper bound.
  queueResponses(JSON.stringify({
    situation: 'OK.',
    action:    'OK.',
    result:    'OK.',
  }));
  await svc.improveExperienceDescription(baseExp, { ...baseCtx, charLimit: 'detailed' });
  assert.match(fakeGeminiState.prompts[0], /approximately 30 English words/i);
  assert.match(fakeGeminiState.prompts[0], /never more than 45 words/i);
});

// ─── improveProfessionalSummary ────────────────────────────────────────────

// Helper: count non-whitespace characters (mirrors backend countCharsNoSpace + frontend badge)
const charCount = (s) => String(s || '').replace(/\s+/g, '').length;

test('improveProfessionalSummary: returns improved English summary in 250–350 char window', async () => {
  // First Gemini response is already in the 250–350 char window, so the
  // length-normalisation rewrite step doesn't fire.
  // We need ~290 non-whitespace chars. Build a string of exactly 290 chars.
  const filler = 'a'.repeat(290);
  const polishedSummary = `Senior backend engineer building distributed systems. ${filler}`;
  // The polished output's non-whitespace char count needs to be in [250, 350].
  // Verify our test fixture before running:
  assert.ok(charCount(polishedSummary) >= 250 && charCount(polishedSummary) <= 350,
    `fixture char count ${charCount(polishedSummary)} must be in 250–350 to skip rewrite`);

  queueResponses(polishedSummary);

  const out = await svc.improveProfessionalSummary('I am a developer who likes coding', {
    role: 'Backend Developer',
    skills: ['Node.js', 'PostgreSQL'],
    tone: 'professional',
  });

  const cc = charCount(out);
  assert.ok(cc >= 250 && cc <= 350, `output char count ${cc} should be in 250–350 window`);
  assert.ok(!/[฀-๿]/.test(out), 'output should be English-only');
  assert.equal(fakeGeminiState.prompts.length, 1, 'in-window output should not trigger rewrite');
});

test('improveProfessionalSummary: prompt asks for 250–350 NON-WHITESPACE CHARACTERS by default', async () => {
  const polished = `Senior backend engineer crafting reliable distributed platforms. ${'b'.repeat(280)}`;
  assert.ok(charCount(polished) >= 250 && charCount(polished) <= 350, 'fixture must be in window');
  queueResponses(polished);

  await svc.improveProfessionalSummary('I am a developer who likes coding', {
    role: 'Backend Developer',
    tone: 'professional',
  });

  const prompt = fakeGeminiState.prompts[0];
  assert.match(prompt, /approximately 300 NON-WHITESPACE characters/i, 'prompt should target 300 chars');
  assert.match(prompt, /between 250 and 350 non-whitespace characters/i, 'prompt should bound to 250–350 chars');
  assert.match(prompt, /spaces and newlines do NOT count/i, 'prompt must clarify whitespace exclusion');
  assert.match(prompt, /professional summary, write one polished recruiter-facing paragraph/i);
});

test('improveProfessionalSummary: short draft (~150 chars) triggers EXPAND rewrite into 250–350 window', async () => {
  // Simulate the scenario from the user's screenshot — short draft.
  const draft150 =
    'Passionate designer crafting user-centered products that drive engagement and results.';
  // ~80 chars; well below the 250 minimum.
  assert.ok(charCount(draft150) < 250, 'fixture must be below the 250 minimum');

  // 1) AI's first attempt: returns slightly longer but still short.
  const tooShort = `Skilled designer focused on user experience. ${'c'.repeat(120)}`; // ~160 chars no-space
  assert.ok(charCount(tooShort) < 250, 'attempt-1 fixture must still be short to force rewrite');
  // 2) Rewrite attempt expands to ~290 chars.
  const expanded = `Senior product designer with proven track record of crafting user-centered experiences. ${'d'.repeat(220)}`;
  assert.ok(charCount(expanded) >= 250 && charCount(expanded) <= 350, 'attempt-2 fixture must be in window');

  queueResponses(tooShort, expanded);

  const out = await svc.improveProfessionalSummary(draft150, {
    role: 'UX Designer',
    skills: ['Figma', 'User Research', 'Design Systems'],
    tone: 'professional',
  });

  const cc = charCount(out);
  assert.ok(cc >= 250 && cc <= 350, `final char count ${cc} should be in 250–350 window`);
  assert.equal(fakeGeminiState.prompts.length, 2, 'should issue improve + rewrite prompts');
  assert.match(fakeGeminiState.prompts[1], /between 250 and 350 non-whitespace characters/i);
  assert.match(fakeGeminiState.prompts[1], /must EXPAND/);
});

test('improveProfessionalSummary: oversized draft triggers SHORTEN rewrite back into 250–350 window', async () => {
  // Build a long draft (~600 non-whitespace chars).
  const draftLong = 'Engineering leader crafting scalable distributed systems. ' + 'e'.repeat(550);
  assert.ok(charCount(draftLong) > 350, 'fixture must exceed the 350 maximum');

  // 1) Improve step returns 500 chars — still oversized.
  const tooLong = `Engineering leader. ${'f'.repeat(500)}`;
  assert.ok(charCount(tooLong) > 350);
  // 2) Rewrite trims to ~280 chars.
  const trimmed = `Engineering leader. ${'g'.repeat(280)}`;
  assert.ok(charCount(trimmed) >= 250 && charCount(trimmed) <= 350);

  queueResponses(tooLong, trimmed);

  await svc.improveProfessionalSummary(draftLong, {
    role: 'Engineering Manager',
    tone: 'professional',
  });

  assert.equal(fakeGeminiState.prompts.length, 2, 'oversized draft should trigger rewrite');
  assert.match(fakeGeminiState.prompts[1], /must SHORTEN/);
  assert.match(fakeGeminiState.prompts[1], /between 250 and 350 non-whitespace characters/i);
});

test('improveProfessionalSummary: input prompt embeds the draft char count, helping the model size correctly', async () => {
  // Verify the per-call prompt mentions the draft length so Gemini can self-correct.
  const draft = 'Designer with experience.'; // 22 non-whitespace chars
  const polished = `Senior designer crafting impactful products. ${'h'.repeat(260)}`;
  assert.ok(charCount(polished) >= 250 && charCount(polished) <= 350);
  queueResponses(polished);

  await svc.improveProfessionalSummary(draft, {
    role: 'Product Designer',
    tone: 'professional',
  });

  const prompt = fakeGeminiState.prompts[0];
  assert.match(prompt, new RegExp(`${charCount(draft)} non-whitespace characters`, 'i'),
    'prompt should disclose the draft\'s current char count');
  assert.match(prompt, /EXPAND the draft/i, 'short draft should ask AI to expand');
});
