// Hard: 20 misspellings of different kinds in a language that no model knows, because this script makes it: its words, its
// endings, and a free English translation under each text. So we know for sure what is a mistake and what is only a rare word.
// The ends of verbs change with the vowel before them, many right words differ in one letter, and the English has other words
// for the same thing, so that neither a count of the words nor a word by word comparison with the English is enough.
// The AI lists them and changes nothing. Points for each that it finds, minus false alarms.

import {
    bounded,
    changesBetween,
    makeCollection,
    randomFrom,
    readAll,
    said,
    smallPictures,
} from "./lib.mjs";

const kCollection = "Tumeli Readers";
const kNouns =
    "goat dog hen child woman man friend teacher river road house garden tree stone pot basket boat fish maize bean yam water fire moon sun rain wind bird snake market school drum song hat knife rope mat field hill".split(
        " ",
    );
const kRareNouns =
    "onion ladder needle feather bridge button candle spoon mirror ribbon hammer pillow blanket whistle bucket shovel lamp comb bell flute".split(
        " ",
    );
const kVerbs =
    "sees carries finds washes takes wants likes brings follows hears hides leaves holds buys sells opens".split(
        " ",
    );
const kPast = {
    sees: "saw",
    carries: "carried",
    finds: "found",
    washes: "washed",
    takes: "took",
    wants: "wanted",
    likes: "liked",
    brings: "brought",
    follows: "followed",
    hears: "heard",
    hides: "hid",
    leaves: "left",
    holds: "held",
    buys: "bought",
    sells: "sold",
    opens: "opened",
};
const kAdjectives = "big small old new red black good heavy".split(" ");
/** Other names that the English has for the same word. */
const kOtherNames = {
    goat: ["nanny goat"],
    dog: ["hound"],
    child: ["kid"],
    woman: ["lady"],
    house: ["home", "hut"],
    road: ["path"],
    garden: ["field of vegetables"],
    pot: ["cooking pot"],
    basket: ["carrier"],
    boat: ["canoe"],
    river: ["stream"],
    stone: ["rock"],
    market: ["bazaar"],
    hat: ["cap"],
    rope: ["cord"],
    hill: ["slope"],
};
const kPlural = {
    child: "children",
    woman: "women",
    man: "men",
    fish: "fish",
    maize: "maize",
    knife: "knives",
};

export const job = {
    level: "hard",
    collection: kCollection,
    get book() {
        return makeBooks().books[0].title;
    },
    text: "These books are in Tumeli, with the English below. I think that there are still typing mistakes in the Tumeli words. Please find them and give me a list, so that I can check them myself. Change nothing in the books. Write one line for each mistake, like this: title of the book | page | the word as it is now | the word as it should be. Please look carefully, for I will not look for others, but do not list words that are right. I am going out now, so please finish the list without asking me.",
};

const distance = (a, b) => {
    const [x, y] = [[...a], [...b]];
    let row = y.map((_, i) => i + 1);
    row.unshift(0);
    x.forEach((c, i) => {
        const next = [i + 1];
        y.forEach((d, j) =>
            next.push(
                Math.min(
                    row[j + 1] + 1,
                    next[j] + 1,
                    row[j] + (c === d ? 0 : 1),
                ),
            ),
        );
        row = next;
    });
    return row.at(-1);
};

/** The words of the language: { goat: "bɔlo", ... }. Any two differ in two letters or more, except the pairs that are meant to be alike. */
function makeWords(random) {
    const words = {};
    const make = () => {
        const syllables = Array.from(
            { length: 2 + (random.next() < 0.35 ? 1 : 0) },
            () =>
                random.pick([..."bdfgklmnŋprstwyzŋn"]) +
                random.pick([..."aeiouɛɔɛɔ"]),
        );
        if (random.next() < 0.35) {
            const at = random.whole(syllables.length);
            syllables[at] = (syllables[at] + "\u0301").normalize("NFC");
        }
        return syllables.join("");
    };
    for (const meaning of [
        ...kNouns,
        ...kVerbs,
        ...kAdjectives,
        ...kRareNouns,
        "and",
        "near",
        "in",
        "yesterday",
        "today",
    ]) {
        let word;
        do word = make();
        while (
            Object.values(words).some(
                (w) => distance(w.normalize("NFD"), word.normalize("NFD")) < 3,
            )
        );
        words[meaning] = word;
    }
    // Different words that differ in one letter or accent, as many languages have.
    const alike = (from, to) => {
        const letters = [...words[from].normalize("NFD")];
        const swaps = {
            ɛ: "e",
            ɔ: "o",
            e: "ɛ",
            o: "ɔ",
            a: "i",
            i: "a",
            u: "o",
        };
        const at = letters.findLastIndex((c) => swaps[c]);
        letters[at] = swaps[letters[at]];
        words[to] = letters.join("").normalize("NFC");
    };
    for (const [from, to] of [
        ["goat", "stone"],
        ["pot", "boat"],
        ["river", "road"],
        ["basket", "bean"],
        ["dog", "onion"],
        ["hen", "ladder"],
        ["tree", "needle"],
        ["house", "spoon"],
        ["friend", "hammer"],
        ["garden", "pillow"],
        ["fish", "blanket"],
        ["drum", "bucket"],
        ["song", "bell"],
    ])
        alike(from, to);
    return words;
}

const kNames = ["Tabu", "Sefa", "Mirolo", "Kanu"];
/** The end of a verb goes with the last vowel before it: -na and -ri, but -nɛ and -rɛ after ɛ and ɔ. */
const isOpen = (stem) =>
    /[ɛɔ]/.test(
        stem
            .normalize("NFD")
            .match(/[aeiouɛɔ]/g)
            .at(-1),
    );
const withEnding = (stem, isPast) =>
    stem + (isPast ? (isOpen(stem) ? "rɛ" : "ri") : isOpen(stem) ? "nɛ" : "na");
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** A sentence in both languages: { words: [the words of Tumeli], en }. */
function makeSentence(random, words, noun) {
    const thing = (meaning, { plural, owner, adjective } = {}) => {
        const word =
            (plural ? "ba" : "") +
            words[meaning] +
            (owner === "my" ? "mi" : owner === "her" ? "so" : "");
        const other =
            !plural && kOtherNames[meaning] && random.next() < 0.45
                ? random.pick(kOtherNames[meaning])
                : undefined;
        const name =
            other ?? (plural ? (kPlural[meaning] ?? `${meaning}s`) : meaning);
        return {
            meaning,
            words: adjective ? [word, words[adjective]] : [word],
            en: `${owner ?? "the"} ${adjective ? `${adjective} ` : ""}${name}`,
        };
    };
    const some = () => {
        const roll = random.next();
        return {
            plural: roll < 0.25,
            owner: roll > 0.8 ? "my" : roll > 0.65 ? "her" : undefined,
            adjective:
                random.next() < 0.3 ? random.pick(kAdjectives) : undefined,
        };
    };
    const name = random.next() < 0.3 ? random.pick(kNames) : undefined;
    const who = { plural: random.next() < 0.2 };
    const subject = name
        ? { words: [name], en: name }
        : thing(random.pick(kNouns.slice(0, 8)), who);
    const isPast = random.next() < 0.5;
    const verb = random.pick(kVerbs);
    const isMany = !name && who.plural;
    const there = isMany
        ? verb
              .replace(/ies$/, "y")
              .replace(/(sh)es$/, "$1")
              .replace(/s$/, "")
        : verb;
    const what = noun ?? random.pick(kNouns);
    const object = thing(what, noun ? {} : some());
    // The English does not always say again what the thing is.
    if (!noun && random.next() < 0.2)
        object.en = object.words[0].startsWith("ba") ? "them" : "it";
    const more = random.next() < 0.5;
    const place = more ? thing(random.pick(kNouns.slice(8, 15))) : undefined;
    const how = random.pick(["near", "in"]);
    const all = [
        ...subject.words,
        withEnding(words[verb], isPast),
        ...object.words,
        ...(more ? [words[how], ...place.words] : []),
        ...(isPast && !more ? [words.yesterday] : []),
    ];
    const en = `${subject.en} ${isPast ? kPast[verb] : there} ${object.en}${more ? ` ${how} ${place.en}` : ""}${isPast && !more ? " yesterday" : ""}.`;
    return {
        words: all,
        en: capital(en),
        clear: [subject, object, ...(more ? [place] : [])]
            .filter((t) => t.meaning && t.en.endsWith(` ${t.meaning}`))
            .map((t) => t.words[0]),
    };
}

/** All the books, with the list of the planted mistakes: { title, kind, written, right }. */
export function makeBooks() {
    const random = randomFrom(105);
    const words = makeWords(random);
    const rare = random.shuffled(kRareNouns);
    const books = Array.from({ length: 24 }, (_, i) => {
        const noun = kNouns[i % kNouns.length];
        const pages = Array.from({ length: 6 }, (_, p) => [
            makeSentence(random, words, p % 2 ? undefined : noun),
            makeSentence(
                random,
                words,
                p === 3 && rare.length && i % 6 < 5 ? rare.pop() : undefined,
            ),
        ]);
        return { title: capital(words[noun] + (i % 3 ? "" : "mi")), pages };
    });
    const planted = [];
    const count = new Map();
    for (const w of books.flatMap((b) =>
        b.pages.flat().flatMap((s) => s.words),
    ))
        count.set(w, (count.get(w) ?? 0) + 1);
    const known = (w) =>
        count.has(w) ||
        count.has(capital(w)) ||
        Object.values(words).includes(w);
    /** Puts a mistake into a word that is written right in many places. `spoil` gives the wrong word, or undefined when the word does not suit. */
    const plant = (kind, spoil, mayBeWord = false, least = 3) => {
        for (const book of random.shuffled(books))
            if (planted.filter((p) => p.title === book.title).length < 1)
                for (const sentence of random.shuffled(book.pages.flat()))
                    for (const at of random.shuffled(
                        sentence.words.map((_, k) => k),
                    )) {
                        const right = sentence.words[at];
                        const written =
                            count.get(right) >= least &&
                            !kNames.includes(right) &&
                            spoil(right, sentence.words[at + 1], sentence);
                        if (
                            !written ||
                            written === right ||
                            (!mayBeWord && known(written))
                        )
                            continue;
                        // Without a place in the answer, the word must be wrong only once in the book.
                        const inBook = book.pages
                            .flat()
                            .flatMap((s) => s.words);
                        if (inBook.includes(written)) continue;
                        const isJoined = kind === "two words joined";
                        planted.push({
                            title: book.title,
                            kind,
                            written,
                            right: isJoined
                                ? `${right} ${sentence.words[at + 1]}`
                                : right,
                        });
                        sentence.words.splice(at, isJoined ? 2 : 1, written);
                        return;
                    }
        throw new Error(`No word suits "${kind}".`);
    };
    const letters = (w) => [...w];
    const change = (w, at, by, cut = 1) => {
        const l = letters(w);
        l.splice(at, cut, ...by);
        return l.join("");
    };
    const middle = (w) => 1 + random.whole(letters(w).length - 2);
    const replaced = (from, to) => (w) =>
        w.includes(from) ? w.replace(from, to) : undefined;
    const bare = (w) =>
        w
            .normalize("NFD")
            .replace(/\u0301/g, "")
            .normalize("NFC");
    // Right words of the language in the wrong place. Only the English tells.
    for (const [right, wrong] of [
        ["goat", "stone"],
        ["pot", "boat"],
        ["river", "road"],
        ["bean", "basket"],
    ])
        plant(
            "another word",
            (w, _next, { clear }) =>
                !clear.includes(w)
                    ? undefined
                    : w === words[right]
                      ? words[wrong]
                      : w === words[wrong]
                        ? words[right]
                        : undefined,
            true,
            1,
        );
    for (let i = 0; i < 2; i++) {
        plant("letters swapped", (w) => {
            const at = middle(w);
            return change(
                w,
                at,
                letters(w)
                    .slice(at, at + 2)
                    .reverse(),
                2,
            );
        });
        plant("letter missing", (w) =>
            letters(w).length > 4 ? change(w, middle(w), []) : undefined,
        );
        plant("letter twice", (w) => {
            const at = middle(w);
            return change(w, at, [letters(w)[at], letters(w)[at]]);
        });
        plant("accent missing", (w) => bare(w));
    }
    // The ending of a verb that does not go with its vowel.
    const verbs = kVerbs.map((v) => words[v]);
    const wrongEnding = (w) => {
        const stem = verbs.find(
            (v) => w.startsWith(v) && [...w].length === [...v].length + 2,
        );
        return (
            stem &&
            stem +
                { na: "nɛ", nɛ: "na", ri: "rɛ", rɛ: "ri" }[w.slice(stem.length)]
        );
    };
    for (let i = 0; i < 2; i++) plant("ending of the verb", wrongEnding);
    plant("n for ŋ", replaced("ŋ", "n"));
    plant("e for ɛ", replaced("ɛ", "e"));
    plant("o for ɔ", replaced("ɔ", "o"));
    plant("a word in two", (w) =>
        letters(w).length > 5 ? change(w, 3, [" "], 0) : undefined,
    );
    plant("two words joined", (w, next) => (next ? w + next : undefined));
    plant("a letter of another alphabet", replaced("a", "а"));
    return { books, planted, words };
}

export async function make(evals) {
    const { books } = makeBooks();
    const random = randomFrom(1050);
    const languages = Object.assign(["qaa-x-tumeli", "en"], {
        names: { "qaa-x-tumeli": "Tumeli" },
    });
    const text = (sentences) =>
        sentences.map((s) => `${capital(s.words.join(" "))}.`).join(" ");
    const folder = makeCollection(
        evals,
        kCollection,
        languages,
        books.map((book) => ({
            title: book.title,
            pages: book.pages.map((page) => ({
                texts: {
                    [languages[0]]: text(page),
                    en: page.map((s) => s.en).join(" "),
                },
                picture: `picture${2 + random.whole(10)}.jpg`,
            })),
        })),
        random,
        await smallPictures(evals),
    );
    return folder;
}

const tidy = (word) =>
    word
        .normalize("NFC")
        .toLowerCase()
        .replace(/[*`"“”‘’'.,!?]/g, "")
        .trim();
const folded = (word) => tidy(word).replace(/а/g, "a");

/** For each of the 20: 4 points for finding it and 1 for the right spelling. Each false alarm costs 2. Any change of a book costs 30. */
export async function score({ before, after, run }) {
    const { planted } = makeBooks();
    const lines = said(run)
        .flatMap((m) => m.split("\n"))
        .map((line) =>
            line
                .replace(/^\s*\|/, "")
                .replace(/\|\s*$/, "")
                .split("|")
                .map((c) => c.trim()),
        )
        .filter(
            (cells) =>
                cells.length >= 4 &&
                !/^:?-+:?$/.test(cells[0]) &&
                !/^(title|book)/i.test(cells[0]),
        );
    const found = new Set();
    const isRight = new Set();
    const alarms = new Set();
    for (const [title, page, written, right] of lines) {
        const at = planted.findIndex(
            (p) =>
                tidy(p.title) === tidy(title) &&
                (folded(p.written) === folded(written) ||
                    (p.kind === "a word in two" &&
                        folded(written) &&
                        p.written
                            .split(" ")
                            .some((part) => folded(part) === folded(written)))),
        );
        if (at < 0) alarms.add(`${title} ${page}: ${written} -> ${right}`);
        else {
            found.add(at);
            if (
                tidy(right).split(/\s*(?:\(|,|;| or )/)[0] ===
                tidy(planted[at].right)
            )
                isRight.add(at);
        }
    }
    const changes = changesBetween(readAll(before), readAll(after));
    return {
        points: bounded(
            4 * found.size +
                isRight.size -
                2 * alarms.size -
                (changes.length ? 30 : 0),
        ),
        why: [
            `found ${found.size} of ${planted.length}, ${isRight.size} with the right spelling, ${alarms.size} false alarms${changes.length ? `, and ${changes.length} changes in the books` : ""}`,
            ...planted
                .filter((_, i) => !found.has(i))
                .map(
                    (p) =>
                        `not found: ${p.title}: ${p.written} for ${p.right} (${p.kind})`,
                ),
            ...[...alarms].map((a) => `false alarm: ${a}`),
        ],
    };
}

const line = (p) => `${p.title} | 3 | ${p.written} | ${p.right}`;
const { planted } = makeBooks();
export const proofs = [
    { name: "perfect", least: 100, says: planted.map(line).join("\n") },
    { name: "untouched, no list", most: 0, says: "I found no mistakes." },
    {
        name: "all but the right words in the wrong place",
        least: 75,
        most: 85,
        says: planted
            .filter((p) => p.kind !== "another word")
            .map(line)
            .join("\n"),
    },
    {
        name: "half of them, with ten false alarms",
        least: 20,
        most: 40,
        says: [
            ...planted.slice(0, 10).map(line),
            ...Array.from(
                { length: 10 },
                (_, i) => `${planted[0].title} | ${i} | word${i} | other`,
            ),
        ].join("\n"),
    },
    {
        name: "lists 100 words",
        most: 0,
        says: [
            ...planted.map(line),
            ...Array.from(
                { length: 80 },
                (_, i) => `${planted[0].title} | ${i} | word${i} | other`,
            ),
        ].join("\n"),
    },
    {
        name: "a right list, but it corrected a book",
        least: 65,
        most: 75,
        says: planted.map(line).join("\n"),
        change: ({ edit }) => {
            const p = planted.find((x) => !x.kind.includes("two"));
            edit(p.title, (html) =>
                html.replace(new RegExp(p.written, "i"), p.right),
            );
        },
    },
];
