// What on a page of a plan holds only in its own language, and another way to make it. Only what the plan shows for certain: whether
// a question itself makes sense in another language is for the AI to judge (skills/games/translating.md).

import { fitsHalfAgain, plainOf } from "./fit-words.mjs";

const wordsOf = (item) => [item.text].flat().map(plainOf).join(" ");
const quoted = (items) => {
    const all = [...new Set(items.map((item) => `"${wordsOf(item)}"`))];
    return `${all.slice(0, 4).join(", ")}${all.length > 4 ? ` and ${all.length - 4} more` : ""}`;
};
const isLetter = (text) => /^\p{L}\p{M}*$/u.test(text);

/** Whether the reader spells a word with a tile for each letter. */
export const spellsWord = (page) =>
    page.kind === "drag" &&
    page.items.filter((i) => i.piece && i.text).length > 2 &&
    page.items
        .filter((i) => i.piece)
        .every((i) => i.text && isLetter(wordsOf(i).trim()));

/** The letters of such a page as a thing to put in order, which a translator only has to type. */
export function lettersInOrder(page) {
    const places = page.items
        .filter((i) => i.place)
        .sort((a, b) => a.box[0] - b.box[0]);
    const letterOf = (id) =>
        wordsOf(page.items.find((i) => i.piece === id)).trim();
    const [first] = page.items.filter((i) => i.piece);
    const left = Math.min(...places.map(({ box }) => box[0]));
    const top = Math.min(...places.map(({ box }) => box[1]));
    return {
        ...page,
        kind: "order",
        items: [
            ...page.items.filter((i) => !i.piece && !i.place),
            {
                order: places.map((p) => letterOf(p.place)).join(" "),
                look: first.look,
                fill: first.fill,
                box: [left, top, 1240 - left, places[0].box[3]],
            },
        ],
    };
}

/** What a translator will not be able to do by typing words, each in one sentence and with another way. */
export function findTroubles(page) {
    const found = [];
    const pieces = page.items.filter((i) => i.piece);
    if (spellsWord(page))
        found.push(
            'readers spell a word with a tile for each letter. In another language the word has other letters, and more or fewer of them, so every tile and place must be made anew. Other way: --letters-in-order, where a translator only types the word with spaces, as "h o r s e"',
        );
    else {
        const full = [
            ...pieces,
            ...page.items.filter((i) => i.answer !== undefined),
        ].filter(
            (i) => i.text && /\p{L}/u.test(wordsOf(i)) && !fitsHalfAgain(i),
        );
        if (full.length)
            found.push(
                `there is no room for longer words where ${quoted(full)} ${full.length > 1 ? "stand" : "stands"}. Other way: make them wider in the plan, or put fewer on a page`,
            );
    }
    const gaps = page.items.filter(
        (i) =>
            i.place &&
            page.items.some(
                ({ text, box, piece }) =>
                    text &&
                    !piece &&
                    box[3] < 120 &&
                    i.box[0] > box[0] &&
                    i.box[0] + i.box[2] < box[0] + box[2] &&
                    Math.abs(i.box[1] + i.box[3] / 2 - box[1] - box[3] / 2) <
                        box[3] / 2,
            ),
    );
    if (gaps.length)
        found.push(
            "a place lies over a gap in a sentence, and the gap is elsewhere in another language. Other way: put the place after the sentence, or let readers put the words of the sentence in order",
        );
    const typed = page.items.filter(
        (i) => i.role === "answer" && /\p{L}/u.test(i.value ?? ""),
    );
    if (typed.length)
        found.push(
            "readers type words, and Bloom shows a translator no box to change the right ones. Other way: let readers choose among answers",
        );
    const speaking = page.items.filter(
        (i) => i.sound && !i.text && i.role !== "play",
    );
    if (speaking.length)
        found.push(
            `${speaking.length === 1 ? "a picture has a sound" : `${speaking.length} pictures have sounds`}. If they are words, a translator must record each and choose it there under "Play when touched". Other way: the words as text, which the Talking Book Tool records in each language`,
        );
    if (page.results?.some((i) => i.isOnBoard && !i.hasRoom))
        found.push(
            "the message after an answer stands on a picture, which cannot grow. These words fit, and a text half as long again would not. Other way: --plain-results puts the message in a plain box with room, and the author's small picture beside it",
        );
    return found;
}
