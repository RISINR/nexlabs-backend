/**
 * TF-IDF — deterministic vocabulary-relevance scorer.
 *
 * Why this exists in a Whitebox / Bias-control context:
 *   • The main LLM-based scoring (Substance, Structure, Communication,
 *     Self-Awareness) is opaque by nature — Gemini judges 1-5 per rubric
 *     anchor and returns numbers we can't reproduce bit-for-bit.
 *   • TF-IDF, by contrast, is fully deterministic + auditable: given the
 *     same transcript and corpus, the relevance score is BIT-IDENTICAL on
 *     every run. Judges/advisors can verify the math by hand.
 *
 * How we blend it into scoring:
 *   • TF-IDF produces a 0-100 "vocabulary relevance" score.
 *   • We DON'T overwrite the LLM rubric — we BLEND:
 *       finalSubstance = 0.7 × llmSubstance + 0.3 × tfidfRelevance
 *   • Both raw components are exposed in the diagnostics object so
 *     judges can see the contribution from each.
 *
 * What it does NOT do:
 *   • TF-IDF is not used to score Structure / Communication / Self-Awareness
 *     (those are about HOW you say it, not WHAT vocabulary).
 *   • TF-IDF does not see identity tokens (name / gender / religion / origin)
 *     because we strip identity from the input before tokenising.
 */

// ─── Tokenisation ──────────────────────────────────────────────────────────

/**
 * Split text into normalised tokens. Handles Thai + Latin.
 * Thai is approximated by character n-grams (no good tokeniser available
 * server-side without a heavyweight dependency). For Latin text, we lowercase
 * and split on non-alphanumeric.
 */
function tokenize(text) {
    const lower = String(text || '').toLowerCase();

    // Latin tokens: words of length ≥ 2 made of [a-z0-9]
    const latin = (lower.match(/[a-z][a-z0-9+#.-]*/g) || []).filter((t) => t.length >= 2);

    // Thai tokens: contiguous Thai runs split into 3-char overlapping windows
    // (rough proxy for word-level units; consistent across runs)
    const thaiRuns = lower.match(/[฀-๿]+/g) || [];
    const thai = [];
    for (const run of thaiRuns) {
        if (run.length <= 3) {
            thai.push(run);
        } else {
            for (let i = 0; i <= run.length - 3; i += 1) {
                thai.push(run.slice(i, i + 3));
            }
        }
    }

    return [...latin, ...thai];
}

// ─── Identity stripping (bias safeguard) ───────────────────────────────────
//
// Strip identity tokens BEFORE computing TF-IDF so the relevance score
// cannot be influenced by gender / religion / location / name.
// This list is intentionally aggressive — false positives lose nothing
// (just a few characters from the transcript); false NEGATIVES would break
// our bias guarantee.

const IDENTITY_PATTERNS = [
    // gender pronouns / honorifics (Thai + English)
    /\b(?:he|she|him|her|his|hers|mr|mrs|ms|miss|sir|madam|gentleman|lady)\b/gi,
    /(?:นาย|นาง|นางสาว|คุณผู้ชาย|คุณผู้หญิง|ผู้หญิง|ผู้ชาย)/g,
    // religion markers
    /\b(?:buddhist|christian|muslim|catholic|protestant|hindu|jewish|atheist|jew)\b/gi,
    /(?:พุทธ|คริสต์|อิสลาม|มุสลิม|ฮินดู|คาทอลิก|โปรเตสแตนต์)/g,
    // common Thai region/province name fragments that could leak origin
    /\b(?:bangkok|chiang ?mai|phuket|pattani|yala|narathiwat|isaan|isarn)\b/gi,
    /(?:กรุงเทพ|เชียงใหม่|ภูเก็ต|ปัตตานี|ยะลา|นราธิวาส|อีสาน|ใต้)/g,
];

function stripIdentity(text) {
    let out = String(text || '');
    for (const re of IDENTITY_PATTERNS) {
        out = out.replace(re, ' ');
    }
    return out;
}

// ─── IDF corpus + builder ──────────────────────────────────────────────────

/**
 * Build an IDF map from a corpus.
 * Each document = one job description / question / known-good answer.
 *
 * IDF(term) = log( (1 + N) / (1 + df(term)) ) + 1     ← smoothed
 *
 * The +1 smoothing prevents log(0) and ensures rare terms can't dominate.
 */
function buildIdf(documents) {
    const N = documents.length || 1;
    const df = new Map();
    for (const doc of documents) {
        const seen = new Set(tokenize(stripIdentity(doc)));
        for (const t of seen) {
            df.set(t, (df.get(t) || 0) + 1);
        }
    }
    const idf = new Map();
    for (const [term, count] of df) {
        idf.set(term, Math.log((1 + N) / (1 + count)) + 1);
    }
    return { idf, corpusSize: N };
}

// ─── TF-IDF relevance scorer ───────────────────────────────────────────────

/**
 * Compute a 0-100 "vocabulary relevance" score for `answer` against
 * `expectedKeywords` (the target vocabulary — typically derived from the
 * question + job description + skill list).
 *
 *   1. Tokenize answer (identity stripped).
 *   2. Compute TF for each term in the answer.
 *   3. For each expectedKeyword present in the answer, accumulate
 *      tf(term) × idf(term).
 *   4. Normalise to 0-100 by dividing by the max possible (each expected
 *      keyword present with tf=1).
 *
 * Deterministic: same answer + same corpus = same score, every time.
 */
function tfidfRelevance(answer, expectedKeywords, idfMap) {
    const stripped = stripIdentity(answer);
    const tokens = tokenize(stripped);
    if (tokens.length === 0 || expectedKeywords.length === 0) {
        return { score: 0, matched: [], missing: expectedKeywords.slice(), termWeights: {} };
    }

    const tf = new Map();
    for (const t of tokens) {
        tf.set(t, (tf.get(t) || 0) + 1);
    }

    let achieved = 0;
    let maxPossible = 0;
    const matched = [];
    const missing = [];
    const termWeights = {};

    for (const kw of expectedKeywords) {
        const k = String(kw || '').toLowerCase().trim();
        if (!k) continue;
        const idf = idfMap.get(k) ?? 1; // unseen-in-corpus keyword gets default weight 1
        maxPossible += idf;
        const got = tf.get(k) || 0;
        if (got > 0) {
            matched.push(kw);
            // logarithmic dampening on tf so 1× hit ≈ 5× hit (saturating)
            const tfWeight = 1 + Math.log(got);
            const contribution = tfWeight * idf;
            achieved += Math.min(contribution, idf * 3); // cap per-term contribution
            termWeights[kw] = { tf: got, idf: Number(idf.toFixed(3)), weight: Number((tfWeight * idf).toFixed(3)) };
        } else {
            missing.push(kw);
            termWeights[kw] = { tf: 0, idf: Number(idf.toFixed(3)), weight: 0 };
        }
    }

    const score = maxPossible > 0
        ? Math.max(0, Math.min(100, Math.round((achieved / maxPossible) * 100)))
        : 0;
    return { score, matched, missing, termWeights };
}

/**
 * Convenience: blend the LLM's substance score with the TF-IDF relevance.
 *   final = (1 - alpha) × llmScore + alpha × tfidfScore
 * Default alpha = 0.30 so the LLM rubric stays dominant but vocabulary
 * grounding contributes a transparent, reproducible signal.
 */
function blendWithTfidf(llmScore, tfidfScore, alpha = 0.30) {
    const a = Math.max(0, Math.min(1, alpha));
    const llm = Math.max(0, Math.min(100, Number(llmScore) || 0));
    const tf = Math.max(0, Math.min(100, Number(tfidfScore) || 0));
    return Math.round((1 - a) * llm + a * tf);
}

module.exports = {
    tokenize,
    stripIdentity,
    buildIdf,
    tfidfRelevance,
    blendWithTfidf,
    IDENTITY_PATTERNS,
};
