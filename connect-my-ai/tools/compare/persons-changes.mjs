// Tells what a person changed in a book from what Bloom changes by itself. Bloom writes a book anew
// whenever it reads it: it makes the front and back pages again, lays out pictures, tidies the text's
// markup, writes meta.json, and names the folder after the title.

import { compareBooks } from "./book-diff.mjs";
import { unitOf } from "../lib/collection-files.mjs";
import {
    pairBooks,
    prefetchForComparing,
    storedSide,
} from "./book-folders.mjs";

// What the person can choose that is only in meta.json. The rest of that file repeats what is in the
// book, or is Bloom's own.
const kChoicesInMetaJson = new Set([
    "draft",
    "nameLocked",
    "a11y_NoEssentialInfoByColor",
    "a11y_NoTextIncludedInAnyImages",
    "author",
    "summary",
    "typicalAgeRange",
    "readingLevelDescription",
    "subjects",
    "hazards",
    "a11yFeatures",
    "a11yLevel",
    "a11yCertifier",
    "internetLimits",
]);
// The same for the settings in the book data. Bloom works out the others there.
const kChoicesInBookData =
    /^(contentLanguage|topic|levelOfBook|kind of reader|.*Layout)/i;
// What Bloom writes for a choice that nobody has made.
const kNotChosen = new Set(["none", "false", "null", '""', "[]", "0"]);

// The only files that count for themselves. Pictures, recordings and settings are compared by what they are
// in the book, so that Bloom may delete those that no page uses, and Bloom writes the other stylesheets.
const kPersonsFiles = /^(customBookStyles\d*\.css|activities\/.+)$/i;

/** Whether a changed setting is the person's choice. `setting` is an entry of compareBooks' settings. */
function isChoice({ file, field, before, after, isInFirstFile }) {
    if (kNotChosen.has(before) && kNotChosen.has(after)) return false;
    if (file === "meta.json")
        return kChoicesInMetaJson.has(field.split(".")[0]);
    // Bloom chooses the theme when it writes the first appearance.json of a book, nearly always one of these two.
    if (field === "cssThemeName" && isInFirstFile)
        return !/^"(default|legacy-5-6)"$/.test(after);
    // Bloom works these out from pageNumber-position, and writes them later.
    if (file === "appearance.json")
        return !/^pageNumber-(show|(left|right)-margin-override)$/.test(field);
    // Bloom itself writes "IncludeByDefault" or "ExcludeByDefault" for a language until the person chooses.
    if (/^bloom(PUB|Library)\.(text|audio|sign)Langs\./.test(field))
        return /^"(Include|Exclude)"$/.test(after);
    // Bloom adds what a newer version knows to publish-settings.json.
    if (file === "publish-settings.json")
        return before !== "none" && after !== "none";
    return kChoicesInBookData.test(field);
}

/**
 * What in a comparison of one book (from compareBooks) is a person's work, as a list of plain words such
 * as "text" and "pictures". Empty when Bloom alone can have made all of it.
 */
export function whatIsReal(found) {
    // Bloom changes to the newer name of its font, and writes "! important" without the space.
    const inNewForm = (rules) =>
        rules
            .replaceAll("Andika New Basic", "Andika")
            .replaceAll("! important", "!important");
    const real = {
        text: [
            // Bloom copies some texts to the languages of the collection, and works out the original title.
            ...found.text.wording.filter(
                (d) =>
                    !d.isByBloom &&
                    d.alsoIn === undefined &&
                    d.page !== "book data: originalTitle",
            ),
            ...found.text.moved,
            ...found.text.formatting,
            // Bloom puts bare text into a paragraph, and tidies spaces.
            ...found.text.spacing.filter(
                (d) =>
                    /paragraphs, now/.test(d.detail) && !/^0 /.test(d.detail),
            ),
        ],
        pictures: [
            // Bloom copies the credit in the picture file to the page.
            ...found.pictures.changed.filter(
                (d) => !/^(copyright|creator|license) /.test(d.change),
            ),
            ...found.pictures.placed.filter(
                (d) => d.change === "moved to another page",
            ),
            ...found.layout.onPictures,
        ],
        recordings: [
            ...found.audio.changed,
            ...found.audio.notes.filter((d) => d.recording),
        ],
        pages: [
            // Bloom drops a class that it no longer uses.
            ...found.pages.content.filter(
                (d) => d.detail !== "lost enterprise-only",
            ),
            ...found.layout.pages,
            ...(found.pagesNotCompared ? ["the page file"] : []),
        ],
        // A cover color in the page file is from before Bloom kept it in appearance.json, and Bloom moves it.
        styles: found.styles.filter(
            (d) =>
                !/coverColor/i.test(d.selector) &&
                inNewForm(d.before) !== inNewForm(d.after),
        ),
        settings: found.settings.filter(isChoice),
        files: ["changed", "added", "removed"]
            .flatMap((list) => found.files[list])
            .filter((f) => kPersonsFiles.test(f)),
    };
    return Object.keys(real).filter((kind) => real[kind].length);
}

/** Whether Bloom can have given this book its folder name, because it is the title. */
function isNamedAfterTitle(book) {
    let title;
    try {
        title = JSON.parse(book.find("meta.json").readText()).title;
    } catch {
        return false;
    }
    // Bloom leaves out what a folder name can't hold, shortens it, and puts a number after a second one.
    const letters = (s) =>
        s
            .normalize("NFC")
            .replace(/[^\p{L}\p{M}\p{N}]/gu, "")
            .toLowerCase();
    const name = letters(book.name);
    const wanted = letters(title ?? "");
    return (
        name !== "" &&
        (wanted.startsWith(name) ||
            wanted.startsWith(name.replace(/\d+$/, "") || name))
    );
}

/**
 * What a person changed between two stored states of a collection: Map of a book's folder name, in the
 * later state unless it is gone from there, to plain words such as ["text"]. A file that stands beside
 * the books counts whenever it changed.
 * `changes` are the files that differ (from Snapshots.diff), and `isOfInterest` says of a folder or file
 * name whether to look at it, since reading a book takes time.
 */
export function whatPersonChanged(
    snapshots,
    fromTree,
    toTree,
    changes,
    isOfInterest = () => true,
) {
    const result = new Map();
    const names = new Set();
    for (const { path } of changes) {
        const name = unitOf(path);
        if (!isOfInterest(name)) continue;
        if (path.includes("/")) names.add(name);
        else result.set(name, ["a file beside the books"]);
    }
    if (!names.size) return result;
    const [before, after] = [fromTree, toTree].map((tree) =>
        storedSide(snapshots, tree, ""),
    );
    const { pairs, removed, added } = pairBooks(before, after);
    for (const book of removed)
        if (names.has(book.name)) result.set(book.name, ["the book is gone"]);
    for (const book of added)
        if (names.has(book.name)) result.set(book.name, ["a new book"]);
    const changedPairs = pairs.filter(
        ([b, a]) => names.has(b.name) || names.has(a.name),
    );
    prefetchForComparing(before, after, changedPairs);
    for (const [b, a] of changedPairs) {
        const real = whatIsReal(compareBooks(b, a));
        if (b.name !== a.name && !isNamedAfterTitle(a))
            real.push("the folder's name");
        if (real.length) result.set(a.name, real);
    }
    return result;
}
