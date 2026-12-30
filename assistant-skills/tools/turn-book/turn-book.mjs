#!/usr/bin/env node
// Makes a landscape copy of a portrait book, or the reverse, from start to finish. See README.md.
// It needs Node 20 or later and no installation.

import fs from "node:fs";
import path from "node:path";
import {
    finish,
    lock,
    PersonMustAct,
    refresh,
    select,
} from "../bloom/bloom.mjs";
import { bloomFolderName, copyBook } from "../copy-book/copy-book.mjs";
import {
    all,
    applyEdits,
    attr,
    attrEdit,
    bookFile,
    classes,
    closest,
    has,
    isMatterPage,
    kids,
    layoutAgainEdit,
    parseBook,
    readBook,
    readCollection,
    readJson,
    readText,
} from "../lib/books.mjs";
import { plural, runTool, ToolError } from "../lib/command.mjs";
import { beside, readAreas } from "../lib/panes.mjs";
import { runThroughBloom } from "../lib/sandbox.mjs";
import { done, inTurn, take } from "../snapshot/snapshot.mjs";
import { checkBook } from "../validate/lib/check-book.mjs";
import { PAGE_SIZES } from "../validate/lib/check-html.mjs";

const kUsage = `Makes a copy of a book beside it, turned from portrait to landscape or the reverse, and has Bloom finish it.

  node turn-book.mjs <book folder> [--to landscape|portrait] [--name "<new name>"]

It does the whole job: it locks the book and saves a copy of the collection, makes the new book, records it so that
Undo works, and runs the validator. The original does not change. When something fails, no part of the new book stays.

In landscape, a page with one picture and text gets the picture on the left and the text on the right, and in
portrait the picture above the text. Pages of other kinds keep their layout, and the tool names those that were
laid out for the old shape. It does not check whether the text fits.

  --to <orientation>   if you leave it out, the one that the book does not have
  --name <name>        what Bloom's Collection tab shows. Without it, "<old name> Landscape" or "... Portrait". The
                       title on the cover stays.
  --bloom <Bloom.exe>  the Bloom that finishes the copy, as for bloom.mjs
  --json               print the result as JSON, with the seconds that each part took

Exit code: 0 done, 1 refused or failed, 2 the person has to do something first (it says what).`;

const kOrientation = /(Portrait|Landscape)$/;

/** The size of a page, such as "A5Portrait", or undefined. */
const sizeOf = (page) => classes(page).find((c) => kOrientation.test(c));

/** The size with the other orientation, or an error that says why there is none. */
export function turnedSize(size, to) {
    const now = size.match(kOrientation)?.[1];
    if (!PAGE_SIZES.includes(size))
        throw new ToolError(
            `Nothing was made: the pages have no size that this tool knows ("${size}").`,
        );
    // The only square size has "Landscape" in its name.
    if (size !== "Cm13Landscape" && to && now.toLowerCase() === to)
        throw new ToolError(
            `Nothing was made: the book is in ${to} already (${size}).`,
        );
    const other = size.replace(
        kOrientation,
        now === "Portrait" ? "Landscape" : "Portrait",
    );
    if (!PAGE_SIZES.includes(other))
        throw new ToolError(
            `Nothing was made: Bloom has the size ${size} in one orientation only. Ask the person which other size they want: see skills/page-size/SKILL.md.`,
        );
    return other;
}

const kPictures = ["picture", "empty picture box"];
const kTexts = [
    "text",
    "hidden text",
    "empty text box",
    "switched-off text box",
];
const kWhole = 99.7; // percent

/**
 * How much of the page the picture gets, in percent: as much as before, but at least the half that Bloom gives it in
 * the page "Image on Left", and not so much that the lines of text become short.
 */
const pictureShare = (before) => Math.min(60, Math.max(50, before));

/**
 * What to do with the layout of a page: { layout } for `beside`, { why } when it was made for the old shape but
 * cannot be turned, { isAlready } when the picture is beside the text as it should be, or {} for any other page.
 */
function planPage(page, toLandscape) {
    if (isMatterPage(page))
        return has(page, "bloom-customLayout")
            ? { why: "somebody arranged it by hand for the old shape" }
            : {};
    const areas = readAreas(page).filter((a) => a.kind !== "nothing");
    if (areas.some((a) => a.kind === "a broken split"))
        return { why: "its layout is damaged" };
    if (areas.length < 2) return planUndivided(page);

    const pictures = areas.filter((a) => kPictures.includes(a.kind));
    const texts = areas.filter((a) => kTexts.includes(a.kind));
    const [across, along] = toLandscape
        ? ["width", "height"]
        : ["height", "width"];
    // Something that goes from one side of the page to the other has its neighbors in the old direction.
    const isOldWay = areas.some((a) => a[across] > kWhole);
    if (!isOldWay || texts.length === areas.length)
        return pictures.length && texts.length ? { isAlready: true } : {};
    if (pictures.length > 1) return { why: "it has several pictures" };
    if (pictures.length + texts.length < areas.length)
        return { why: "it has a video, an activity or a table" };
    const [picture] = pictures;
    if (picture[across] <= kWhole) return { isAlready: true };
    return {
        layout: {
            first: picture.path,
            others: texts.map((a) => ({
                path: a.path,
                size: a.width * a.height,
            })),
            share: pictureShare(picture[along]),
            isUpAndDown: !toLandscape,
        },
    };
}

function planUndivided(page) {
    const isOnPicture = (n) =>
        closest(
            n,
            (e) =>
                has(e, "bloom-canvas") ||
                has(e, "bloom-imageContainer") ||
                has(e, "bloom-imageDescription"),
        );
    const canvases = all(page, (n) => has(n, "bloom-canvas"));
    if (has(page, "bloom-interactive-page"))
        return canvases.length
            ? { why: "it is a game or a quiz, with things in fixed places" }
            : {};
    const hasTextOnPicture = canvases.some((c) =>
        kids(c).some(
            (n) =>
                has(n, "bloom-canvas-element") &&
                !has(n, "bloom-backgroundImage"),
        ),
    );
    if (hasTextOnPicture)
        return { why: "words or other things lie on its picture" };
    const hasPicture = all(
        page,
        (n) => has(n, "bloom-canvas") || has(n, "bloom-imageContainer"),
    ).length;
    const hasText = all(
        page,
        (n) => has(n, "bloom-translationGroup") && !isOnPicture(n),
    ).length;
    return hasPicture && hasText
        ? {
              why: "it has an older kind of layout, which Change Layout does not know",
          }
        : {};
}

/**
 * Turns the text of a book's page file: { html, from, to, turned, already, notTurned }. The last three are positions
 * of pages from 0, and `notTurned` has { index, why }.
 */
export function turnHtml(html, orientation) {
    const document = parseBook(html, true);
    const pages = all(document, (n) => has(n, "bloom-page"));
    const from = pages.map(sizeOf).find(Boolean) ?? "";
    const to = turnedSize(from, orientation);
    const result = { from, to, turned: [], already: [], notTurned: [] };
    const edits = [layoutAgainEdit(document)];
    pages.forEach((page, index) => {
        const kept = classes(page).filter((c) => c !== sizeOf(page));
        edits.push(attrEdit(page, "class", [...kept, to].join(" ")));
        const plan = planPage(page, to.endsWith("Landscape"));
        if (plan.layout) {
            edits.push(beside(page, plan.layout, html));
            result.turned.push(index);
        } else if (plan.why) result.notTurned.push({ index, why: plan.why });
        else if (plan.isAlready) result.already.push(index);
    });
    return { ...result, html: applyEdits(html, edits) };
}

/** A name for the copy that nothing in the collection has: "The Moon Landscape", or else "The Moon Landscape 2". */
export function freeName(oldName, orientation, taken) {
    const names = new Set(taken.map((n) => bloomFolderName(n).toLowerCase()));
    for (let n = 1; ; n++) {
        const end = ` ${orientation}${n > 1 ? ` ${n}` : ""}`;
        // Bloom allows 50 characters.
        const name = bloomFolderName(oldName.slice(0, 50 - end.length)) + end;
        if (!names.has(name.toLowerCase())) return name;
    }
}

const errorsOf = (folder) =>
    checkBook(folder).findings.filter((f) => f.severity === "error");
/** The errors of the copy that the original does not have. */
function newErrors(before, after) {
    const key = (f) => `${f.rule} ${f.page?.position ?? ""}`;
    const left = before.map(key);
    return after.filter((f) => {
        const at = left.indexOf(key(f));
        if (at >= 0) left.splice(at, 1);
        return at < 0;
    });
}

const kForScreens = ["edge-to-edge", "rounded-border-ebook"];
/** Facts about the finished copy that the person may want to do something about. */
function findNextSteps(original, copy, size) {
    const found = [];
    const pictureOnCover = (book) => {
        const cover = book.pages.find((p) => p.name === "front cover")?.node;
        if (!cover || has(cover, "bloom-customLayout")) return undefined;
        const picture = all(cover, (n) => has(n, "bloom-backgroundImage"))[0];
        const px = (name) =>
            Number(
                attr(picture, "style")?.match(
                    new RegExp(`(?:^|[;\\s])${name}:\\s*([\\d.]+)px`),
                )?.[1],
            );
        return picture && px("width") * px("height");
    };
    const [before, now] = [original, copy].map(pictureOnCover);
    if (now < before / 2)
        found.push(
            `The picture on the front cover is small: it has ${Math.round((100 * now) / before)}% of the area that it has in the old book.`,
        );
    const theme = copy.appearance?.cssThemeName;
    if (/^(Device|Ebook)/.test(size) && theme && !kForScreens.includes(theme))
        found.push(
            `The theme is "${theme}". The themes ${kForScreens.join(" and ")} are made for screens, and fill them.`,
        );
    if (!original.appearance)
        found.push(
            "The old book was made with a Bloom before 6.0. Bloom gave the new one a theme, so text and margins can differ.",
        );
    return found;
}

/** Deletes what there is of the copy. Bloom may have given its folder another name, but not another id. */
function removeCopy(collection, id) {
    for (const entry of fs.readdirSync(collection, { withFileTypes: true })) {
        const folder = path.join(collection, entry.name);
        if (
            entry.isDirectory() &&
            readJson(path.join(folder, "meta.json"))?.bookInstanceId === id
        )
            fs.rmSync(folder, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 200,
            });
    }
}

/** Does the whole job. `bloomDoes` is for the tests, which have no Bloom. */
export async function turnBook(
    given,
    { to, name, bloom } = {},
    bloomDoes = { lock, finish, refresh, select },
) {
    const seconds = {};
    const timed = async (part, work) => {
        const start = performance.now();
        const result = await work();
        seconds[part] = Number(((performance.now() - start) / 1000).toFixed(1));
        return result;
    };
    if (to && !/^(landscape|portrait)$/.test(to))
        throw new ToolError(`--to must be landscape or portrait, not "${to}".`);
    if (!fs.existsSync(given))
        throw new ToolError(
            `There is nothing at ${given}. Folder names can hold invisible characters, so take the name from a list of the collection's folder.`,
        );
    let book = path.resolve(
        fs.statSync(given).isDirectory() ? given : path.dirname(given),
    );
    const collection = path.dirname(book);
    const settings = readCollection(collection);
    if (!settings)
        throw new ToolError(
            `${book} is not a book in a collection. Name the folder of one book.`,
        );
    if (settings.isTeamCollection)
        throw new PersonMustAct(
            "Nothing was made, because this is a Team Collection. See the skill team-collections.",
        );
    // This refuses before anything is locked or saved.
    const newSize = turnHtml(readText(bookFile(book)), to).to;
    const orientation = newSize.match(kOrientation)[1];

    const [locked] = (await timed("lock", () => bloomDoes.lock([book]))).result;
    book = locked.newBookFolder ?? book;
    let isLocked = locked.isLocked;
    let notUnlocked;
    const unlock = async () => {
        if (!isLocked) return;
        isLocked = false;
        const { exitCode, lines } = await bloomDoes.refresh([book]);
        if (exitCode) notUnlocked = lines.join("\n");
    };
    let id;
    try {
        const what = `a copy of "${path.basename(book)}" in the other orientation`;
        // Another AI can be recording its own work in this collection.
        await timed("save a copy", () =>
            inTurn(collection, () => take(collection, `Before ${what}`)),
        );
        let turned;
        const made = await timed("make the book", () =>
            copyBook(
                book,
                name ??
                    freeName(
                        path.basename(book),
                        orientation,
                        fs.readdirSync(collection),
                    ),
                {
                    write: true,
                    // Not the text from before the lock, which saves what the person typed.
                    edit: (html) =>
                        (turned = turnHtml(html, orientation.toLowerCase()))
                            .html,
                },
            ),
        );
        id = made.id;
        const original = readBook({ folder: book });
        const before = errorsOf(book);
        await unlock();

        const { result } = await timed("Bloom finishes it", () =>
            bloomDoes.finish([made.to], { bloom, json: true }),
        );
        if (result.personMustDo.length)
            throw new PersonMustAct(result.personMustDo.join("\n"));
        const [finished] = result.books;
        if (!finished.ok)
            throw new ToolError(`Bloom could not finish it. ${finished.error}`);
        const folder = finished.newBookFolder ?? made.to;
        const size = all(parseBook(readText(bookFile(folder))), (n) =>
            has(n, "bloom-page"),
        )
            .map(sizeOf)
            .find(Boolean);
        if (size !== turned.to)
            throw new ToolError(
                `Bloom does not make this kind of book in ${turned.to}, and put it back to ${size}.`,
            );
        const errors = await timed("validate", () =>
            newErrors(before, errorsOf(folder)),
        );
        await timed("record", () =>
            inTurn(collection, () =>
                done(collection, `Made ${what}`, {
                    only: [path.basename(folder)],
                }),
            ),
        );
        // The book is good even when Bloom cannot show it.
        const isSelected = await timed("select", () =>
            bloomDoes.select([folder]).then(
                ({ result }) => result.isSelected,
                () => false,
            ),
        );
        const nameOf = (index) => original.pages[index].name;
        return {
            name: path.basename(folder),
            folder,
            from: turned.from,
            to: turned.to,
            turned: turned.turned.map(nameOf),
            already: turned.already.map(nameOf),
            notTurned: turned.notTurned.map(({ index, why }) => ({
                page: nameOf(index),
                why,
            })),
            newErrors: errors.map(({ rule, message, page }) => ({
                rule,
                message,
                page: page?.number || page?.position,
            })),
            toMention: findNextSteps(original, readBook({ folder }), turned.to),
            isSelected,
            seconds,
            notUnlocked,
        };
    } catch (error) {
        if (id) {
            try {
                removeCopy(collection, id);
            } catch (problem) {
                error.message += `\nThe new book could not be deleted again (${problem.message}). Tell the person, or delete it later.`;
            }
            if (error instanceof ToolError || error instanceof PersonMustAct)
                error.message = `Nothing was made. ${error.message}`;
        }
        throw error;
    } finally {
        await unlock();
    }
}

/** One line for each reason, with its pages. */
const notTurnedLines = (notTurned) =>
    [...new Set(notTurned.map((p) => p.why))].map((why) => {
        const pages = notTurned.filter((p) => p.why === why);
        return `   ${pages.map((p) => p.page).join(", ")}: ${why}`;
    });

async function main([given, ...others], options) {
    if (others.length)
        throw new ToolError(
            `Name one book folder, and put quotation marks around it.\n\n${kUsage}`,
        );
    const code = await runThroughBloom(import.meta.url);
    if (code !== undefined) return code;
    let made;
    try {
        made = await turnBook(given, options);
    } catch (error) {
        if (!(error instanceof PersonMustAct)) throw error;
        console.error(error.message);
        return 2;
    }
    if (options.json) {
        console.log(JSON.stringify(made, null, 1));
        return 0;
    }
    const isLandscape = made.to.endsWith("Landscape");
    const lines = [
        `Made "${made.name}" (${made.to}, from ${made.from}), and Bloom has finished it.`,
        `   ${made.folder}`,
        made.isSelected && "It is selected in Bloom now.",
        `Turned: ${plural(made.turned.length, "page")}, with the picture ${isLandscape ? "on the left and the text on the right" : "above the text"}.`,
        made.already.length &&
            `They had the right layout already: ${made.already.join(", ")}`,
        made.notTurned.length &&
            "Not turned, so the person should look at them:",
        ...notTurnedLines(made.notTurned),
        `New errors: ${made.newErrors.length || "none"}`,
        ...made.newErrors.map(
            (e) => `   ${e.rule}, page ${e.page ?? "none"}: ${e.message}`,
        ),
        made.notUnlocked &&
            `The book that it was made from: ${made.notUnlocked}`,
        `NOT CHECKED: how the pages look, and whether the text fits (tools/pictures/check-fit.mjs).`,
        made.toMention.length && "Facts for what could be done next:",
        ...made.toMention.map((fact) => `   ${fact}`),
    ];
    console.log(lines.filter(Boolean).join("\n"));
    return 0;
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    { to: text, name: text, bloom: text },
    main,
);
