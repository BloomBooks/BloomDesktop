// Reads the feature index (connect-my-ai/features/) and searches it.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { looseText } from "./translations.mjs";

export const kIndexFolder = fileURLToPath(
    new URL("../../features/", import.meta.url),
);

/** What holds for the whole index: { bloomVersion, leftOut }. */
export const readIndexInfo = () =>
    JSON.parse(fs.readFileSync(path.join(kIndexFolder, "index.json"), "utf8"));

/** The areas, each with its entries: [{ id, title, sources, entries }]. */
export const readAreas = () =>
    fs
        .readdirSync(kIndexFolder)
        .filter((name) => name.endsWith(".json") && name !== "index.json")
        .map((name) =>
            JSON.parse(fs.readFileSync(path.join(kIndexFolder, name), "utf8")),
        );

/** Every entry, with the area that it is in. */
export const allEntries = (areas = readAreas()) =>
    areas.flatMap((area) =>
        area.entries.map((entry) => ({ ...entry, area: area.id })),
    );

// In the index, a label of Bloom's window is written [Change Layout](EditTab.CustomPage.ChangeLayout).
const kLabel = /\[([^\]]+)\]\(([A-Z][^()]*)\)/g;
/** The fields of an entry that may name labels. */
export const kFieldsWithLabels = ["name", "where", "note"];

/** The labels in a text, in order: [{ english, id }]. */
export const labelsIn = (text = "") =>
    [...text.matchAll(kLabel)].map(([, english, id]) => ({ english, id }));

/** The text with each label written as `show({ english, id })` gives it. */
export const withLabels = (text, show) =>
    text.replace(kLabel, (_, english, id) => show({ english, id }));

const plain = (text = "") => withLabels(text, ({ english }) => english);

// ---- searching ----

const kNoMeaning = new Set(
    `a an the of in on at to for from by with and or but is are was be been am i my me we our us you your it its this that these
    those there here he she they their them his her do does did can could would should shall will may might must have has had how
    what where when which who why want wants need like please make makes made put get gets some any so if then than as not no
    dont doesnt cant isnt im bloom book books something somebody`.split(/\s+/),
);

// Words that people use for one thing. The first of each line stands for all.
const kSameMeaning = [
    "picture image photo photograph drawing illustration pic",
    "text word letter writing",
    "big large bigger larger enlarge increase grow",
    "small tiny smaller shrink reduce little",
    "remove delete erase rid clear",
    "sound audio voice recording recorded record narration narrate",
    "video film movie clip",
    "color colour coloured colored",
    "phone smartphone mobile android tablet",
    "website web online internet",
    "describe description",
    "print printer printed paper",
    "space gap room spacing",
    "quiz question test",
    "middle center centre centered",
    "blind sight",
    "excel spreadsheet xlsx",
    "translate translation translated translator",
    "border frame",
    "bubble balloon",
    "wrong incorrect mistake",
    "misspell misspelled misspelling spell spelling typo",
    "right correct",
    "turn rotate",
    "colleague team teammate",
    "upload publish",
    "begin start",
    "move drag reorder",
].map((line) => line.split(" "));

/** A rough stem, so that "pages" finds "page" and "cropping" finds "crop". */
function stem(word) {
    if (word.length > 4)
        word = word.replace(/(?:ies)$/, "y").replace(/(?:'s|s)$/, "");
    if (word.length > 5)
        word = word
            .replace(/(.)\1(?:ing|ed)$/, "$1")
            .replace(/(?:ing|ed)$/, "");
    return word.length > 3 ? word.replace(/e$/, "") : word;
}
const kMeaning = new Map(
    kSameMeaning.flatMap((words) =>
        words.map((word) => [stem(word), stem(words[0])]),
    ),
);

/** The words of a text that matter for searching. */
export const searchWords = (text) => [
    ...new Set(
        looseText(text)
            .split(/\s+/)
            .map((word) => word.replace(/^'+|'+$/g, ""))
            .filter((word) => word && !kNoMeaning.has(word.replace(/'/g, "")))
            .map(stem)
            .map((word) => kMeaning.get(word) ?? word),
    ),
];

// How much a word counts, by the place where an entry has it.
const kWeights = { name: 3, says: 3, labels: 1.5, rest: 0.6 };

function prepare(entry) {
    const labels = kFieldsWithLabels.flatMap((field) => labelsIn(entry[field]));
    const phrases = [plain(entry.name), ...entry.says].map(searchWords);
    const places = {
        name: searchWords(`${plain(entry.name)} ${entry.id}`),
        says: entry.says.flatMap(searchWords),
        labels: labels.flatMap((label) => searchWords(label.english)),
        rest: searchWords(
            `${plain(entry.where)} ${entry.stores ?? ""} ${plain(entry.note)}`,
        ),
    };
    const weights = new Map();
    for (const [place, words] of Object.entries(places))
        for (const word of words)
            weights.set(
                word,
                Math.max(weights.get(word) ?? 0, kWeights[place]),
            );
    return { entry, weights, phrases };
}

/**
 * The entries that fit the words, the best first: [{ entry, score, share }]. `share` is how much of what was asked
 * the entry has, from 0 to 1, where rare words count for more. Below kWeak, the entry is only a guess.
 */
export function searchEntries(entries, query) {
    const wanted = searchWords(query);
    if (!wanted.length) return [];
    const prepared = entries.map(prepare);
    const rarity = (word) => {
        const count = prepared.filter(
            ({ weights }) => (weights.get(word) ?? 0) >= 1,
        ).length;
        return Math.log(1 + entries.length / (1 + count));
    };
    const rare = new Map(wanted.map((word) => [word, rarity(word)]));
    const sum = (words) =>
        words.reduce((total, word) => total + rare.get(word), 0);
    // A word that no entry has, such as "lion", says little about whether an entry fits, so it counts half.
    const isKnown = (word) => prepared.some(({ weights }) => weights.has(word));
    const all =
        sum(wanted.filter(isKnown)) +
        sum(wanted.filter((word) => !isKnown(word))) / 2;
    return prepared
        .map(({ entry, weights, phrases }) => {
            const found = wanted.filter((word) => weights.has(word));
            const byWord = found.reduce(
                (total, word) => total + weights.get(word) * rare.get(word),
                0,
            );
            // Somebody's own words for it, in one phrase, count for more than the same words scattered about.
            const byPhrase = Math.max(
                ...phrases.map((phrase) => {
                    const common = phrase.filter((word) => rare.has(word));
                    return (
                        (sum(common) * common.length) /
                        Math.max(phrase.length, 1)
                    );
                }),
            );
            const strong = found.filter((word) => weights.get(word) >= 1);
            return {
                entry,
                score: byWord + 3 * byPhrase,
                share: sum(strong) / all,
            };
        })
        .filter(({ share }) => share > 0)
        .sort((a, b) => b.score - a.score);
}
export const kWeak = 0.45;

/** The entries that name a label, the one that is most about it first. `ids` are string ids. */
export function entriesWithLabel(entries, ids) {
    return entries
        .map((entry) => {
            const path = labelsIn(entry.where);
            const last = path.findLastIndex((label) => ids.includes(label.id));
            const english = [
                ...path,
                ...labelsIn(entry.name),
                ...labelsIn(entry.note),
            ].find((label) => ids.includes(label.id))?.english;
            if (!english) return undefined;
            // An entry about the label is named after it, or ends its path there. Others only pass through it.
            const isName = looseText(plain(entry.name)).includes(
                looseText(english),
            );
            const nearEnd = last < 0 ? 0 : (last + 1) / path.length;
            return {
                entry,
                score: (isName ? 2 : 0) + nearEnd - path.length / 100,
            };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score);
}
