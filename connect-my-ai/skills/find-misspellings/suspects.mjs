// Finds words worth a look in a language that nobody here knows. All the evidence is inside the
// books: mostly that one word, or one phrase, is written in two ways. Nothing is specific to a language.

import { sentenceAround } from "../../tools/lib/words.mjs";
import { placeOf, wordsOf } from "../../tools/text/words-of-books.mjs";

const letters = (word) => [...word];
const withoutMarks = (word) =>
    word
        .normalize("NFD")
        .replace(/[\p{M}'’‘ʼꞌ]/gu, "")
        .normalize("NFC");

/** Whether two different words are one step apart: a letter more, less, changed, or two that changed places. */
function isOneStepApart(a, b) {
    const d = difference(a, b);
    const [x, y] = [letters(d.x), letters(d.y)];
    return (x.length <= 1 && y.length <= 1) || isSwap(x, y);
}
const isSwap = (x, y) =>
    x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0];

/** What differs between two words once the same beginning and the same end are taken away. */
export function difference(a, b) {
    const [A, B] = [letters(a), letters(b)];
    let start = 0;
    while (start < A.length && start < B.length && A[start] === B[start])
        start++;
    let end = 0;
    while (
        end < A.length - start &&
        end < B.length - start &&
        A[A.length - 1 - end] === B[B.length - 1 - end]
    )
        end++;
    const x = A.slice(start, A.length - end).join("");
    const y = B.slice(start, B.length - end).join("");
    let place = "inside";
    if (end === 0) place = "end";
    else if (start === 0) place = "start";
    const neighbors = [A[start - 1], A[A.length - end]];
    const added = x && y ? "" : x || y;
    let kind = "letter";
    if (withoutMarks(a) === withoutMarks(b)) kind = "accent";
    else if (isSwap(letters(x), letters(y))) kind = "swap";
    else if (letters(added).length === 1 && neighbors.includes(added))
        kind = "doubling";
    return {
        x,
        y,
        place,
        kind,
        start: A.slice(0, start).join(""),
        end: A.slice(A.length - end).join(""),
    };
}

/** Every form that a word has with one letter left out, and the word itself: two words that share one are close. */
const keysOf = (word) => {
    const list = letters(word);
    return [
        word,
        ...list.map((_, i) =>
            list
                .slice(0, i)
                .concat(list.slice(i + 1))
                .join(""),
        ),
    ];
};

/** Pairs of close items out of [{ text, ... }], found without comparing all with all. */
function* closePairs(items) {
    const byKey = new Map();
    for (const item of items)
        for (const key of new Set(keysOf(item.text))) {
            if (!byKey.has(key)) byKey.set(key, []);
            byKey.get(key).push(item);
        }
    const seen = new Set();
    for (const list of byKey.values())
        for (let i = 0; i < list.length; i++)
            for (let j = i + 1; j < list.length; j++) {
                const [a, b] = [list[i], list[j]];
                const pair =
                    a.index < b.index
                        ? `${a.index} ${a.text} ${b.index} ${b.text}`
                        : `${b.index} ${b.text} ${a.index} ${a.text}`;
                if (a.index === b.index || a.text === b.text || seen.has(pair))
                    continue;
                seen.add(pair);
                if (isOneStepApart(a.text, b.text)) yield [a, b];
            }
}

const groupInto = (map, key, value) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
};

/**
 * Learns the endings of the language: those that change on many words. "leminu, leminun" and
 * "tuure, tuuren" and forty more like them say that -n is grammar.
 */
function learnEndings(vocabulary) {
    const byStem = new Map();
    for (const word of vocabulary.keys()) {
        const list = letters(word);
        for (let k = 0; k <= 3 && list.length - k >= 4; k++)
            groupInto(
                byStem,
                list.slice(0, list.length - k).join(""),
                list.slice(list.length - k).join(""),
            );
    }
    const stemsOf = new Map(); // "|n" to the stems that are seen both without an ending and with -n
    for (const [stem, endings] of byStem) {
        const list = [...endings].sort();
        for (let i = 0; i < list.length; i++)
            for (let j = i + 1; j < list.length; j++)
                if (list[i][0] !== list[j][0])
                    groupInto(stemsOf, `${list[i]}|${list[j]}`, stem);
    }
    const enough = Math.max(4, Math.round(vocabulary.size / 300));
    const changes = new Map(
        [...stemsOf]
            .filter(([, stems]) => stems.size >= enough)
            .map(([k, s]) => [k, s.size]),
    );
    const endings = [
        ...new Set([...changes.keys()].flatMap((k) => k.split("|"))),
    ].filter(Boolean);
    endings.sort((a, b) => b.length - a.length);
    /** The word without its endings. Up to two are taken off, and at least three letters stay. */
    const stem = (word) => {
        let left = word;
        for (let round = 0; round < 2; round++) {
            const ending = endings.find(
                (e) =>
                    left.endsWith(e) &&
                    letters(left).length - letters(e).length >= 3,
            );
            if (!ending) break;
            left = left.slice(0, -ending.length);
        }
        return left;
    };
    /** How many words change as these two do: "-e" to "-un", but also the "-on" to "-un" of a difference before a last letter. */
    const timesChanged = ({ x, y, end }) =>
        letters(end).length > 2
            ? 0
            : (changes.get([x + end, y + end].sort().join("|")) ?? 0);
    /** What a word may be without its endings: every way of taking off one or two, with at least four letters left. */
    const stemsOfWord = (word) => {
        const stems = new Set();
        const strip = (left, rounds) => {
            for (const e of endings)
                if (
                    left.endsWith(e) &&
                    letters(left).length - letters(e).length >= 4
                ) {
                    const shorter = left.slice(0, -e.length);
                    stems.add(shorter);
                    if (rounds > 1) strip(shorter, rounds - 1);
                }
        };
        strip(word, 2);
        return [word, ...stems];
    };
    return { changes, stem, stemsOfWord, timesChanged };
}

/** Reads the words, with their neighbors and counts. */
function readVocabulary(texts, options) {
    const vocabulary = new Map();
    const paragraphs = texts.map((t) => wordsOf(t, options));
    let total = 0;
    for (const words of paragraphs)
        words.forEach((use, i) => {
            total++;
            use.neighbors = [
                words[i - 2],
                words[i - 1],
                words[i + 1],
                words[i + 2],
            ].map((w) => w?.word);
            const next = words[i + 1];
            const nfc = use.source.text.normalize("NFC");
            use.next =
                next &&
                /^\s+$/.test(nfc.slice(use.at + use.form.length, next.at))
                    ? next
                    : undefined;
            if (!vocabulary.has(use.word)) vocabulary.set(use.word, []);
            vocabulary.get(use.word).push(use);
        });
    return { vocabulary, paragraphs, total };
}

const kNeighborWeights = [0.5, 1, 1, 0.5];

/**
 * Looks for words worth a look. Returns { suspects, choices, endings, runningWords, differentWords },
 * the strongest suspects first. `choices` are words that are often written in both of two ways.
 */
export function findSuspects(texts, options) {
    const { vocabulary, paragraphs, total } = readVocabulary(texts, options);
    const count = (word) => vocabulary.get(word)?.length ?? 0;
    const endings = learnEndings(vocabulary);

    // A rare neighbor says much more about "the same phrase" than a common one.
    const weight = (word) => Math.log(total / count(word)) / Math.log(total);
    /** The two uses, one of each word, that stand in the most similar surroundings. */
    const bestContext = (usesA, usesB) => {
        let best = { score: 0, a: usesA[0], b: usesB[0], shared: [] };
        const inPhrase = new Set();
        for (const a of usesA.slice(0, 20))
            for (const b of usesB.slice(0, 300)) {
                if (a.source === b.source && a.at === b.at) continue;
                let score = 0;
                const shared = [];
                a.neighbors.forEach((n, i) => {
                    if (!n || n !== b.neighbors[i]) return;
                    score += weight(n) * kNeighborWeights[i];
                    shared.push(n);
                });
                if (score > 0.6) inPhrase.add(b);
                // Between equals, show the one from the same book.
                const total =
                    score + (a.source.book === b.source.book ? 0.01 : 0);
                if (total > best.score) best = { score: total, a, b, shared };
            }
        return { ...best, times: inPhrase.size };
    };
    /** Whether a word has, where it differs, two letters side by side that no other word has. */
    const hasOddLetters = (word, d) => {
        const at = letters(d.start).length;
        const list = ["^", ...letters(word), "$"];
        return [at, at + 1].some(
            (i) =>
                list[i + 1] &&
                letterPairs.get(list[i] + list[i + 1])?.size === 1,
        );
    };
    const letterPairs = new Map();
    for (const word of vocabulary.keys()) {
        const list = ["^", ...letters(word), "$"];
        for (let i = 0; i < list.length - 1; i++)
            groupInto(letterPairs, list[i] + list[i + 1], word);
    }
    const isName = (word) =>
        vocabulary.get(word).every((u) => /^\p{Lu}/u.test(u.form)) &&
        vocabulary
            .get(word)
            .some(
                (u) =>
                    u.at > 0 &&
                    !/[.!?…:«“"\n–-]\s*$/.test(
                        u.source.text.normalize("NFC").slice(0, u.at),
                    ),
            );

    // ---- one word against another ----

    const words = [...vocabulary.keys()].map((word, index) => ({
        word,
        index,
        stem: endings.stem(word),
    }));
    const indexOf = new Map(words.map((w) => [w.word, w.index]));
    const pairs = new Map();
    /** `p` and `q` are words with the text that was compared, which is the word or the word without endings. */
    const addPair = (p, q) => {
        const key =
            p.index < q.index
                ? `${p.index} ${q.index}`
                : `${q.index} ${p.index}`;
        if (Math.min(letters(p.word).length, letters(q.word).length) < 3)
            return;
        const [a, b] = count(p.word) <= count(q.word) ? [p, q] : [q, p];
        const removed =
            a.word.length - a.text.length + b.word.length - b.text.length;
        // The comparison that had to take off the least is the best one.
        if (pairs.has(key) && pairs.get(key).removed <= removed) return;
        const d = difference(a.text, b.text);
        // Two stems that differ only at their own end are most likely two endings that were not learned.
        if (removed && d.place === "end") return;
        pairs.set(key, { a, b, d, removed, byStem: removed > 0 });
    };
    const whole = ({ word, index, stem }) => ({
        word,
        index,
        stem,
        text: word,
    });
    const variants = words.flatMap((w) =>
        endings.stemsOfWord(w.word).map((text) => ({ ...w, text })),
    );
    for (const [p, q] of closePairs(variants)) addPair(p, q);
    addPhrasePairs(paragraphs, count, (...pair) =>
        addPair(...pair.map((w) => whole(words[indexOf.get(w)]))),
    );

    // The same difference between many pairs is how the language works, or chance between short words.
    const differenceName = ({ d }) =>
        d.kind === "accent"
            ? "accent"
            : `${[d.x, d.y].sort().join("|")} ${d.place}`;
    const sameDifference = new Map();
    for (const p of pairs.values())
        groupInto(
            sameDifference,
            differenceName(p),
            [p.a.stem, p.b.stem].sort().join(" "),
        );

    const found = [];
    const choices = [];
    for (const p of pairs.values()) {
        const { a, b, byStem, removed, d } = p;
        const [usesA, usesB] = [vocabulary.get(a.word), vocabulary.get(b.word)];
        const context = bestContext(usesA, usesB);
        const timesChanged = byStem ? 0 : endings.timesChanged(d);
        const length = Math.min(letters(a.text).length, letters(b.text).length);
        const booksOfB = new Set(usesB.map((u) => u.source.book));
        const sameBook = usesA.some((u) => booksOfB.has(u.source.book));
        // When a phrase comes back again and again with one word always the same, an ending does not explain the exception.
        const doubt = context.times >= 3 && usesA.length <= 2 ? 0.3 : 1;
        const parts = {
            phrase:
                context.score * 2.5 +
                (context.times > 1 ? Math.min(2, Math.log2(context.times)) : 0),
            book: sameBook ? 0.7 : 0,
            // Nearly every short word has a near-twin by chance.
            length:
                length < 6
                    ? (length - 6) * 0.7
                    : Math.min(2.5, (length - 6) * 0.5),
            kind: {
                doubling: 1.5,
                swap: 1,
                accent: 0.5,
                letter: d.x && d.y ? -0.7 : 0,
            }[d.kind],
            place: { inside: 0, start: -0.7, end: -1 }[d.place],
            odd: usesA.length <= 2 && hasOddLetters(a.word, d) ? 1.2 : 0,
            // The same difference between many short words is chance. Long words are not so alike by chance.
            repeated:
                -0.6 *
                Math.log2(sameDifference.get(differenceName(p)).size) *
                Math.min(1, Math.max(0.2, (11 - length) / 5)) *
                doubt,
            grammar: timesChanged ? -2 * doubt : 0,
            endingsRemoved: -0.3 * removed,
            name: isName(a.word) && isName(b.word) ? -1 : 0,
        };
        const base = Object.values(parts).reduce((x, y) => x + y, 0);
        const ratio = usesB.length / usesA.length;
        const rarity =
            usesA.length <= 3 ? Math.min(3, Math.log2(ratio)) * 0.8 : 0;
        const entry = {
            a,
            b,
            d,
            byStem,
            context,
            sameBook,
            timesChanged,
            usesA,
            usesB,
        };
        if (usesA.length >= 3 && ratio < 6 && !timesChanged) {
            if (base > 0.5)
                choices.push({
                    ...entry,
                    score: base + Math.log2(usesA.length) * 0.5,
                });
        } else found.push({ ...entry, score: base + rarity });
    }

    const suspects = [];
    const add = (suspect) => suspects.push(suspect);
    const describeUse = (use, length = use.form.length) => ({
        book: use.source.book,
        page: placeOf(use.source),
        pageId: use.source.pageId,
        recording: use.source.recording,
        ...sentenceAround(use.source.text, use.at, length),
    });
    const distinctPlaces = (uses, most) => {
        const seen = new Set();
        return uses
            .filter((u) => {
                const key = `${u.source.book} ${u.source.page} ${u.source.text}`;
                return !seen.has(key) && seen.add(key);
            })
            .slice(0, most);
    };

    for (const p of oneForEachWord(found)) {
        const near = [p.context.b, ...p.usesB.filter((u) => u !== p.context.b)];
        add({
            kind: "near-twin",
            score: p.score,
            word: p.a.word,
            times: p.usesA.length,
            compare: p.b.word,
            compareTimes: p.usesB.length,
            why: explainPair(p),
            here: distinctPlaces(
                [p.context.a, ...p.usesA.filter((u) => u !== p.context.a)],
                3,
            ).map((u) => describeUse(u)),
            there: distinctPlaces(near, 2).map((u) => describeUse(u)),
        });
    }

    // ---- a shape that no other word has ----

    const letterWords = new Map();
    for (const word of vocabulary.keys())
        for (const l of new Set(letters(word))) groupInto(letterWords, l, word);
    const scriptOf = (l) =>
        ["Latin", "Cyrillic", "Greek"].find((s) =>
            new RegExp(`\\p{Script=${s}}`, "u").test(l),
        );
    for (const [word, uses] of vocabulary) {
        const single = (kind, score, why) =>
            add({
                kind,
                score,
                word,
                times: uses.length,
                why,
                here: distinctPlaces(uses, 3).map((u) => describeUse(u)),
                there: [],
            });
        const run = word.match(/(.)\1\1+/u);
        if (run) {
            const similar = [...vocabulary.keys()].filter(
                (w) => w !== word && /(.)\1\1/u.test(w),
            ).length;
            // Long runs are cries and noises, "aaaah", which people write as they please.
            const isNoise =
                letters(run[0]).length > 3 || new Set(letters(word)).size <= 2;
            single(
                "three-in-a-row",
                isNoise ? 1 : 6 - Math.log2(similar + 1),
                `The letter ${run[1]} stands there ${letters(run[0]).length} times in a row.${similar ? "" : " No other word in the books has that."}`,
            );
        }
        const scripts = new Set(letters(word).map(scriptOf).filter(Boolean));
        if (scripts.size > 1)
            single(
                "mixed-alphabets",
                7,
                `It mixes letters of two alphabets (${[...scripts].join(" and ")}) that look alike.`,
            );
        const rare = letters(word).find(
            (l) => /\p{L}/u.test(l) && letterWords.get(l).size === 1,
        );
        if (rare && total > 1500 && uses.length <= 2 && scripts.size <= 1)
            single(
                "rare-letter",
                1.5,
                `No other word in the books has the letter ${rare}. It may be a name or a foreign word.`,
            );
        const inner = uses.find((u) => /\p{Ll}\p{Lu}/u.test(u.form));
        if (inner)
            single(
                "capital-inside",
                4,
                `It has a capital letter in the middle: ${inner.form}.`,
            );
    }

    // ---- spaces ----

    const together = new Map(); // two words that stand side by side, by what they would be when joined
    for (const list of paragraphs)
        for (const use of list)
            if (use.next) groupInto(together, use.word + use.next.word, use);
    const apart = [...together].map(([text, uses]) => ({
        text,
        uses: [...uses],
    }));
    const stemPairs = new Map();
    for (const { uses } of apart)
        for (const u of uses)
            groupInto(
                stemPairs,
                `${endings.stem(u.word)} ${endings.stem(u.next.word)}`,
                u,
            );
    const describePair = (use) =>
        describeUse(use, use.next.at + use.next.form.length - use.at);
    const spaces = [];
    for (const [word, uses] of vocabulary) {
        const same = [...(together.get(word) ?? [])];
        if (same.length && letters(word).length >= 4) {
            const [one] = same;
            const parts = `${one.word} ${one.next.word}`;
            if (uses.length <= same.length)
                spaces.push({
                    kind: "missing-space",
                    score:
                        3 + Math.min(2, Math.log2(same.length / uses.length)),
                    word,
                    uses,
                    compare: parts,
                    others: same,
                    why: `Written together here, and apart (“${parts}”) in ${same.length === 1 ? "another place" : `${same.length} other places`}.`,
                });
            else if (Math.min(count(one.word), count(one.next.word)) <= 2)
                spaces.push({
                    kind: "extra-space",
                    score:
                        3 + Math.min(2, Math.log2(uses.length / same.length)),
                    word: parts,
                    pairs: same,
                    compare: word,
                    others: uses,
                    why: `Written apart here, and together (“${word}”) in ${uses.length === 1 ? "another place" : `${uses.length} other places`}.`,
                });
            continue;
        }
        if (uses.length > 2) continue;
        const best = splitUnseen(
            word,
            count,
            endings,
            stemPairs,
            vocabulary.size,
            total,
        );
        if (best) spaces.push({ kind: "missing-space", word, uses, ...best });
    }
    // A language that joins words freely has many such words, and then they say nothing.
    const joined = new Map();
    for (const s of spaces) if (s.element) groupInto(joined, s.element, s.word);
    for (const s of spaces)
        add({
            kind: s.kind,
            score:
                s.score -
                (s.element ? Math.log2(joined.get(s.element).size) * 1.5 : 0),
            word: s.word,
            times: (s.pairs ?? s.uses).length,
            compare: s.compare,
            compareTimes: s.others.length,
            why: s.why,
            here: s.pairs
                ? distinctPlaces(s.pairs, 3).map(describePair)
                : distinctPlaces(s.uses, 3).map((u) => describeUse(u)),
            there: distinctPlaces(s.others, 2).map((u) =>
                u.next && !s.pairs ? describePair(u) : describeUse(u),
            ),
        });
    // Joined in one place, and apart in another with one letter different.
    const longWords = words
        .filter((w) => letters(w.word).length >= 9)
        .map((w) => ({ text: w.word, index: w.index, word: w.word }));
    const longApart = apart
        .filter((x) => letters(x.text).length >= 9)
        .map((x, i) => ({
            text: x.text,
            index: words.length + i,
            uses: x.uses,
        }));
    for (const [p, q] of closePairs([...longWords, ...longApart])) {
        if (!!p.word === !!q.word) continue;
        const [whole, two] = p.word ? [p, q] : [q, p];
        const parts = [two.uses[0].word, two.uses[0].next.word];
        // "a lamp" and "lamp" are no joined words.
        if (
            parts.some((w) => letters(w).length < 3) ||
            difference(whole.text, two.text).place === "end"
        )
            continue;
        const uses = vocabulary.get(whole.word);
        const [one] = two.uses;
        add({
            kind: "joined-or-apart",
            score: 3.5,
            word: whole.word,
            times: uses.length,
            compare: `${one.word} ${one.next.word}`,
            compareTimes: two.uses.length,
            why: `Written together here, and apart with one letter different in another place (“${one.word} ${one.next.word}”). Which is right?`,
            here: distinctPlaces(uses, 2).map((u) => describeUse(u)),
            there: distinctPlaces(two.uses, 2).map(describePair),
        });
    }

    // ---- the same word twice ----

    const doubled = paragraphs.flat().filter((u) => u.next?.word === u.word);
    const doubledWords = Map.groupBy
        ? Map.groupBy(doubled, (u) => u.word)
        : groupUses(doubled);
    for (const [word, uses] of doubledWords)
        if (uses.length <= 2)
            add({
                kind: "word-twice",
                // Many languages double words on purpose ("little little"), and then it happens often.
                score: 3 - Math.log2(doubledWords.size) * 0.8,
                word: `${word} ${word}`,
                times: uses.length,
                why: "The word is there twice. Is that meant?",
                here: distinctPlaces(uses, 2).map(describePair),
                there: [],
            });

    return {
        runningWords: total,
        differentWords: vocabulary.size,
        suspects: oneForEachPlace(suspects),
        choices: mergeChoices(
            choices,
            endings,
            vocabulary,
            describeUse,
            distinctPlaces,
        ),
        endings: describeEndings(endings.changes, vocabulary),
    };
}

/** Pairs of words that stand beside the same words, though one is up to three letters longer than the other. */
function addPhrasePairs(paragraphs, count, add) {
    const byFrame = new Map();
    const few = Math.max(12, paragraphs.flat().length / 100);
    for (const { word, neighbors } of paragraphs.flat()) {
        const [, before, after, after2] = neighbors;
        if (before && after) groupInto(byFrame, `${before} _ ${after}`, word);
        if (after && after2) groupInto(byFrame, `_ ${after} ${after2}`, word);
        // A neighbor that is not common is enough by itself.
        if (after && count(after) <= few)
            groupInto(byFrame, `_ ${after}`, word);
        if (before && count(before) <= few)
            groupInto(byFrame, `${before} _`, word);
    }
    for (const frame of byFrame.values()) {
        const list = [...frame].filter((w) => letters(w).length >= 5);
        for (let i = 0; i < list.length; i++)
            for (let j = i + 1; j < list.length; j++) {
                const { x, y, start, end } = difference(list[i], list[j]);
                const isOnlyLonger = !x !== !y && letters(x + y).length <= 3;
                if (isOnlyLonger && letters(start + end).length >= 4)
                    add(list[i], list[j]);
            }
    }
}

/** Where a word that is seen only joined could be split, by the words that are known. */
function splitUnseen(word, count, endings, stemPairs, size, total) {
    const list = letters(word.split(/[-‑]/).at(-1)); // "xuran-xuranŋa": look at the last part
    const parts = word.split(/[-‑]/);
    const isKnown = (w) => count(w) >= 1 || parts.includes(w);
    let best;
    for (let i = 2; i <= list.length - 2; i++) {
        const [a, b] = [list.slice(0, i).join(""), list.slice(i).join("")];
        const seen =
            i >= 3 && list.length - i >= 3
                ? [
                      ...(stemPairs.get(
                          `${endings.stem(a)} ${endings.stem(b)}`,
                      ) ?? []),
                  ]
                : [];
        let option;
        if (seen.length)
            option = {
                score: 4,
                compare: `${seen[0].word} ${seen[0].next.word}`,
                others: seen,
                why: `Written together here. “${seen[0].word} ${seen[0].next.word}” is written apart in another place.`,
            };
        else {
            const common = total / 100; // one word in a hundred
            const [rest, element] = count(b) >= common ? [a, b] : [b, a];
            // The ending of a word can look like a common short word, so the rest must be a word as well.
            if (
                count(element) < common ||
                !isKnown(rest) ||
                letters(rest).length < 3
            )
                continue;
            if (endings.changes.has(`|${element}`)) continue;
            option = {
                score: 2.5,
                element,
                compare: element,
                others: [],
                why: `It looks like two words, “${a}” and “${b}”. “${element}” is a word of its own ${count(element)} times.`,
            };
        }
        if (!best || option.score > best.score) best = option;
    }
    return best;
}

function groupUses(uses) {
    const map = new Map();
    for (const u of uses) map.set(u.word, [...(map.get(u.word) ?? []), u]);
    return map;
}

function explainPair({
    a,
    b,
    d,
    context,
    sameBook,
    usesA,
    usesB,
    byStem,
    timesChanged,
}) {
    const what = {
        doubling: `${letters(d.x + d.y)[0]} is written once in one of them and twice in the other`,
        swap: `two letters have changed places (${d.x} and ${d.y})`,
        accent: "only the accents or the apostrophe differ",
        letter:
            d.x && d.y
                ? `${d.x} here and ${d.y} there`
                : `${d.x || d.y} is only in one of them`,
    }[d.kind];
    const isSamePhrase = context.score > 0.6;
    const where = isSamePhrase
        ? `Next to the same words (${context.shared.join(", ")}) it is “${b.word}” in ${context.times > 1 ? `${context.times} other places` : "another place"}`
        : `Very like “${b.word}”${sameBook ? ", which is in the same book" : ""}`;
    const times =
        usesA.length === usesB.length
            ? ` Each is there ${usesA.length === 1 ? "once" : `${usesA.length} times`}, so which is right?`
            : ` “${a.word}” is there ${usesA.length === 1 ? "once" : `${usesA.length} times`}, “${b.word}” ${usesB.length} times.`;
    const grammar = timesChanged
        ? ` This may well be an ending: ${timesChanged} other words change in the same way.`
        : "";
    return `${where}: ${what}${byStem ? ", besides the ending" : ""}.${times}${grammar}`;
}

/** Keeps the best explanation for each suspect word, and one entry for a word that is wrong in several forms. */
function oneForEachWord(found) {
    const best = new Map();
    for (const p of found.sort(
        (x, y) => y.score - x.score || x.a.index - y.a.index,
    )) {
        const stems = `${p.a.stem} ${p.b.stem}`;
        if (
            best.has(p.a.word) ||
            (p.a.stem !== p.b.stem &&
                [...best.values()].some(
                    (q) => `${q.a.stem} ${q.b.stem}` === stems,
                ))
        )
            continue;
        // When both words are rare, each is the other's twin. Once is enough.
        const twin = best.get(p.b.word);
        if (
            twin?.b.word === p.a.word ||
            (twin &&
                twin.b.word !== p.b.word &&
                p.usesB.length <= p.usesA.length)
        )
            continue;
        const isTwinOfEarlier = [...best.values()].some(
            (q) => q.b.word === p.a.word && q.usesA.length === q.usesB.length,
        );
        if (isTwinOfEarlier) continue;
        best.set(p.a.word, p);
    }
    return [...best.values()];
}

/** The strongest evidence for each word in a place, best first. */
function oneForEachPlace(suspects) {
    const seen = new Set();
    return suspects
        .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word))
        .filter((s) => {
            const [{ book, pageId, before, word }] = s.here;
            const key = `${book} ${pageId} ${before.length} ${word}`;
            return !seen.has(key) && seen.add(key);
        });
}

/** Words that are often written in both ways, with all the forms that share the difference put together. */
function mergeChoices(
    choices,
    endings,
    vocabulary,
    describeUse,
    distinctPlaces,
) {
    const merged = new Map();
    for (const c of choices.sort((x, y) => y.score - x.score)) {
        const key = [c.a.stem, c.b.stem].sort().join(" ");
        if (!merged.has(key)) merged.set(key, c);
    }
    const formsOf = (word, other) =>
        [...vocabulary.keys()].filter(
            (w) =>
                endings.stem(w) === endings.stem(word) &&
                (w === word || endings.stem(word) !== endings.stem(other)),
        );
    return [...merged.values()].map((c) => {
        const side = (word, other, first) => {
            const forms = formsOf(word, other);
            const uses = [
                first,
                ...forms
                    .flatMap((f) => vocabulary.get(f))
                    .filter((u) => u !== first),
            ];
            const books = {};
            for (const u of uses)
                (books[u.source.book] ??= new Set()).add(placeOf(u.source));
            return {
                forms,
                times: uses.length,
                places: Object.fromEntries(
                    Object.entries(books).map(([b, p]) => [b, [...p]]),
                ),
                example: describeUse(distinctPlaces(uses, 1)[0]),
            };
        };
        return {
            score: c.score,
            one: side(c.a.word, c.b.word, c.context.a),
            other: side(c.b.word, c.a.word, c.context.b),
            why: explainPair(c).replace(/ “[^”]*” is there[^.]*\.$/, ""),
        };
    });
}

/** What was taken for grammar, so that the person can say whether it is. */
function describeEndings(changes, vocabulary) {
    return [...changes]
        .sort(([, a], [, b]) => b - a)
        .slice(0, 12)
        .map(([key, words]) => {
            const [a, b] = key.split("|");
            const example = [...vocabulary.keys()].filter(
                (w) =>
                    w.endsWith(b) &&
                    letters(w).length > 4 &&
                    vocabulary.has(w.slice(0, w.length - b.length) + a) &&
                    (a || b),
            );
            return {
                change: a ? `-${a} or -${b}` : `with or without -${b}`,
                words,
                examples: example
                    .slice(0, 3)
                    .map((w) => `${w.slice(0, w.length - b.length) + a}, ${w}`),
            };
        });
}
