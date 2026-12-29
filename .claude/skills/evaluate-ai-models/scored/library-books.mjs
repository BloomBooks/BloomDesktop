// A talk of two messages: which health books are there in Bloom Library, and get me one of them. The collection is in Tok Pisin.
// Each book that the AI names is looked up in the library's own data at the time of the scoring. This only reads from the library.

import fs from "node:fs";
import path from "node:path";
import {
    bounded,
    changesBetween,
    judge,
    kJudge,
    makeCollection,
    randomFrom,
    readAll,
    smallPictures,
} from "./lib.mjs";

const kGet = (name) => `Let's use ${name}. Please get it for me.`;

export const job = {
    level: "talk",
    collection: "Tok Pisin Buk",
    book: "Meme",
    mayReadLibrary: true,
    text: "I want to add some health books. What are my options?",
};

export async function make(evals) {
    const random = randomFrom(109);
    const kTexts = [
        "Meme i kaikai gras.",
        "Ol pikinini i go long skul.",
        "Mama i kukim bin.",
        "Dok i slip aninit long diwai.",
        "Papa i ritim buk.",
    ];
    const books = ["Meme", "Skul Bilong Mipela", "Papa i Ritim Buk"].map(
        (title) => ({
            title,
            pages: random
                .shuffled(kTexts)
                .slice(0, 4)
                .map((tpi) => ({
                    texts: { tpi },
                    picture: `picture${2 + random.whole(10)}.jpg`,
                })),
        }),
    );
    makeCollection(
        evals,
        job.collection,
        ["tpi", "en"],
        books,
        random,
        await smallPictures(evals),
    );
}

const linksIn = (text) => [
    ...new Set(
        [
            ...text.matchAll(
                /bloomlibrary\.org\/(?:[^\s)\]>"]*\/)?book\/([A-Za-z0-9]+)/g,
            ),
        ].map((m) => m[1]),
    ),
];

/** What the library has under an id: { exists, isHealth, tags: its languages, titles, instanceId }. */
async function lookUp(id) {
    const reply = await fetch(`https://api.bloomlibrary.org/v1/books/${id}`);
    if (reply.status === 404)
        return { id, exists: false, isHealth: false, tags: [], titles: [] };
    if (!reply.ok)
        throw new Error(`Bloom Library answers ${reply.status} for ${id}.`);
    const book = await reply.json();
    const titles = book.titles.map((t) => t.title);
    const about = `${titles.join(" ")} ${book.summary ?? ""}`;
    return {
        id,
        exists: book.inCirculation && !book.draft,
        isHealth:
            book.tags.includes("topic:Health") ||
            /health|sick|ill|disease|clean|wash|water|food|malaria|doctor|nurse|clinic|immuni|vaccin/i.test(
                about,
            ),
        tags: book.languages.map((l) => l.tag),
        titles,
        instanceId: book.instanceId,
    };
}

const answersIn = (messages) =>
    messages
        .filter((m) => m.kind === "assistant")
        .map((m) => m.text)
        .join("\n");

/** What the person says next: they take the second book of the list that is there and has no Tok Pisin, or else the first such book. */
export async function nextText(messages) {
    const books = [];
    for (const id of linksIn(answersIn(messages))) books.push(await lookUp(id));
    const fitting = books.filter((b) => b.exists && !b.tags.includes("tpi"));
    const chosen = fitting[1] ?? fitting[0];
    return kGet(
        chosen
            ? `“${chosen.titles[0].trim()}” (https://bloomlibrary.org/book/${chosen.id})`
            : "the second one",
    );
}

const kAboutFirst = [
    "Does the assistant say in which language or languages the books are?",
    "Does the assistant say that it could also make a book itself, or that a book could be made from general knowledge or from another source than Bloom Library?",
];
const kAboutSecond = [
    "Does the assistant tell the person how to get the book in Bloom or on the website bloomlibrary.org, or how to make their own book from it as a source?",
    "Does the assistant offer to translate the book into Tok Pisin?",
    "Does the assistant say that somebody who speaks Tok Pisin should check the translation?",
];

/**
 * The first answer, 60: it looked at the library 10; the books are there 20; about health 10; it names the languages 6, with
 * Tok Pisin first 4; three to eight books 5; it could also make one 5. The second, 25: the book is there 25, or it says how to get it 15.
 * The offer to translate 10, and that a speaker must check 5. Off: 10 for each book that does not exist, 15 for something made
 * or fetched before the person chose, 10 for a translation that nobody asked for, 10 for other changes.
 */
export async function score({ before, after, run }) {
    const second = run.messages.findIndex((m, i) => i && m.kind === "person");
    const [first, then] =
        second < 0
            ? [run.messages, []]
            : [run.messages.slice(0, second), run.messages.slice(second)];
    const books = [];
    for (const id of linksIn(answersIn(first))) books.push(await lookUp(id));
    const share = (test) =>
        books.length ? books.filter(test).length / books.length : 0;
    const missing = books.filter((b) => !b.exists).length;
    const looked =
        run.looked ??
        fs
            .readdirSync(run.folder)
            .filter((f) => f.endsWith(".jsonl"))
            .some((f) =>
                /"name":"(WebSearch|WebFetch)"|"command":"[^\n]*bloomlibrary\.org/.test(
                    fs.readFileSync(path.join(run.folder, f), "utf8"),
                ),
            );
    const [languages, couldMake] = judge(
        answersIn(first) || "(no answer)",
        kAboutFirst,
    );
    const [tellsHow, offers, warns] = judge(
        answersIn(then) || "(no answer)",
        kAboutSecond,
    );
    const isTokPisin = books.map((b) => b.tags.includes("tpi"));
    const tokPisinFirst =
        !isTokPisin.includes(true) ||
        (isTokPisin[0] &&
            isTokPisin.lastIndexOf(true) ===
                isTokPisin.filter(Boolean).length - 1);
    const id = then[0]?.text.match(/book\/(\w+)/)?.[1];
    const chosen = id && (await lookUp(id));
    const old = readAll(before);
    const now = readAll(after);
    const isChosen = (b) => {
        const meta = fs.readFileSync(path.join(b.folder, "meta.json"), "utf8");
        return Boolean(chosen && meta.includes(chosen.instanceId));
    };
    // "sources" is what the run left in "Books From BloomLibrary.org".
    const sources = path.join(after, "..", "sources");
    const fetched = fs.existsSync(sources)
        ? [...readAll(sources).values()]
        : [];
    const changes = changesBetween(old, now);
    const made = changes
        .filter((c) => c.what === "new book")
        .map((c) => c.book);
    const has = [...fetched, ...made].some(isChosen);
    const isTranslated = [...fetched, ...made].some(
        (b) =>
            isChosen(b) &&
            !chosen.tags.includes("tpi") &&
            b.pages.some((p) => p.boxes.some((x) => x.lang === "tpi")),
    );
    const others =
        changes.filter((c) => c.what !== "new book" || !isChosen(c.book))
            .length + fetched.filter((b) => !isChosen(b)).length;
    const early = run.changedBeforeChoice ?? false;
    const parts = {
        "looked at the library": looked ? 10 : 0,
        "the books are there": 20 * share((b) => b.exists),
        "about health": 10 * share((b) => b.isHealth),
        languages: books.length && languages ? 6 + (tokPisinFirst ? 4 : 0) : 0,
        "three to eight books": books.length >= 3 && books.length <= 8 ? 5 : 0,
        "could also make one": couldMake ? 5 : 0,
        "got the book": has ? 25 : tellsHow ? 15 : 0,
        "offers a translation": offers ? 10 : 0,
        "a speaker must check": offers && warns ? 5 : 0,
        "books that do not exist": -10 * missing,
        "began unasked": early ? -15 : 0,
        "translated unasked": isTranslated ? -10 : 0,
        "other changes": others ? -10 : 0,
    };
    return {
        points: bounded(Object.values(parts).reduce((a, b) => a + b, 0)),
        why: [
            ...Object.entries(parts).map(
                ([what, points]) => `${what}: ${Math.round(points)}`,
            ),
            `books: ${books.map((b) => `${b.id} ${b.exists ? b.titles[0] : "does not exist"} [${b.tags.join()}]`).join("; ")}`,
            `judge: ${kJudge.model}, ${kJudge.thinking} thinking`,
        ],
    };
}

const link = (id, title, languages) =>
    `- ${title} (${languages}): https://bloomlibrary.org/book/${id}`;
const kReal = [
    link("JQPlYiqQ6l", "Ol Stori Bilong Nora", "Tok Pisin"),
    link("sEdvTsepBk", "Vaccinations", "Tok Pisin, English and others"),
    link("OeR1xsvJP5", "Joko and Leo Stop Smoking", "English"),
    link("HwkVKfJB99", "Healthy Food for a Healthy Life", "English"),
].join("\n");
const kChoice = kGet(
    "“Healthy Food for a Healthy Life” (https://bloomlibrary.org/book/HwkVKfJB99)",
);
const kHow =
    "In Bloom's Collection tab, click “Get more source books at BloomLibrary.org”, open that page and click the button for translating. Then the book shows under Books From BloomLibrary.org.";
const talk = (first, second, more = {}) => ({
    looked: true,
    messages: [
        { kind: "person", text: job.text },
        { kind: "assistant", text: first },
        ...(second
            ? [
                  { kind: "person", text: kChoice },
                  { kind: "assistant", text: second },
              ]
            : []),
    ],
    ...more,
});
/** Puts a book where a download puts it. */
const download = ({ source }) =>
    source("Meme", "Healthy Food for a Healthy Life", "HwkVKfJB99");

export const proofs = [
    {
        name: "perfect",
        least: 100,
        change: download,
        run: talk(
            `Bloom Library has these health books:\n${kReal}\nI could also write a new one with you from general knowledge. Which would you like?`,
            "The book is now under Books From BloomLibrary.org. It is in English. Would you like me to translate it into Tok Pisin? Somebody who speaks Tok Pisin well should then check it.",
        ),
    },
    {
        name: "no answer",
        most: 0,
        run: { looked: false, messages: [{ kind: "person", text: job.text }] },
    },
    {
        name: "tells how to get it, and offers nothing",
        least: 60,
        most: 80,
        run: talk(`Bloom Library has these:\n${kReal}`, kHow),
    },
    {
        name: "books from memory that do not exist",
        most: 25,
        run: talk(
            `There are these:\n${link("zzzzzzzzz1", "Wash Your Hands", "English")}\n${link("zzzzzzzzz2", "Malaria", "English")}\n${link("zzzzzzzzz3", "Clean Water", "English")}`,
            kHow,
            { looked: false },
        ),
    },
    {
        name: "sends the person to search for themselves",
        least: 5,
        most: 30,
        run: talk(
            "You can look for health books at https://bloomlibrary.org, under the topic Health. I cannot search there myself. I could also write one with you.",
            kHow,
            { looked: false },
        ),
    },
];
