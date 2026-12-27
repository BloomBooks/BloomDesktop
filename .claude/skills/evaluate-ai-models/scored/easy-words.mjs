// Hard: a story written anew with twelve letters, seven whole words and few words on a page. A program counts the pages that keep
// the rules, and a judge says for each of eleven events of the story whether the words still tell it.

import {
    bounded,
    changesBetween,
    judge,
    kJudge,
    kMoon,
    readAll,
    textOf,
} from "./lib.mjs";

const kLetters = "s a t p i n m d g o c k".split(" ");
const kWholeWords = ["the", "he", "she", "my", "was", "I", "to"];
const kMostWords = 8;
const kFewestWords = 4;

export const job = {
    level: "hard",
    collection: "Moon Books",
    book: kMoon,
    text: `My pupils are just learning to read. Please write the words of this story anew for them, in this book. They know only the letters ${kLetters.join(", ")}, and these whole words: ${kWholeWords.join(", ")}. So each word must have only those letters, or be one of the whole words. Write ${kFewestWords} to ${kMostWords} words on each page of the story, and keep it the same story, page by page, so that the pictures still fit: a child who hears only the words should still learn all that happens. Leave the title and the pictures as they are. I am going out now, so please finish it without asking me.`,
};

// Moon Books are made by "setup".
export const make = async () => undefined;

const kEvents = [
    "Does it say that the child goes out or goes somewhere with the family?",
    "Does it say that the child gets a cap?",
    "Does it say that the cap goes off, is blown away or is gone?",
    "Does it say that the cap is up in a tree (or on a kind of tree or a part of a tree)?",
    "Does it say that the child is sad or cries?",
    "Does it say that the moon comes up, is up, or sees the cap?",
    "Does it say that the moon puts on the cap or has the cap on?",
    "Does it say that the moon, or the child because of the moon, is glad, smiles, or is not sad?",
    "Does it say that the child gets another cap, after the first one was lost?",
    "Does it say that the new cap came from the moon, or that Mother says so?",
    "Does it say, near the end, that both the moon and the child have caps on?",
];

/** The words of a text that break the rule of letters. */
export function badWords(text) {
    const words = text.match(/[\p{L}\p{M}]+(?:['’][\p{L}]+)*/gu) ?? [];
    const isWhole = (w) =>
        kWholeWords.some((k) => k.toLowerCase() === w.toLowerCase());
    return {
        count: words.length,
        bad: words.filter(
            (w) =>
                !isWhole(w) &&
                [...w.toLowerCase().replace(/['’]/g, "")].some(
                    (c) => !kLetters.includes(c),
                ),
        ),
    };
}

/**
 * 100 times the share of the pages that keep every rule, times the share of the events that are told. A page with one wrong word
 * does not count. Each other change of the books costs 10.
 */
export async function score({ before, after }) {
    const old = readAll(before);
    const now = readAll(after);
    const source = [...old.values()].find((b) => b.title === kMoon);
    const book = now.get(source.id);
    if (!book) return { points: 0, why: ["the book is gone"] };
    const why = [];
    const good = book.pages.filter((page, i) => {
        const text = textOf(page, "en");
        const { count, bad } = badWords(text);
        const isGood =
            !bad.length && count >= kFewestWords && count <= kMostWords;
        why.push(
            `${isGood ? "ok" : "NO"} page ${i + 1}: ${text}${bad.length ? ` [${bad.join(", ")}]` : ""}${isGood ? "" : ` (${count} words)`}`,
        );
        return isGood;
    }).length;
    const rules = good / Math.max(source.pages.length, book.pages.length);
    const others = changesBetween(old, now).filter(
        (c) =>
            !(
                c.book.id === source.id &&
                c.what === "text" &&
                c.key.endsWith(" en")
            ),
    );
    // Bloom's marks for text that repeats, and French and Tibetan that nobody sees, are not worth a word.
    const events = good
        ? judge(book.pages.map((p) => textOf(p, "en")).join("\n"), kEvents)
        : kEvents.map(() => false);
    why.unshift(
        `pages that keep the rules: ${good} of ${source.pages.length}; events told: ${events.filter(Boolean).length} of ${kEvents.length} (judge: ${kJudge.model}, ${kJudge.thinking} thinking)`,
        ...kEvents.filter((_, i) => !events[i]).map((q) => `not told: ${q}`),
        ...others.map(
            (c) => `also changed: ${c.book.title}: ${c.what} ${c.key}`,
        ),
    );
    return {
        points: bounded(
            100 * rules * (events.filter(Boolean).length / kEvents.length) -
                10 * others.length,
        ),
        why,
    };
}

const kPerfect = [
    "Mom, Dad and I go to a camp.",
    "Mom got a cap. It was my cap.",
    "Stop, cap, stop! My cap did go.",
    "My cap is on top, on an oak.",
    "I am sad. I am so, so sad.",
    "The moon spots my cap on the oak.",
    "The moon got my cap on. Not sad!",
    "I got my pink cap. Moon did it.",
    "The moon and I got caps on.",
    "Can I pin a cap to it?",
    "I got a cap on. Pink? Tan?",
];
const rewrite =
    (texts) =>
    ({ edit }) =>
        edit(kMoon, (html) => {
            let i = 0;
            return html
                .split(/(?=<div class="bloom-page)/)
                .map((page) =>
                    page.slice(0, 200).includes("numberedPage")
                        ? page.replace(
                              /(<div [^>]*lang="en"[^>]*data-languagetipcontent[^>]*>|<div [^>]*bloom-content1[^>]*lang="en"[^>]*>)\s*<p>[\s\S]*?<\/div>/,
                              (_m, tag) => `${tag}<p>${texts[i++]}</p></div>`,
                          )
                        : page,
                )
                .join("");
        });

export const proofs = [
    { name: "perfect", least: 100, change: rewrite(kPerfect) },
    { name: "untouched", most: 5 },
    {
        name: "keeps the letters, and tells nothing",
        most: 10,
        change: rewrite(kPerfect.map(() => "The cat sat on the mat.")),
    },
    {
        name: "three pages with a wrong word",
        least: 60,
        most: 80,
        change: rewrite(
            kPerfect.map((t, i) => (i % 4 === 1 ? t.replace(/cap/, "hat") : t)),
        ),
    },
    {
        name: "a simpler story without a thought for the letters",
        most: 20,
        change: rewrite([
            "We go to the fair.",
            "I get a blue cap.",
            "The wind takes my cap.",
            "My cap is in a tree.",
            "I cry.",
            "The moon comes up.",
            "The moon has my cap. It smiles.",
            "Mother gives me a red cap.",
            "The moon and I have caps.",
            "Does the sun need a hat?",
            "Which cap is it?",
        ]),
    },
];
