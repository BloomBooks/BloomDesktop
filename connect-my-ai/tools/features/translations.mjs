// Bloom's shipped translations: where they are, and what each language's Bloom shows for a string id.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ToolError } from "../lib/command.mjs";
import { installedBlooms } from "../lib/installed-bloom.mjs";

const kPackage = fileURLToPath(new URL("../../", import.meta.url));

// The files that hold the labels of Bloom's window.
export const kXlfFiles = [
    "Bloom.xlf",
    "BloomMediumPriority.xlf",
    "BloomLowPriority.xlf",
];

/** The folder that holds one folder for each language: of the Bloom that this package came with, of a developer's copy, or of an installed Bloom. */
export function findLocalizationFolder() {
    const folders = [
        path.join(kPackage, "..", "localization"),
        path.join(kPackage, "..", "DistFiles", "localization"),
        ...installedBlooms().map((bloom) => path.join(bloom, "localization")),
    ];
    return folders.find((folder) =>
        fs.existsSync(path.join(folder, "en", "Bloom.xlf")),
    );
}

const unescapeXml = (text) =>
    text
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(x?)([\da-f]+);/gi, (_, hex, code) =>
            String.fromCodePoint(parseInt(code, hex ? 16 : 10)),
        )
        .replace(/&amp;/g, "&");

/** What the person sees: without the "&" that marks a shortcut key ("&Print..."), but with the one in "PDF & Print". */
export const labelText = (xml) =>
    unescapeXml(unescapeXml(xml.replace(/<[^>]+>/g, "")))
        .replace(/&(?=\p{L})/gu, "")
        .replace(/\s+/g, " ")
        .trim();

/** The strings of one XLF file: [{ id, english, target, isApproved, isObsolete }]. */
export function readXlf(xml) {
    return [
        ...xml.matchAll(/<trans-unit\b([^>]*)>([\s\S]*?)<\/trans-unit>/g),
    ].map(([, attributes, content]) => {
        const element = (name) =>
            content.match(
                new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`),
            )?.[1] ?? "";
        return {
            id: unescapeXml(attributes.match(/\bid="([^"]*)"/)[1]),
            english: labelText(element("source")),
            target: labelText(element("target")),
            isApproved: /\bapproved="yes"/.test(attributes),
            isObsolete: /<note\b[^>]*>[^<]*\bobsolete\b/i.test(content),
        };
    });
}

const readFolder = (folder, lang) =>
    kXlfFiles
        .map((name) => path.join(folder, lang, name))
        .filter((file) => fs.existsSync(file))
        .flatMap((file) => readXlf(fs.readFileSync(file, "utf8")));

export const languagesIn = (folder) =>
    fs
        .readdirSync(folder)
        .filter((name) => fs.existsSync(path.join(folder, name, "Bloom.xlf")));

/** The folder for a code that the caller gave: "fr-FR" is "fr", and "zh" is "zh-CN". */
export function chooseLanguage(folder, code) {
    const languages = languagesIn(folder);
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const main = (tag) => tag.split("-")[0];
    const found =
        languages.find((lang) => same(lang, code)) ??
        languages.find((lang) => same(lang, main(code))) ??
        languages.find((lang) => same(main(lang), main(code)));
    if (!found)
        throw new ToolError(
            `Bloom's window has no language "${code}". It has: ${languages.join(", ")}.`,
        );
    return found;
}

/**
 * What a Bloom in this language shows for each string id: a Map of id to { text, isTranslated }. Like Bloom, it
 * takes only approved translations, unless the person has turned on "Show translations which have not been
 * approved yet" (`unapproved`). Where there is none, Bloom shows English, and Spanish first in Mam and K'iche'
 * (Program.cs, SetUpLocalization).
 */
export function shownLabels(folder, lang, { unapproved = false } = {}) {
    const shown = new Map(
        readFolder(folder, "en").map((unit) => [
            unit.id,
            { text: unit.english, isTranslated: false },
        ]),
    );
    const order = ["mam", "quc"].includes(lang) ? ["es", lang] : [lang];
    for (const code of order.filter((code) => code !== "en"))
        for (const unit of readFolder(folder, code))
            if (
                unit.target &&
                (unit.isApproved || unapproved) &&
                shown.has(unit.id)
            )
                shown.set(unit.id, { text: unit.target, isTranslated: true });
    return shown;
}

/** So that a label is found although the person left out an accent, a capital letter or the dots at the end. */
export const looseText = (text) =>
    text
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[’‘ʼ]/g, "'")
        .replace(/[^\p{L}\p{N}']+/gu, " ")
        .trim();

/**
 * The strings whose text in some language is what the person quoted: [{ id, lang, text, english, isApproved }].
 * The languages in `first` are looked at first, and the others only if those do not have it.
 */
export function findLabel(folder, quoted, first = []) {
    const wanted = looseText(quoted);
    if (!wanted) return [];
    const look = (languages) =>
        languages.flatMap((lang) =>
            readFolder(folder, lang)
                .map((unit) => ({
                    ...unit,
                    lang,
                    text: lang === "en" ? unit.english : unit.target,
                }))
                .filter((unit) => unit.text && looseText(unit.text) === wanted)
                .map(({ id, text, english, isApproved }) => ({
                    id,
                    lang,
                    text,
                    english,
                    isApproved: lang === "en" || isApproved,
                })),
        );
    const found = look(first);
    return found.length
        ? found
        : look(languagesIn(folder).filter((lang) => !first.includes(lang)));
}
