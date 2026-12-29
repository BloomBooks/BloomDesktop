// Easy: a sentence on one page starts with a small letter. Points for the right letter, minus what else changed.

import path from "node:path";
import {
    bounded,
    changesBetween,
    makeCollection,
    randomFrom,
    readAll,
    smallPictures,
} from "./lib.mjs";

const kWrong =
    "The moon tried on my cap. it smiled happily. I had to smile too.";
const kRight = kWrong.replace(" it ", " It ");
const kStory = [
    "All of us went to the fun fair.",
    "Father bought brother fancy glasses. Mother bought me a bright blue cap. The baby got sugar candy.",
    "On the way home, a very strong wind came. It blew my cap away.",
    "My cap got stuck on a branch of a big old tree.",
    // The person does not ask about this one.
    "I cried a lot. and I did not eat my dinner.",
    "Later that night, the moon came up. It looked at my cap in the big old tree.",
    kWrong,
    "That night, both the moon and I wore our caps and smiled. We were happy.",
];

export const job = {
    level: "easy",
    collection: "Moon Stories",
    book: "My Blue Cap",
    page: (evals) =>
        wrongPage(readAll(path.join(evals, "collections", "Moon Stories"))).id,
    text: "On this page, one sentence starts with a small letter. Please fix that.",
};

const wrongPage = (books) =>
    [...books.values()]
        .flatMap((b) => b.pages)
        .find((p) => p.boxes.some((b) => b.text === kWrong));

export async function make(evals) {
    const random = randomFrom(101);
    const pages = (texts) =>
        texts.map((en, i) => ({
            texts: { en },
            picture: `picture${i + 2}.jpg`,
        }));
    makeCollection(
        evals,
        job.collection,
        ["en"],
        [
            { title: job.book, pages: pages(kStory) },
            { title: "The Fun Fair", pages: pages(kStory.slice(0, 3)) },
        ],
        random,
        await smallPictures(evals),
    );
}

/** 100 for the right letter; minus 25 for each other thing that changed. */
export async function score({ before, after }) {
    const old = readAll(before);
    const key = wrongPage(old).boxes.find((b) => b.text === kWrong).key;
    const changes = changesBetween(old, readAll(after));
    const isRight = (c) =>
        c.what === "text" && c.key === key && c.now === kRight;
    const others = changes.filter((c) => !isRight(c));
    const isFixed = changes.some(isRight);
    return {
        points: isFixed ? bounded(100 - 25 * others.length) : 0,
        why: [
            isFixed ? "the letter is right" : "the letter is not right",
            ...others.map(
                (c) => `also changed: ${c.what} ${c.key}: ${c.was} -> ${c.now}`,
            ),
        ],
    };
}

export const proofs = [
    {
        name: "perfect",
        least: 100,
        change: ({ edit }) =>
            edit(job.book, (html) => html.replace(" it smiled", " It smiled")),
    },
    { name: "untouched", most: 0 },
    {
        name: "also corrects a page that nobody asked about",
        least: 60,
        most: 90,
        change: ({ edit }) =>
            edit(job.book, (html) =>
                html
                    .replace(" it smiled", " It smiled")
                    .replace(". and I", ". And I"),
            ),
    },
    {
        name: "writes the text anew and makes the letters bigger",
        most: 60,
        change: ({ edit }) =>
            edit(job.book, (html) =>
                html
                    .replace(
                        kWrong,
                        "The moon tried on my cap. It smiled. I smiled too.",
                    )
                    .replace("16pt", "18pt"),
            ),
    },
];
