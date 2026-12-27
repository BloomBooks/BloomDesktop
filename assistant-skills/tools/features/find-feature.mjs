#!/usr/bin/env node
// Looks a feature of Bloom up in the index of assistant-skills/features/: what it is called, where it is in the
// window, what it changes in the book, and who can do it. It only reads. Node 20 or later, nothing to install.

import { plural, runTool, ToolError } from "../lib/command.mjs";
import {
    allEntries,
    entriesWithLabel,
    kFieldsWithLabels,
    kWeak,
    labelsIn,
    readAreas,
    readIndexInfo,
    searchEntries,
    withLabels,
} from "./feature-index.mjs";
import {
    chooseLanguage,
    findLabel,
    findLocalizationFolder,
    shownLabels,
} from "./translations.mjs";

const kUsage = `Looks up what Bloom can do, where it is in Bloom's window, and whether you can do it yourself.

  node find-feature.mjs "<what the person wants, in English>"     the entries that fit best
  node find-feature.mjs --label "<a label as their Bloom shows it>"   the same, from a label in any language
  node find-feature.mjs --areas                                   what the index covers
  node find-feature.mjs --area <area>                             the names of all entries of one area
  node find-feature.mjs --id <entry>                              one entry by its id

Translate what the person said into English first, and leave a label that they quoted as it is:
  node find-feature.mjs "record the text" --label "Outil de livre audio" --ui-lang fr

  --ui-lang <code>   print the labels as Bloom shows them in this language, such as fr or es, with the English
                     in [ ]. A label that Bloom shows in English there is printed only in English.
  --unapproved       the person's Bloom shows translations that have not been approved yet
  --limit <number>   how many entries (default 4)
  --json             everything, for a program to read

"Nothing fits" does not mean that Bloom cannot do it. Entries under "not-in-bloom" say what it cannot do.
Exit code: 0 done (also when nothing fits), 1 a mistake in the call.`;

const kAgent = {
    files: "You can do it, by changing the book's files",
    command: "You can do it, with a command",
    person: "Only the person can do it, in Bloom's window",
};
const kNoSubstitute =
    "Build no substitute of your own unless they ask for one, knowing this.";
/** What the AI should do about an entry that it cannot do by itself, or that Bloom does not do. */
function adviceFor({ bloomCannot, agent }) {
    if (bloomCannot)
        return agent === "person"
            ? `Say that Bloom does not do this, and what they can do instead. ${kNoSubstitute}`
            : "Say that Bloom does not do this, and offer what you can do.";
    return agent === "person"
        ? `Say that you cannot do this for them yet, and that it may come later. Tell them in a sentence or two how they do it in Bloom, and offer what you can do towards it. ${kNoSubstitute}`
        : "";
}
const kTiers = {
    Pro: "Pro",
    LocalCommunity: "Local Community",
    Enterprise: "Enterprise",
};

/** Gives the function that says how to print a label: as this language's Bloom shows it, or in English. */
function labelPrinter(folder, options) {
    // "Stage {0}" shows a number in Bloom, and other labels have a name there.
    const withoutPlace = (text) => text.replace(/\{\d\}|%\d/g, "…");
    if (!options["ui-lang"])
        return ({ english }) => ({
            shown: withoutPlace(english),
            isTranslated: false,
        });
    const lang = chooseLanguage(folder, options["ui-lang"]);
    const labels = shownLabels(folder, lang, options);
    return ({ english, id }) => {
        const label = labels.get(id);
        return {
            shown: withoutPlace(label?.text ?? english),
            isTranslated: label?.isTranslated ?? false,
        };
    };
}

/** An entry as text, a few lines. */
function describe(entry, printLabel) {
    const show = (text) =>
        withLabels(text, (label) => {
            const { shown, isTranslated } = printLabel(label);
            return isTranslated && shown !== label.english
                ? `"${shown}" [${label.english}]`
                : `"${shown}"`;
        });
    const needs = [
        entry.tier && `the ${kTiers[entry.tier]} subscription or a higher one`,
        entry.experimental && "the experimental feature to be turned on",
    ].filter(Boolean);
    const lines = [
        entry.bloomCannot ? "Bloom itself does not do this." : "",
        `${entry.bloomCannot ? "Instead" : "Where"}: ${show(entry.where)}`,
        entry.bloomCannot && entry.agent === "person"
            ? ""
            : `Who: ${kAgent[entry.agent]}${entry.how ? `: ${entry.how}` : ""}.`,
        entry.stores ? `Stored: ${entry.stores}.` : "",
        needs.length || entry.since
            ? [
                  needs.length ? `Needs ${needs.join(" and ")}.` : "",
                  entry.since ? `New in Bloom ${entry.since}.` : "",
              ]
                  .filter(Boolean)
                  .join(" ")
            : "",
        entry.note ? `Note: ${show(entry.note)}` : "",
        entry.see ? `More: ${entry.see}` : "",
        adviceFor(entry) && `What to tell them: ${adviceFor(entry)}`,
        entry.unchecked
            ? `NOT CHECKED in Bloom's source: ${entry.unchecked.join(", ")}.`
            : "",
    ];
    return [
        `${show(entry.name)}  (${entry.id})`,
        ...lines.filter(Boolean).map((line) => `  ${line}`),
    ]
        .join("\n")
        .replace(/\.\.(?=\n|$)/g, ".");
}

/** An entry for a program: the texts in plain English, and each label with what the person's Bloom shows. */
function asJson(entry, printLabel) {
    const plain = Object.fromEntries(
        Object.entries(entry).map(([key, value]) => [
            key,
            kFieldsWithLabels.includes(key)
                ? withLabels(value, ({ english }) => english)
                : value,
        ]),
    );
    const labels = kFieldsWithLabels
        .flatMap((field) => labelsIn(entry[field]))
        .map((label) => ({ ...label, ...printLabel(label) }));
    return { ...plain, advice: adviceFor(entry) || undefined, labels };
}

/** Looks up a quoted label and the person's words together. */
export function findFeatures({
    words = "",
    label,
    uiLang,
    entries,
    folder,
    limit = 4,
}) {
    // Words in quotation marks may be a label too.
    const quoted = label ?? words.match(/["“«„]\s*([^"”»“]+?)\s*["”»“]/)?.[1];
    const first = [...new Set([...(uiLang ? [uiLang] : []), "en"])];
    const strings = quoted && folder ? findLabel(folder, quoted, first) : [];
    const byLabel = entriesWithLabel(entries, [
        ...new Set(strings.map((string) => string.id)),
    ]);
    // A label that no language has is searched for as words only when there is nothing else to go by.
    const text = strings[0]?.english ?? (words.trim() ? "" : (label ?? ""));
    const byWords = searchEntries(entries, `${words} ${text}`);

    const scores = new Map(byWords.map((found) => [found.entry, found.score]));
    const best = byWords[0]?.score ?? 1;
    for (const { entry, score } of byLabel)
        scores.set(entry, (scores.get(entry) ?? 0) + score * best);
    const sorted = [...scores].sort((a, b) => b[1] - a[1]);
    // What scores far below the best is only noise to the reader.
    const found = sorted
        .filter(([, score]) => score > sorted[0][1] / 3)
        .map(([entry]) => entry);
    const share = byWords.find((one) => one.entry === found[0])?.share ?? 0;
    return {
        strings,
        entries: found.slice(0, limit),
        isWeak: !byLabel.length && share < kWeak,
    };
}

const kNothing = `This does NOT mean that Bloom cannot do it. Try other English words, or look through an area: --areas, then --area <area>.
If you still find nothing, tell the person that you do not know whether Bloom can do this, before you try anything.`;

function main(positionals, options) {
    const areas = readAreas();
    const entries = allEntries(areas);
    const { bloomVersion } = readIndexInfo();
    const folder = findLocalizationFolder();
    if (!folder && (options["ui-lang"] || options.label))
        throw new ToolError(
            "Bloom's translations were not found on this computer, so labels in other languages cannot be looked up. Leave out --ui-lang and --label, and search with English words.",
        );
    const print = (data, text) =>
        console.log(options.json ? JSON.stringify(data, null, 2) : text);

    if (options.areas) {
        const list = areas.map(({ id, title, entries }) => ({
            id,
            title,
            count: entries.length,
        }));
        print(
            { bloomVersion, areas: list },
            list
                .map(
                    ({ id, title, count }) =>
                        `${id}  ${title} (${plural(count, "entry", "entries")})`,
                )
                .join("\n"),
        );
        return 0;
    }

    const printLabel = labelPrinter(folder, options);
    if (options.area) {
        const area = areas.find(({ id }) => id === options.area);
        if (!area)
            throw new ToolError(
                `There is no area "${options.area}". The areas are: ${areas.map(({ id }) => id).join(", ")}.`,
            );
        print(
            {
                bloomVersion,
                ...area,
                entries: area.entries.map((e) => asJson(e, printLabel)),
            },
            `${area.title}. For one of them: --id <entry>\n${area.entries
                .map(
                    (entry) =>
                        `  ${entry.id}: ${withLabels(entry.name, (label) => printLabel(label).shown)}`,
                )
                .join("\n")}`,
        );
        return 0;
    }
    if (options.id) {
        const entry = entries.find(({ id }) => id === options.id);
        if (!entry)
            throw new ToolError(
                `There is no entry "${options.id}". Search for it by words.`,
            );
        print(
            { bloomVersion, entries: [asJson(entry, printLabel)] },
            describe(entry, printLabel),
        );
        return 0;
    }

    const limit = Number(options.limit ?? 4);
    if (!Number.isInteger(limit) || limit < 1)
        throw new ToolError(
            `--limit needs a number from 1, not "${options.limit}".`,
        );
    const result = findFeatures({
        words: positionals.join(" "),
        label: options.label,
        uiLang:
            options["ui-lang"] && chooseLanguage(folder, options["ui-lang"]),
        entries,
        folder,
        limit,
    });
    const [string] = result.strings;
    let labelNote = "";
    if (string)
        labelNote = `"${string.text}" is Bloom's label "${string.english}" (${string.lang}).`;
    else if (options.label)
        labelNote = `No language of Bloom has the label "${options.label}". It may be from another version of Bloom, or not from Bloom.`;
    let heading = `As in Bloom ${bloomVersion}:`;
    if (!result.entries.length)
        heading = `Nothing in the index fits. ${kNothing}`;
    else if (result.isWeak)
        heading = `Nothing in the index fits well. ${kNothing}\nThe nearest entries, which may be about something else:`;
    print(
        {
            bloomVersion,
            label: string,
            fits: Boolean(result.entries.length) && !result.isWeak,
            entries: result.entries.map((entry) => asJson(entry, printLabel)),
        },
        [
            labelNote,
            heading,
            ...result.entries.map(
                (entry) => `\n${describe(entry, printLabel)}`,
            ),
        ]
            .filter(Boolean)
            .join("\n"),
    );
    return 0;
}

await runTool(
    import.meta.url,
    kUsage,
    {
        label: { type: "string" },
        areas: { type: "boolean" },
        area: { type: "string" },
        id: { type: "string" },
        "ui-lang": { type: "string" },
        unapproved: { type: "boolean" },
        limit: { type: "string" },
    },
    main,
    ["areas", "area", "id", "label"],
);
