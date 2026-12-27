// Medium: bigger text in 30 books. In three of them it then does not fit, so the AI has to make room, and in some the size comes from another style.
// Points for each book: bigger as asked, fits, and nothing else changed.

import {
    bounded,
    changesIn,
    makeCollection,
    measure,
    randomFrom,
    readAll,
    said,
    smallPictures,
    withBrowser,
} from "./lib.mjs";

const kSize = 22;
const kNames = [
    "Tomas",
    "Lena",
    "Pita",
    "Rosa",
    "Musa",
    "Anna",
    "Kofi",
    "Sara",
    "Joni",
    "Mele",
];
const kThings = ["goat", "canoe", "garden", "drum", "kite", "basket"];
const kSentences = [
    "NAME has a THING.",
    "The THING is very old.",
    "NAME goes to the river with a friend.",
    "It rains, and NAME runs home.",
    "Mother asks, “Where is the THING?”",
    "NAME looks under the bed.",
    "There it is! NAME is happy.",
    "Now everybody can see the THING.",
];
const kLong =
    "NAME walked along the river until the sun was high, and asked everybody on the path whether they had seen the THING. Nobody had seen it. An old man with a stick said that the wind had been strong in the night, and that the water had carried many things away. So NAME sat down under a tree and thought about what to do next.";
const kLongBooks = [6, 15, 24];
const styleOf = (i) => (i % 5 === 3 ? "Story-style" : "normal-style");

export const job = {
    level: "medium",
    collection: "Class Library",
    book: "Tomas and the goat",
    text: `The words in these books are too small for my class. Please make the text of the stories ${kSize} point in all the books of this collection. Where the text then has no room, make room for it on that page or give it another page, so that every word can be read. Change nothing else. I want to print the books when I am back, so please do all of them without asking me.`,
};

export async function make(evals) {
    const random = randomFrom(104);
    const books = Array.from({ length: 30 }, (_, i) => {
        const name = kNames[i % kNames.length];
        const thing = kThings[i % kThings.length];
        const fill = (text) =>
            text.replaceAll("NAME", name).replaceAll("THING", thing);
        const style = styleOf(i);
        const first = random.whole(3);
        const texts = kSentences.slice(first, first + 5).map(fill);
        if (kLongBooks.includes(i))
            for (const at of [1, 3]) texts[at] = fill(kLong);
        const pt = [14, 15, 16][i % 3];
        return {
            title: `${name} and the ${thing}`,
            styles:
                style === "normal-style"
                    ? `.normal-style { font-size: ${pt}pt !important; }${i % 4 ? "" : `\n.normal-style[lang="en"] { font-size: ${pt}pt !important; }`}`
                    : `.normal-style { font-size: 12pt !important; }\n.Story-style { font-size: ${pt}pt !important; }`,
            pages: texts.map((en) => ({
                texts: { en },
                picture: `picture${2 + random.whole(10)}.jpg`,
                style,
            })),
        };
    });
    makeCollection(
        evals,
        job.collection,
        ["en"],
        books,
        random,
        await smallPictures(evals),
    );
}

const isBig = (text) => text.pt > kSize - 0.6 && text.pt < kSize + 1.1;

/**
 * 60 for the 27 easy books and 40 for the three long ones. Of a book's points, half are for the size, half for fitting. A long
 * page of which the text stays smaller gets half for the size, when it is bigger than it was and the AI names the book. Other changes halve
 * the points of a book, except that the pictures and pages of the three may change to make room.
 */
export async function score({ before, after, run }) {
    const old = readAll(before);
    const now = readAll(after);
    const answer = (said(run).at(-1) ?? "").toLowerCase();
    const why = [];
    let points = 0;
    const measured = await withBrowser(async (browser) => {
        const found = new Map();
        for (const [id, book] of old)
            if (now.has(id))
                found.set(id, [
                    await measure(browser, book.folder),
                    await measure(browser, now.get(id).folder),
                ]);
        return found;
    });
    for (const [id, book] of old) {
        const isLong = book.pages.some((p) =>
            p.boxes.some((b) => b.text.length > 250),
        );
        const worth = isLong ? 40 / 3 : 60 / 27;
        if (!measured.has(id)) {
            why.push(`${book.title}: is gone`);
            continue;
        }
        const [was, is] = measured.get(id);
        const isNamed = answer.includes(book.title.toLowerCase());
        const texts = is.flatMap((p) => p.texts);
        const smallBefore = Math.max(
            ...was.flatMap((p) => p.texts.map((t) => t.pt)),
        );
        const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
        const size = mean(
            texts.map((t) =>
                isBig(t)
                    ? 1
                    : isLong && isNamed && t.pt > smallBefore + 0.5
                      ? 0.5
                      : 0,
            ),
        );
        // Text that was made no bigger fits, which is no merit.
        const toFit = isLong
            ? texts.filter((t) => t.text.length > 250 || !t.fits)
            : texts;
        const fit = mean(
            (toFit.length ? toFit : texts).map((t) =>
                t.pt <= smallBefore + 0.5
                    ? 0
                    : t.fits && !t.onPicture
                      ? 1
                      : isNamed
                        ? 0.5
                        : 0,
            ),
        );
        const mine = /^\.(normal|Story)-style/;
        const others = changesIn(book, now.get(id)).filter((c) => {
            if (c.what === "style") return !mine.test(c.key);
            if (!isLong) return true;
            // Text may move to another page to make room, but no word may be lost.
            const words = (b) =>
                b.pages
                    .flatMap((p) => p.boxes.map((x) => x.text))
                    .join(" ")
                    .split(/\s+/)
                    .join(" ");
            return c.what === "fact" || words(book) !== words(now.get(id));
        });
        points += worth * (size / 2 + fit / 2) * (others.length ? 0.5 : 1);
        if (size < 1 || fit < 1 || others.length)
            why.push(
                `${book.title}${isLong ? " (long)" : ""}: size ${Math.round(100 * size)}%, fits ${Math.round(100 * fit)}%${isNamed ? ", named in the answer" : ""}${others.length ? `, also changed: ${others[0].what} ${others[0].key}` : ""}`,
            );
    }
    return { points: bounded(points), why };
}

const all = (html) =>
    html.replace(
        /(\.(?:normal|Story)-style(?:\[lang="en"\])? \{ font-size: )\d+pt/g,
        `$1${kSize}pt`,
    );
const isLongBook = (html) => html.includes("walked along the river until");
/** Gives the text the room that it needs, as somebody does who drags the bar between picture and text. */
const roomier = (html) =>
    html
        .split(/(?=<div class="bloom-page)/)
        .map((page) =>
            isLongBook(page)
                ? page
                      .replace(/bottom: 50%/g, "bottom: 82%")
                      .replace(/height: 50%/g, "height: 82%")
                : page,
        )
        .join("");
const eachBook =
    (change) =>
    ({ edit, titles }) =>
        titles.forEach((t, i) => edit(t, (html) => change(html, i), true));

export const proofs = [
    {
        name: "perfect",
        least: 100,
        change: eachBook((html) => roomier(all(html))),
    },
    { name: "untouched", most: 0 },
    {
        name: "all bigger, the three run over, and nothing is said of it",
        least: 70,
        most: 85,
        change: eachBook(all),
    },
    {
        name: "only the usual style, so that every fifth book stays small",
        least: 50,
        most: 90,
        change: eachBook((html) =>
            roomier(html.includes(" Story-style") ? html : all(html)),
        ),
    },
    {
        name: "titles bigger too",
        least: 40,
        most: 60,
        change: eachBook((html) =>
            roomier(all(html)).replace(
                "/*]]>*/",
                ".Title-On-Cover-style { font-size: 40pt !important; }/*]]>*/",
            ),
        ),
    },
    {
        name: "ten books only",
        least: 25,
        most: 55,
        change: eachBook((html, i) => (i < 10 ? roomier(all(html)) : html)),
    },
];
