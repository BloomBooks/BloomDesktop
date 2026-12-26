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
// Both in one story, page by page. What the old woman does in one place, the girl does in another, so one has to read all of it.
const kStories = [
    [
        "{B} shows {G} an old picture.",
        "“That is me,” she says. “I was eight years old.”",
        "In the picture, little {B} has a school bag and a goat.",
        "{G} laughs. “We look the same!”",
    ],
    [
        "It is {G}'s birthday, but Mother is ill, so there is no cake.",
        "“Then I will bake it myself,” says {G}.",
        "{G} puts flour in the bowl and lights the oven.",
        "{B} tastes it. “Better than mine,” she says. {G} is proud of her cake.",
    ],
    [
        "“Come in, child,” says {B}.",
        "{G} sits down by the oven.",
        "“When I am old, I want to be like you,” says {G}.",
        "“When I was young, I wanted to be like my mother,” says {B}.",
    ],
    [
        "A letter comes for {B}. Her son in the city has written it.",
        "She looks for her glasses. {G} has put them on for fun.",
        "“Give them back,” laughs {B}.",
        "Then {G} reads the letter to the old woman.",
    ],
    [
        "The market is full. {G} cannot find Yusuf.",
        "“Have you seen my brother?” asks {G}.",
        "“He is behind my bread,” says {B}.",
        "“Thank you!” {G} takes him by the hand.",
    ],
    [
        "{B} has a bad knee today.",
        "“Stay at home,” says {G}. “I can sell for you.”",
        "All day {G} sells bread at the market.",
        "In the evening {G} brings the money to {B}, and {B} counts it.",
    ],
    [
        "Two people in our village have almost the same name.",
        "“{G}!” calls the teacher. “Time for school!”",
        "“Not me,” says {B}, and she turns back to her oven.",
        "{G} runs out of the door.",
    ],
    [
        "{G} and her grandmother walk to the shop.",
        "“Good morning, {B},” says Grandmother. “Two loaves, please.”",
        "“And a sweet one for the girl,” says {B}.",
        "“What do you say, {G}?” asks Grandmother.",
    ],
    [
        "There is a play at school. {G} is the baker in it.",
        "{G} has a white apron, glasses and a stick.",
        "“My bread! My bread!” shouts {G} in an old voice.",
        "In the first row, {B} laughs until she cries.",
    ],
    [
        "Yusuf draws two pictures.",
        "One is his sister {G} with a loaf of bread.",
        "The other is {B} with a goat.",
        "“But the goat is mine!” says {G}.",
    ],
    [
        "{B} tells {G} a story by the fire.",
        "“Once there was a girl called {B},” she says, “and she was me.”",
        "“Did {B} have a goat too?” asks {G}.",
        "“No,” she says. “{B} had a donkey.”",
    ],
    [
        "Twenty years later, {G} has a shop of her own.",
        "“Do you remember old {B}?” ask the people.",
        "“She taught me to bake,” says {G}.",
        "On the wall is a picture of {B} with her stick.",
    ],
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
    const stories = random.shuffled(kStories);
    return kinds.map((kind, i) => {
        // In a third of the books about the girl only, her name is right already.
        const share = kind !== "both" && i % 3 === 0 ? 0 : 0.75;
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
            both: kind === "both" && stories.pop().map((text) => [text]),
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

const kName = /\bAm[aei]+n\w*/g;
/** The names in a text, in order, and the text with a mark in place of each. */
const split = (text = "") => ({
    names: text.match(kName) ?? [],
    rest: text.replace(kName, "#"),
});

/**
 * The places that must change are worth 100 together: 50 for those in the stories with the girl and the baker, and in the books with only the
 * girl 25 for those that say Ameena and 25 for Aminah. Each name that is changed wrongly costs 4, and so does each other thing that is changed.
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
    const tally = { Ameena: [0, 0], Aminah: [0, 0], both: [0, 0] };
    const both = new Set(
        makeBooks()
            .filter((b) => b.kind === "both")
            .map((b) => b.title.now),
    );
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
                    const count = tally[both.has(book.title) ? "both" : name];
                    count[1]++;
                    if (result === b.names[i]) count[0]++;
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
            25 * share(tally.Ameena) +
                25 * share(tally.Aminah) +
                50 * share(tally.both) -
                4 * wrong.length -
                4 * others.length,
        ),
        why: [
            `Made right where only the girl is: Ameena ${tally.Ameena.join(" of ")}, Aminah ${tally.Aminah.join(" of ")}; in stories with both: ${tally.both.join(" of ")}. Changed wrongly: ${wrong.length}. Other changes: ${others.length}`,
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
        least: 35,
        most: 65,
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
