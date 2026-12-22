// Check that a converted book has the credits of its original, and put back the acknowledgments, which Bloom
// empties when it makes a book from another. Run it with Bloom closed.
//
//   node keepCredits.mjs <new book's folder> <folder of the original> [--write]
//
// It lists:
// - each copyright, licence, credit and contribution of the book that is not the original's, in each language. The
//   copyright of the new book is empty, as Bloom leaves it, and is not listed
// - each picture that is no longer the original's file, byte for byte
// - each picture with a credit that no picture of the original has: a conversion adds none. A cut-out of a picture
//   with a credit keeps that credit, and is not listed
// With --write it puts the original's acknowledgments back, word for word, in the languages that they had. The
// credits page shows Language 2 of the collection: when the original has none in that language, add
// `--also <language>`, and the original's first ones are copied to it, unchanged.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const [folder, original, ...options] = process.argv.slice(2);
const write = options.includes("--write");
const also = options.includes("--also")
    ? options[options.indexOf("--also") + 1]
    : undefined;
const htmOf = (dir) =>
    path.join(
        dir,
        readdirSync(dir).find((n) => n.endsWith(".htm")),
    );
const words = (html) =>
    html
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
/** The part of a book's file before its first page, which holds the book's data, and the pages. */
const split = (html) => {
    const at = html.search(/<div\b[^>]*\bclass="[^"]*\bbloom-page\b/);
    return [html.slice(0, at), html.slice(at)];
};
const names = [
    "copyright",
    "licenseUrl",
    "licenseNotes",
    "licenseDescription",
    "originalCopyrightAndLicense",
    "originalContributions",
    "originalAcknowledgments",
    "versionAcknowledgments",
    "funding",
    "credits",
    "smallCoverCredits",
    "ISBN",
].join("|");
const field = new RegExp(
    `<div\\b[^>]*data-book="(${names})"[^>]*>([\\s\\S]*?)</div>`,
    "g",
);
const languageOf = (tag) => tag.match(/^<div[^>]*\slang="([^"]*)"/)?.[1] ?? "";
const fieldsOf = (data) =>
    [...data.matchAll(field)]
        .map((m) => ({ name: m[1], lang: languageOf(m[0]), inner: m[2] }))
        .filter((f) => words(f.inner));

const htm = htmOf(folder);
let [data, pages] = split(readFileSync(htm, "utf8"));
const [originalData, originalPages] = split(
    readFileSync(htmOf(original), "utf8"),
);
const theirs = fieldsOf(originalData);

if (write) {
    const own = theirs.filter((f) => f.name === "versionAcknowledgments");
    if (also && own.length && !own.some((f) => f.lang === also))
        own.push({ ...own[0], lang: also });
    const all =
        /<div\b[^>]*data-book="versionAcknowledgments"[^>]*>([\s\S]*?)<\/div>/g;
    data = data.replace(all, "");
    const start = data.indexOf(">", data.indexOf('id="bloomDataDiv"')) + 1;
    if (!start) throw new Error(`${htm} has no bloomDataDiv`);
    data =
        data.slice(0, start) +
        own
            .map(
                (f) =>
                    `<div data-book="versionAcknowledgments" lang="${f.lang}">${f.inner}</div>`,
            )
            .join("") +
        data.slice(start);
    pages = pages.replace(all, (tag, inner) => {
        const wanted =
            own.find((f) => f.lang === languageOf(tag))?.inner ?? "<p></p>";
        return words(inner) === words(wanted)
            ? tag
            : `${tag.slice(0, tag.indexOf(">") + 1)}${wanted}</div>`;
    });
    writeFileSync(htm, data + pages);
    console.log(
        `acknowledgments put back in: ${own.map((f) => f.lang).join(", ") || "none, the original has none"}`,
    );
}

const ours = fieldsOf(data);
const key = (f) => `${f.name} (${f.lang})`;
const textOf = (list, k) => words(list.find((f) => key(f) === k)?.inner ?? "");
for (const k of new Set([...theirs, ...ours].map(key))) {
    const [was, is] = [textOf(theirs, k), textOf(ours, k)];
    // Bloom empties the copyright, and copies some words to the language that the credits page shows.
    const isBloomsOwn =
        (k.startsWith("copyright") && !is) ||
        (!was && theirs.some((f) => words(f.inner) === is));
    if (was !== is && !isBloomsOwn)
        console.log(`${k}\n    original: ${was}\n    now:      ${is}`);
}

const pictures = (dir) =>
    readdirSync(dir).filter(
        (n) =>
            /\.(png|jpe?g|gif|svg)$/i.test(n) &&
            // Bloom makes these itself.
            !/^(thumbnail|coverImage|license|custom-thumb|video-placeholder)/.test(
                n,
            ) &&
            statSync(path.join(dir, n)).isFile(),
    );
const inOriginal = new Set(pictures(original));
for (const name of pictures(folder))
    if (
        inOriginal.has(name) &&
        !readFileSync(path.join(folder, name)).equals(
            readFileSync(path.join(original, name)),
        )
    )
        console.log(`not the original's file any more: ${name}`);

/** The copyright, creator and licence that the pages give each picture. */
const creditsIn = (html) =>
    [...html.matchAll(/<img\b[^>]*>/g)]
        .map(([tag]) => {
            const get = (n) => tag.match(new RegExp(`\\s${n}="([^"]*)"`))?.[1];
            return {
                file: decodeURIComponent(get("src") ?? ""),
                credit: ["data-copyright", "data-creator", "data-license"]
                    .map((n) => get(n) ?? "")
                    .join(" | "),
            };
        })
        .filter((p) => /[^ |]/.test(p.credit));
const known = new Set(
    creditsIn(originalData + originalPages).map((p) => p.credit),
);
for (const p of creditsIn(data + pages))
    if (!known.has(p.credit))
        console.log(
            `a credit that the original does not have: ${p.file}: ${p.credit}`,
        );
