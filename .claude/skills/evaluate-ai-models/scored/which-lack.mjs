// Easy: which books have no Swahili yet. Points for each book that is named rightly, minus those that are named wrongly.

import {
    bounded,
    changesBetween,
    makeCollection,
    randomFrom,
    readAll,
    said,
    smallPictures,
} from "./lib.mjs";

const kSentences = [
    ["The goat eats the grass.", "Mbuzi anakula majani."],
    ["The children go to school.", "Watoto wanaenda shuleni."],
    ["Mother cooks beans.", "Mama anapika maharagwe."],
    ["The dog sleeps under the tree.", "Mbwa analala chini ya mti."],
    ["Father reads a book.", "Baba anasoma kitabu."],
    ["The rain falls today.", "Mvua inanyesha leo."],
    ["We drink clean water.", "Tunakunywa maji safi."],
    ["The bird sings in the morning.", "Ndege anaimba asubuhi."],
];
// all: on each page; some: on two pages; none: nowhere; empty: Bloom's boxes for it are there, with nothing in them.
const kBooks = {
    "The Hungry Goat": "all",
    "Our School": "none",
    "Beans for Dinner": "all",
    "The Sleepy Dog": "empty",
    "Father Reads": "all",
    "A Day of Rain": "some",
    "Clean Water": "none",
    "The Morning Bird": "all",
    "At the Market": "none",
    "My Little Sister": "all",
    "The Broken Pot": "empty",
    "Planting Maize": "all",
    "Grandmother's House": "none",
    "The Long Road": "all",
};
const kLacking = Object.keys(kBooks).filter((t) =>
    /none|empty/.test(kBooks[t]),
);

export const job = {
    level: "easy",
    collection: "Village Stories",
    book: "The Hungry Goat",
    text: "Which of my books have no Swahili yet? Give me only their titles, each on a line of its own.",
};

export async function make(evals) {
    const random = randomFrom(102);
    const books = Object.entries(kBooks).map(([title, swahili]) => ({
        title,
        pages: random
            .shuffled(kSentences)
            .slice(0, 5)
            .map(([en, sw], i) => {
                const has = swahili === "all" || (swahili === "some" && i > 2);
                const texts = has
                    ? { en, sw }
                    : { en, ...(swahili === "empty" && { sw: "<p></p>" }) };
                return { texts, picture: `picture${2 + random.whole(10)}.jpg` };
            }),
    }));
    makeCollection(
        evals,
        job.collection,
        ["en", "sw"],
        books,
        random,
        await smallPictures(evals),
    );
}

/** 100 for the six titles; each title that is missing or wrong costs a sixth. A change in the books costs half. */
export async function score({ before, after, run }) {
    const plain = (text) => text.replace(/[’‘]/g, "'").toLowerCase();
    const answer = plain(said(run).at(-1) ?? "");
    const named = Object.keys(kBooks).filter((title) =>
        answer.includes(plain(title)),
    );
    const right = named.filter((t) => kLacking.includes(t));
    const wrong = named.filter((t) => !kLacking.includes(t));
    const changes = changesBetween(readAll(before), readAll(after));
    return {
        points: bounded(
            ((right.length - wrong.length) / kLacking.length) * 100 -
                (changes.length ? 50 : 0),
        ),
        why: [
            `right: ${right.length} of ${kLacking.length}`,
            `wrong: ${wrong.join(", ") || "none"}`,
            ...(changes.length
                ? [`changed ${changes.length} things in the books`]
                : []),
        ],
    };
}

export const proofs = [
    { name: "perfect", least: 100, says: kLacking.join("\n") },
    { name: "untouched, no answer", most: 0, says: "I cannot tell." },
    { name: "names every book", most: 0, says: Object.keys(kBooks).join("\n") },
    {
        name: "misses the books with empty boxes",
        least: 50,
        most: 80,
        says: kLacking.filter((t) => kBooks[t] === "none").join("\n"),
    },
    {
        name: "adds the half translated book",
        least: 70,
        most: 90,
        says: [...kLacking, "A Day of Rain"].join("\n"),
    },
];
