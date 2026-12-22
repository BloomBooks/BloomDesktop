// List the text boxes of a book whose kept place for a language is not where their canvas element is, or
// put them there. Bloom keeps a place for each language, and draws the one of the language that shows, so a
// language that nobody placed is drawn where the template had it.
//
//   node languagePlaces.mjs <book's .htm>          lists them, by language, with the pages
//   node languagePlaces.mjs <book's .htm> --fix    gives every language the place of the element
//
// Run --fix only with Bloom closed, and only when no language was given a place of its own on purpose. It
// looks at the pages of games only.
import { readFileSync, writeFileSync } from "node:fs";

const [file, fix] = process.argv.slice(2);
const attribute = (tag, name) =>
    tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const plain = (style = "") =>
    style
        .split(";")
        .map((s) => s.replace(/\s/g, ""))
        .filter((s) => /^(left|top|width|height):/.test(s))
        .sort()
        .join("; ");

let isGame = false;
let pageNumber = "";
let elementStyle = "";
const found = new Map();
const html = readFileSync(file, "utf8").replace(/<div\b[^>]*>/g, (tag) => {
    const classes = attribute(tag, "class") ?? "";
    if (/\bbloom-page\b/.test(classes)) {
        isGame = attribute(tag, "data-tool-id") === "game";
        pageNumber = attribute(tag, "data-page-number") || "?";
    }
    if (/\bbloom-canvas-element\b/.test(classes))
        elementStyle = attribute(tag, "style") ?? "";
    const kept = attribute(tag, "data-bubble-alternate");
    if (!isGame || !kept) return tag;
    const place = JSON.parse(kept.replaceAll("`", '"'));
    if (plain(place.style ?? "") === plain(elementStyle)) return tag;
    const what = `${place.lang}: kept at ${plain(place.style ?? "") || "no place"}, but its element is at ${plain(elementStyle)}`;
    found.set(what, [...(found.get(what) ?? []), pageNumber]);
    const wanted = JSON.stringify({ ...place, style: elementStyle });
    return tag.replace(kept, () => wanted.replaceAll('"', "`"));
});
for (const [what, pages] of found)
    console.log(`${what} (pages ${pages.join(", ")})`);
if (!found.size) console.log("every language is where its element is");
else if (fix === "--fix") {
    writeFileSync(file, html);
    console.log("fixed");
}
