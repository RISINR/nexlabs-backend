/**
 * Count words from transcript using Thai+Latin split heuristics.
 * Thai has no spaces — we approximate by splitting on whitespace AND
 * treating each Thai word-cluster (run of Thai chars) as ~3 chars per word.
 */
function countWords(transcript) {
    const text = String(transcript || '').trim();
    if (!text) return 0;

    // Approach: count latin words + estimate Thai words.
    // Use explicit Unicode range U+0E00-U+0E7F (Thai block) instead of literal chars
    // for portability across editors / lint configs.
    const latinWords = (text.match(/[A-Za-z][A-Za-z']*/g) || []).length;
    const thaiChars = (text.match(/[\u0E00-\u0E7F]/g) || []).length;
    // empirical approx: 3 thai chars ≈ 1 word
    const thaiWords = Math.round(thaiChars / 3);
    return latinWords + thaiWords;
}

const FILLER_WORDS = ['เอ่อ', 'อืม', 'อ่า', 'แบบว่า', 'คือ', 'ก็คือ', 'um', 'uh', 'er', 'like'];

function countFillerWords(transcript) {
    const text = String(transcript || '').toLowerCase();
    if (!text) return 0;
    let total = 0;
    FILLER_WORDS.forEach((w) => {
        const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(escaped, 'g');
        const matches = text.match(re);
        if (matches) total += matches.length;
    });
    return total;
}

function calculateWpm(wordCount, durationMs) {
    if (!durationMs || durationMs <= 0) return 0;
    const minutes = durationMs / 1000 / 60;
    if (minutes <= 0) return 0;
    return Math.round(wordCount / minutes);
}

/**
 * Pacing score: ideal range 110-160 wpm. Outside the band → linear penalty.
 */
function pacingScoreFromWpm(wpm) {
    if (wpm === 0) return 0;
    if (wpm >= 110 && wpm <= 160) return 100;
    if (wpm < 110) return Math.max(20, Math.round(100 - (110 - wpm) * 1.5));
    // wpm > 160
    return Math.max(20, Math.round(100 - (wpm - 160) * 1.2));
}

module.exports = {
    countWords,
    countFillerWords,
    calculateWpm,
    pacingScoreFromWpm
};
