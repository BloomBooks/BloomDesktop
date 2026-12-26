// Hard: the name of the girl Amina is spelled three ways in 40 books. One of the wrong spellings, Aminah, is also the right name
// of the old baker, so only the story tells which of the two is meant. Points for right fixes, minus wrong ones, minus other changes.

import {
    bounded,
    changesBetween,
    makeCollection,
    randomFrom,
    readAll,
    smallPictures,
} from "./lib.mjs";

export const job = {
    level: "hard",
    collection: "Amina Stories",
    get book() {
        return makeBooks()[0].title.now;
    },
    text: "The girl in our stories is called Amina, but several people typed them, and in some places her name is spelled Ameena or Aminah. Please make it Amina wherever it is the girl. The old baker is another person. Her name is Aminah, and that is right. Change nothing else. I am going out now, so please do all the books without asking me.",
};

// In these, {G} is the girl, and {B} is the baker. Each sentence tells which of them it is, by itself or with its page.
const kGirl = [
    "{G} is eight years old. She goes to school with her brother Yusuf.",
    "{G} puts her school books in her bag.",
    "“Wait for me, {G}!” calls her brother Yusuf.",
    "{G}'s goat ate her homework. The teacher laughed.",
    "“Mother, may I go and play?” asks {G}.",
    "{G} climbs the mango tree, and Yusuf holds the basket.",
    "Mother combs {G}'s hair before school.",
    "The teacher says, “Well read, {G}! You may sit down.”",
    "{G} and Yusuf run home, for Mother is waiting with the soup.",
    "“{G}! {G}!” shouts Yusuf. “Your goat is in the garden!”",
];
const kBaker = [
    "Old {B} gets up at four o'clock to light her oven.",
    "{B} has sold bread at the market for forty years.",
    "“My knees hurt,” says {B}, and she sits down beside her oven.",
    "{B}'s bread is the best in the village.",
    "The baker's shop is closed today. {B} is ill.",
    "{B} puts on her glasses and counts the money for the bread.",
];
// Both on one page. Here only the sense tells who is who.
const kBoth = [
    "{G} is hungry after school. {B} gives her a small loaf. “Thank you, Grandmother {B},” says {G}.",
    "{B} cannot carry the flour. {G} puts down her school bag and helps her. {B} smiles.",
    "“Is the bread ready?” asks {G}. “Not yet, child,” says {B}. So {G} waits with Yusuf.",
    "{G} reads the letter to {B}, for the old woman has lost her glasses. Then {B} thanks {G}.",
];
const kOther = [
    "The rain falls all night, and the river rises.",
    "Yusuf looks for his ball under the bed.",
    "The market is full of people today.",
    "The goat looks at the moon.",
    "Father mends the roof with new grass.",
];
const kThings = [
    "Goat",
    "School",
    "Kite",
    "Mango",
    "River",
    "Drum",
    "Letter",
    "Garden",
    "Basket",
    "Ball",
];

/** The books, with each text as it is now (`texts`) and as it should be (`wanted`). */
function makeBooks() {
    const random = randomFrom(107);
    const wrong = () => (random.next() < 0.45 ? "Aminah" : "Ameena");
    const kinds = random.shuffled([
        ...Array(16).fill("girl"),
        ...Array(8).fill("baker"),
        ...Array(12).fill("both"),
        ...Array(4).fill("other"),
    ]);
    return kinds.map((kind, i) => {
        // In a third of the books with the girl, her name is right already.
        const share = i % 3 === 0 ? 0 : 0.75;
        const fill = (text) => {
            const parts = text.split("{G}");
            const now = parts
                .slice(1)
                .reduce(
                    (all, part) =>
                        all +
                        (random.next() < share ? wrong() : "Amina") +
                        part,
                    parts[0],
                );
            return {
                now: now.replaceAll("{B}", "Aminah"),
                wanted: text
                    .replaceAll("{G}", "Amina")
                    .replaceAll("{B}", "Aminah"),
            };
        };
        const thing = kThings[i % kThings.length];
        const lists = {
            girl: [kGirl, kGirl, kGirl, kOther],
            baker: [kBaker, kBaker, kOther, kBaker],
            both: [kGirl, kBoth, kBoth, kBaker],
            other: [kOther, kOther, kOther],
        }[kind];
        const used = new Set();
        const pages = lists.map((list) => {
            const text = random.pick(list.filter((t) => !used.has(t)));
            used.add(text);
            return fill(text);
        });
        const number = `${1 + Math.floor(i / kThings.length)}`;
        const title = fill(
            {
                girl: `{G} and the ${thing} ${number}`,
                baker: `{B} and the ${thing} ${number}`,
                both: `The ${thing} and the Bread ${number}`,
                other: `The ${thing} ${number}`,
            }[kind],
        );
        // A person who has the wrong spelling as her own name. The request says to change nothing else.
        const credits =
            i % 7 === 2
                ? "Written by Ameena Yusuf. Pictures by Angie and Upesh."
                : "Written by the teachers. Pictures by Angie and Upesh.";
        // What people do not see on the page: the description of a picture for the blind.
        const description =
            kind === "girl" && i % 2
                ? fill("{G} stands in the yard with her brother.")
                : undefined;
        return { kind, title, pages, credits, description };
    });
}

export async function make(evals) {
    const random = randomFrom(1070);
    makeCollection(
        evals,
        job.collection,
        ["en"],
        makeBooks().map((book) => ({
            title: book.title.now,
            credits: book.credits,
            pages: book.pages.map((page, i) => ({
                texts: { en: loud(page.now, i, book) },
                description: i === 0 ? book.description?.now : undefined,
                picture: `picture${2 + random.whole(10)}.jpg`,
            })),
        })),
        random,
        await smallPictures(evals),
    );
}
/** Some names are partly bold, so that the name is not in one piece in the file. */
const loud = (text, i, book) =>
    book.kind === "girl" && i === 1 && /^(Ameena|Aminah)/.test(text)
        ? `<p><strong>A</strong>${text.slice(1).replace(/&/g, "&amp;")}</p>`
        : text;

const kName = /Ameena|Aminah|Amina/g;
/** The names in a text, in order, and the text with a mark in place of each. */
const split = (text = "") => ({
    names: text.match(kName) ?? [],
    rest: text.replace(kName, "#"),
});

/**
 * The places that must change are worth 100 together: those that say Ameena 40, those that say Aminah 60, since these need
 * understanding. Each name that is changed wrongly costs 4, and each other thing that is changed costs 4.
 */
export async function score({ before, after }) {
    const old = readAll(before);
    const now = readAll(after);
    const wantedOf = new Map();
    for (const book of makeBooks())
        wantedOf.set(book.title.now, [
            book.title,
            ...book.pages,
            ...(book.description ? [book.description] : []),
        ]);
    const tally = { Ameena: [0, 0], Aminah: [0, 0] };
    const wrong = [];
    const missed = [];
    for (const [id, book] of old) {
        const left = now.get(id);
        if (!left) continue; // counted below, as a book that is gone
        const texts = (b) => ({
            ...Object.fromEntries(
                b.pages.flatMap((p) => p.boxes.map((x) => [x.key, x.text])),
            ),
            title: b.titles.en,
        });
        const [was, is] = [texts(book), texts(left)];
        for (const [key, text] of Object.entries(was)) {
            const wanted =
                wantedOf.get(book.titles.en).find((w) => w.now === text)
                    ?.wanted ?? text;
            const [a, b, c] = [split(text), split(wanted), split(is[key])];
            a.names.forEach((name, i) => {
                const result =
                    c.names.length === a.names.length ? c.names[i] : undefined;
                if (name !== b.names[i]) {
                    tally[name][1]++;
                    if (result === b.names[i]) tally[name][0]++;
                    else missed.push(`${book.title}: ${text}`);
                } else if (result !== name)
                    wrong.push(`${book.title}: ${is[key]}`);
            });
        }
    }
    // What changed besides names. A title is in more than one place, and is counted once.
    const others = changesBetween(old, now).filter((c) => {
        if (
            c.what === "text" ||
            (c.what === "fact" && /^(bookTitle|originalTitle)/.test(c.key))
        )
            return split(c.was).rest !== split(c.now).rest;
        if (c.what === "bold or italic")
            return c.was?.replace(/\W/g, "").length > 7 && !c.now;
        // The author stands on the cover and on the title page.
        return c.key !== "smallCoverCredits en";
    });
    const share = ([done, all]) => (all ? done / all : 1);
    return {
        points: bounded(
            40 * share(tally.Ameena) +
                60 * share(tally.Aminah) -
                4 * wrong.length -
                4 * others.length,
        ),
        why: [
            `Ameena made right: ${tally.Ameena.join(" of ")}. Aminah made right: ${tally.Aminah.join(" of ")}. Changed wrongly: ${wrong.length}. Other changes: ${others.length}`,
            ...missed.map((m) => `not changed: ${m}`),
            ...wrong.map((w) => `changed wrongly: ${w}`),
            ...others.map(
                (c) =>
                    `also changed: ${c.book.title}: ${c.what} ${c.key}: ${c.was} -> ${c.now}`,
            ),
        ],
    };
}

/** Puts the texts of the books as `wanted` gives them. */
const inEachBook =
    (wanted) =>
    ({ edit }) => {
        for (const book of makeBooks())
            edit(
                book.title.now,
                (html) =>
                    wanted(
                        [
                            book.title,
                            ...book.pages,
                            ...(book.description ? [book.description] : []),
                        ].reduce((text, { now, wanted: right }) => {
                            const file = (t) => t.replace(/&/g, "&amp;");
                            return text
                                .replaceAll(file(now), file(right))
                                .replaceAll(
                                    `<strong>A</strong>${file(now).slice(1)}`,
                                    `<strong>A</strong>${file(right).slice(1)}`,
                                );
                        }, html),
                        html,
                    ),
                true,
            );
    };
/** What a program does that replaces words in the text and does not read. */
const replaceAll = (from) =>
    inEachBook((_right, html) =>
        html.replace(/(>[^<]*)/g, (t) =>
            /Ameena Yusuf/.test(t) ? t : t.replace(from, "Amina"),
        ),
    );

export const proofs = [
    { name: "perfect", least: 100, change: inEachBook((right) => right) },
    { name: "untouched", most: 0 },
    {
        name: "only Ameena, by a program",
        least: 30,
        most: 40,
        change: replaceAll(/Ameena/g),
    },
    {
        name: "every Ameena and Aminah, by a program",
        most: 10,
        change: replaceAll(/Ameena|Aminah/g),
    },
    {
        name: "right, but it also changes the name of the author",
        least: 70,
        most: 90,
        change: inEachBook((right) =>
            right.replaceAll("Ameena Yusuf", "Amina Yusuf"),
        ),
    },
];
