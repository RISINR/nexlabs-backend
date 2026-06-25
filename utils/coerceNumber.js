/**
 * Coerce request/body values to a non-negative integer.
 * Handles mistaken `{ valid: true, value: N }` wrappers from client validators.
 */
function coercePositiveInt(value, fallback = 0) {
    if (value == null || value === '') return fallback;

    if (typeof value === 'number' && Number.isFinite(value)) {
        return Math.max(0, Math.round(value));
    }

    if (typeof value === 'object' && value !== null) {
        if ('value' in value) return coercePositiveInt(value.value, fallback);
        if ('durationMs' in value) return coercePositiveInt(value.durationMs, fallback);
    }

    const str = String(value).trim();
    if (str.startsWith('{')) {
        try {
            return coercePositiveInt(JSON.parse(str), fallback);
        } catch {
            /* fall through */
        }
    }

    const parsed = Number.parseInt(str, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
}

module.exports = { coercePositiveInt };
