/**
 * Replaces CRLF line endings with LF for cross-platform JSON comparisons.
 */
export function normalizeLineEndings(text: string): string {
    return text.replace(/\r\n/g, '\n');
}

/**
 * Counts non-whitespace ASCII characters (excluding space, LF, CR, and tab) as a fast-path filter.
 */
export function countNonWhitespace(text: string): number {
    let count = 0;
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code !== 32 && code !== 10 && code !== 13 && code !== 9) {
            count += 1;
        }
    }
    return count;
}

/**
 * Checks whether two JSON strings represent the same serialized value, ignoring formatting and line endings.
 */
export function isSemanticallyEqualJson(a: string, b: string): boolean {
    if (a === b) {
        return true;
    }
    const normA = a.includes('\r') ? normalizeLineEndings(a) : a;
    const normB = b.includes('\r') ? normalizeLineEndings(b) : b;
    if (normA === normB || normA.trim() === normB.trim()) {
        return true;
    }
    if (
        !normA.includes('\\u') &&
        !normB.includes('\\u') &&
        countNonWhitespace(normA) !== countNonWhitespace(normB)
    ) {
        return false;
    }
    try {
        return JSON.stringify(JSON.parse(normA)) === JSON.stringify(JSON.parse(normB));
    } catch {
        return false;
    }
}
