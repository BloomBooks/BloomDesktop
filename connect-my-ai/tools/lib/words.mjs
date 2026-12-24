// Splits text into words, for any language that puts spaces between words.

/** Marks that often belong to a word when they stand between two letters. (ʼ and ꞌ are letters already.) */
export const kUsualMarks = "'’‘-‑";

const cache = new Map();
function wordPattern(marks) {
    if (!cache.has(marks)) {
        const inside = marks.replace(/[\\\]^-]/g, "\\$&");
        // U+200C and U+200D are part of the spelling in some scripts.
        const letters = "\\p{L}[\\p{L}\\p{M}\\u200C\\u200D]*";
        cache.set(marks, new RegExp(`${letters}(?:[${inside}]${letters})*`, "gu"));
    }
    return cache.get(marks);
}

/**
 * The words of a paragraph: [{ word, form, at }]. `word` is in small letters and NFC, for counting;
 * `form` is what the book has; `at` is its place in `text.normalize("NFC")`.
 */
export function splitWords(text, { marks = kUsualMarks, lang } = {}) {
    const lower = (s) => {
        try {
            return s.toLocaleLowerCase(lang); // Turkish and a few others have their own rule for i.
        } catch {
            return s.toLowerCase(); // Not a language tag that the computer knows.
        }
    };
    // The two joiners matter only in scripts whose letters join. In others they are invisible litter.
    const clean = (s) =>
        /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(s)
            ? s.replace(/[\u200C\u200D]/g, "")
            : s;
    return [...text.normalize("NFC").matchAll(wordPattern(marks))].map((m) => ({
        word: lower(clean(m[0])),
        form: m[0],
        at: m.index,
    }));
}

export const countWords = (text) => splitWords(text).length;

/** The sentence around a place in a paragraph: { before, word, after }. */
export function sentenceAround(text, at, length, longest = 160) {
    const nfc = text.normalize("NFC");
    const isEnd = (i) =>
        nfc[i] === "\n" || (/[.!?…।။።؟]/.test(nfc[i]) && /\s|$/.test(nfc[i + 1] ?? ""));
    let start = at;
    while (start > 0 && !isEnd(start - 1)) start--;
    let end = at + length;
    while (end < nfc.length && !isEnd(end)) end++;
    if (end < nfc.length && nfc[end] !== "\n") end++;
    let before = nfc.slice(start, at).trimStart();
    let after = nfc.slice(at + length, end).trimEnd();
    if (before.length > longest) before = `…${before.slice(-longest).replace(/^\S*\s/, "")}`;
    if (after.length > longest) after = `${after.slice(0, longest).replace(/\s\S*$/, "")}…`;
    return { before, word: nfc.slice(at, at + length), after };
}

/** A comparison for sorting in the order of a language, as well as the computer knows it. */
export function sortOrder(lang) {
    try {
        return new Intl.Collator(lang).compare;
    } catch {
        return new Intl.Collator("en").compare;
    }
}
