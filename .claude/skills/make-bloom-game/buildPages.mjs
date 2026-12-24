// Make the pages of a game from a list, in a running Bloom. About 10 seconds a page.
//
//   node buildPages.mjs <httpPort> <list> [<page name> ...]
//
// The first run adds each page after the one before it, and fills it. Every later run fills the same
// pages again from the list, so to change a page, change the list and run this again, with the page's
// name to do only that one. The ids of the pages are kept beside the list, in <list>.ids.json.
// `example-pages.mjs` is a list that uses every kind of item. Read it before you write yours.
//
// A list is a .json file, or an .mjs file whose default export is this object:
//
//   collectionFile, bookId    the collection, and the book's bookInstanceId (meta.json)
//   insertAfterPageId         the page that the first new page goes after
//   media                     a folder of pictures, with audio/ and video/ in it. All are copied to the book
//   language                  the book's language: that of a text that is given as a plain string
//   defaults                  what every page has unless it says otherwise: any of the page's keys below
//   pages                     the pages, in order
//
// A page:
//   name                      any name, once in the list
//   template                  a key of templateIds in bloomGame.mjs
//   title                     the words of the title bar. A template with none gets a text box for it
//   titleRecording            speaks the title: a `recording`, as below
//   theme                     such as "game-theme-blue-on-white"
//   settings                  the object for data-game-settings
//   sounds                    [right, wrong]: files of the audio folder, or "none"
//   attributes                any others for the page div, such as { "data-game-script": "sum.js" }
//   rectangles, pictures, videos, labels    things that do not move, back to front. A rectangle with
//                             `inFront: true` is over the rest, as a place to type in must be
//   pieces                    things that the player drags, each with a picture, a video or words, and an `id`
//   targets                   { box, id, holds, count, accepts }: `id` is the id of the pieces that belong there
//   choices                   the answers of a Multiple Choice page, each a picture, a video or words, `right` or not
//   sentence                  the sentence of an Order Words page
//   puzzlePieces              "wood" or "theme": every piece that has a picture with its `knob` is a puzzle piece
//                             (page-html.md, "Puzzle pieces"). `knob`, on an item of `pictures`, is the id of
//                             the piece that fits under it. Leave out the target: it goes under the knob
//   correct, wrong            what each result shows: { picture: {...}, words: {...} }
//
// An item is { box: [left, top, width, height] } in the page's own pixels, with one of:
//   text     words; "\n" starts a paragraph; <strong>, <em> and <u> mark words in it. A plain string, or one for each language: { es: "...", en: "..." }
//   image    a file name, with `crop` to show part of it ({ x, y, w, h } as fractions)
//   video    a file name of the video folder
// A text of one paragraph, with none of these marks, can have `recording`: { file, seconds }, a file of the audio folder, or one for each
// language: { es: { file, seconds }, en: ... }. No two texts or languages can share a file, because Bloom uses
// its name as the id of the box.
// and, if wanted, `style` (such as "GameTextSmallStart-style"), `boldFirst` for the first paragraph, and
// `attributes` (such as { "data-game-role": "table" }).
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as g from "./bloomGame.mjs";

/** How far the card of a puzzle piece sticks out around its picture: @piece-frame in gamePieces.less. */
const kPieceFrame = 10;
/** The width of a target's border, inside which a piece lands: @target-border-width in gamePieces.less. */
const kTargetBorder = 2;

/**
 * Gives the pictures, pieces and targets of a page with `puzzlePieces` their classes, and makes the target of
 * each piece under the knob of its picture. Returns any other page as it is.
 */
export function layPuzzlePieces(page) {
    if (!page.puzzlePieces) {
        if (page.pictures?.some((picture) => picture.knob))
            throw new Error(`${page.name}: \`knob\` needs \`puzzlePieces\``);
        return page;
    }
    if (!["wood", "theme"].includes(page.puzzlePieces))
        throw new Error(`${page.name}: puzzlePieces is "wood" or "theme"`);
    const surface = page.puzzlePieces === "wood" ? ["game-piece-wood"] : [];
    const fitted = new Set();
    const targets = [...(page.targets ?? [])];
    const pictures = (page.pictures ?? []).map((picture) => {
        if (!picture.knob) return picture;
        const piece = page.pieces?.find((p) => p.id === picture.knob);
        if (!piece?.text)
            throw new Error(
                `${page.name}: no piece with words has the id "${picture.knob}"`,
            );
        if (targets.some((t) => t.id === picture.knob))
            throw new Error(
                `${page.name}: leave out the target of "${picture.knob}", or use its knob once`,
            );
        fitted.add(picture.knob);
        const [left, top, width, height] = picture.box;
        const [, , pieceWidth, pieceHeight] = piece.box;
        targets.push({
            id: picture.knob,
            classes: ["game-piece-notch"],
            box: [
                left + (width - pieceWidth) / 2 - kTargetBorder,
                top + height + kPieceFrame - kTargetBorder,
                pieceWidth,
                pieceHeight,
            ],
        });
        return { ...picture, classes: ["game-piece-knob", ...surface] };
    });
    if (!fitted.size)
        throw new Error(
            `${page.name}: puzzlePieces needs a picture with a \`knob\``,
        );
    const pieces = page.pieces.map((piece) =>
        fitted.has(piece.id)
            ? { ...piece, classes: ["game-piece-notch", ...surface] }
            : piece,
    );
    return { ...page, pictures, pieces, targets };
}

/** The items of a page that come from the palette, by the names that arrangePage finds them by. */
export function listItems(page, dragsPictures, hasTitleBar) {
    const kindOf = (item) =>
        item.image
            ? "palette-image"
            : item.video
              ? "palette-video"
              : "palette-none";
    // On the Start tab of a drag page each of these is in the palette twice: first the one to drag, then
    // the one that does not move. On other pages and tabs it is there once.
    const fixed = dragsPictures ? 1 : 0;
    const items = [];
    const add = (tab, name, list, nth, testId) =>
        (list ?? []).forEach((item, i) =>
            items.push({
                tab,
                name: `${name}${i}`,
                testId: testId ?? kindOf(item),
                nth,
            }),
        );
    if (page.title && !hasTitleBar)
        items.push({
            tab: "Start",
            name: "title0",
            testId: "palette-none",
            nth: fixed,
        });
    add("Start", "rectangle", page.rectangles, 0, "palette-rectangle");
    add("Start", "picture", page.pictures, fixed);
    add("Start", "video", page.videos, fixed);
    add("Start", "label", page.labels, fixed);
    // Before the choices, so that a piece that moves freely on a Multiple Choice page lies behind them.
    add("Start", "piece", page.pieces, 0);
    add("Start", "choice", page.choices, 0);
    for (const [tab, result] of [
        ["Correct", page.correct],
        ["Wrong", page.wrong],
    ]) {
        const kind = tab.toLowerCase();
        add(tab, `${kind}Picture`, result?.picture && [result.picture], 0);
        add(tab, `${kind}Words`, result?.words && [result.words], 0);
    }
    return items;
}

/**
 * Runs in the page's frame: takes away what the template or an earlier run put on the page, except the
 * title bar, the background, the sentence, and result items that the list does not replace.
 */
export function clearPage(page) {
    const root = document.querySelector(".bloom-page");
    root.classList.remove("draggables-need-shuffling");
    const keep = [
        ".bloom-backgroundImage",
        ".bloom-passive-element",
        ".drag-item-order-sentence",
        page.correct ? "" : ".drag-item-correct",
        page.wrong ? "" : ".drag-item-wrong",
    ].filter((s) => s);
    for (const e of root.querySelectorAll(".bloom-canvas-element"))
        if (!e.matches(keep.join())) e.remove();
    root.querySelectorAll("[data-target-of]").forEach((e) => e.remove());
}

/**
 * Runs in the page's frame, when each item is there and marked data-build="<name>": gives every item
 * its words, picture, place and marks. Returns what was wrong.
 */
export function arrangePage({ page, language }) {
    const problems = [];
    const root = document.querySelector(".bloom-page");
    const canvas = root.querySelector(".bloom-canvas");
    // The three marks that a text may have, and nothing else of HTML.
    const toHtml = (text) =>
        text
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replace(/&lt;(\/?(?:strong|em|u))&gt;/g, "<$1>");
    const setAll = (e, attributes) => {
        for (const [name, value] of Object.entries(attributes ?? {}))
            e.setAttribute(name, value);
    };
    const place = (e, [left, top, width, height]) =>
        Object.assign(e.style, {
            left: `${left}px`,
            top: `${top}px`,
            width: `${width}px`,
            height: `${height}px`,
        });
    // Give a canvas element its words in every language of `text`, each at the element's own place.
    const say = (e, { text, style, boldFirst, recording }) => {
        const words = typeof text === "string" ? { [language]: text } : text;
        const group = e.querySelector(".bloom-translationGroup");
        const boxes = () => [
            ...group.querySelectorAll(":scope > .bloom-editable"),
        ];
        if (style)
            for (const box of boxes()) {
                for (const c of [...box.classList])
                    if (c.endsWith("-style")) box.classList.remove(c);
                box.classList.add(style);
            }
        for (const [lang, value] of Object.entries(words)) {
            let box = boxes().find((b) => b.lang === lang);
            if (!box) {
                box = document.createElement("div");
                box.className = "bloom-editable";
                box.classList.add(
                    ...[...boxes()[0].classList].filter((c) =>
                        c.endsWith("-style"),
                    ),
                );
                box.lang = lang;
                box.setAttribute("contenteditable", "true");
                group.append(box);
            }
            box.replaceChildren(
                ...value.split("\n").map((line, i) => {
                    const p = document.createElement("p");
                    const holder =
                        boldFirst && i === 0
                            ? p.appendChild(document.createElement("strong"))
                            : p;
                    holder.innerHTML = toHtml(line);
                    return p;
                }),
            );
            const sound = recording?.file
                ? lang === language && recording
                : recording?.[lang];
            // markRecordings marks it, when all the words are there.
            if (sound)
                box.setAttribute("data-build-sound", JSON.stringify(sound));
            // Bloom draws the text at the place that is kept for the language that shows.
            const kept = {
                lang,
                style: e.getAttribute("style") ?? "",
                tails: [],
            };
            box.setAttribute(
                "data-bubble-alternate",
                JSON.stringify(kept).replaceAll('"', "`"),
            );
        }
        if (
            !boxes().some(
                (b) =>
                    b.lang === language &&
                    b.classList.contains("bloom-visibility-code-on"),
            )
        )
            problems.push(
                `"${Object.values(words)[0]}": the page shows no box of language ${language}. Is it Language 1 of the collection?`,
            );
    };
    const fill = (e, item) => {
        if (item.box) place(e, item.box);
        e.classList.add(...(item.classes ?? []));
        setAll(e, item.attributes);
        if (item.image) {
            const img = e.querySelector(".bloom-imageContainer img");
            img.setAttribute("src", encodeURIComponent(item.image));
            img.removeAttribute("style");
            if (item.crop) {
                const width = item.box[2] / item.crop.w;
                img.style.width = `${width}px`;
                img.style.left = `${-item.crop.x * width}px`;
                img.style.top = `${(-item.crop.y * item.box[3]) / item.crop.h}px`;
            }
        } else if (item.video) {
            const container = e.querySelector(".bloom-videoContainer");
            container.classList.remove("bloom-noVideoSelected");
            const video = document.createElement("video");
            const source = document.createElement("source");
            source.setAttribute(
                "src",
                `video/${encodeURIComponent(item.video)}`,
            );
            video.append(source);
            container.replaceChildren(video);
        } else if (item.text) say(e, item);
    };
    const each = (name, list, action) =>
        (list ?? []).forEach((item, i) => {
            const e = canvas.querySelector(`[data-build="${name}${i}"]`);
            if (!e) return problems.push(`${name}${i} is not on the page`);
            fill(e, item);
            action?.(e, item);
        });

    for (const c of [...root.classList])
        if (page.theme && c.startsWith("game-theme-")) root.classList.remove(c);
    if (page.theme) root.classList.add(page.theme);
    if (page.settings)
        root.setAttribute("data-game-settings", JSON.stringify(page.settings));
    if (page.sounds) {
        root.setAttribute("data-correct-sound", page.sounds[0]);
        root.setAttribute("data-wrong-sound", page.sounds[1]);
    }
    setAll(root, page.attributes);

    if (page.title) {
        const bar = canvas.querySelector(".bloom-passive-element");
        const title = { text: page.title, recording: page.titleRecording };
        if (bar) say(bar, title);
        else
            each("title", [
                {
                    ...title,
                    style: "GameHeader-style",
                    box: [0, 0, canvas.offsetWidth, 33],
                },
            ]);
    }
    const isNoAnswer = (e) =>
        e.classList.remove("game-choice", "game-choice-correct");
    // Bloom puts a rectangle behind the pictures, which would then take the clicks meant for it.
    const inFront = [];
    each("rectangle", page.rectangles, (e, item) => {
        isNoAnswer(e);
        if (item.inFront) inFront.push(e);
    });
    each("picture", page.pictures, isNoAnswer);
    each("video", page.videos, isNoAnswer);
    each("label", page.labels, isNoAnswer);
    each("choice", page.choices, (e, item) => {
        e.classList.add("game-choice");
        e.classList.toggle("game-choice-correct", !!item.right);
    });
    canvas.append(...inFront);
    each("piece", page.pieces, (e, item) => {
        isNoAnswer(e);
        e.setAttribute("data-draggable-id", item.id);
    });
    // Each piece came with a target of its own. Use as many as the list has, and take the rest away.
    const targets = [...canvas.querySelectorAll("[data-target-of]")];
    const wanted = page.targets ?? [];
    if (targets.length < wanted.length)
        problems.push(`${wanted.length} targets need at least as many pieces`);
    targets.slice(wanted.length).forEach((t) => t.remove());
    wanted.slice(0, targets.length).forEach((item, i) => {
        const target = targets[i];
        target.replaceChildren();
        place(target, item.box);
        target.setAttribute("data-target-of", item.id);
        target.classList.add(...(item.classes ?? []));
        for (const mark of ["holds", "count", "accepts"])
            if (item[mark] === undefined)
                target.removeAttribute(`data-target-${mark}`);
            else target.setAttribute(`data-target-${mark}`, String(item[mark]));
        setAll(target, item.attributes);
        const sameId = (page.pieces ?? []).filter(
            (p) => p.id === item.id,
        ).length;
        const places = wanted.filter((t) => t.id === item.id).length;
        if (sameId < Math.max(places, item.count ?? 1))
            problems.push(`too few pieces with the id ${item.id}`);
    });
    if (page.sentence) {
        const sentence = canvas.querySelector(".drag-item-order-sentence");
        if (sentence) fill(sentence, page.sentence);
        else problems.push("the template has no sentence");
    }
    for (const kind of ["correct", "wrong"]) {
        const isResult = (e) => {
            isNoAnswer(e);
            if (!e.classList.contains(`drag-item-${kind}`))
                problems.push(`an item of the ${kind} tab shows on every tab`);
        };
        const result = page[kind];
        each(`${kind}Picture`, result?.picture && [result.picture], isResult);
        each(`${kind}Words`, result?.words && [result.words], isResult);
    }
    canvas
        .querySelectorAll("[data-build]")
        .forEach((e) => e.removeAttribute("data-build"));
    return problems;
}

/** The words, pictures, sounds and settings of a page of the list that the book's file does not have. */
export function findMissing(html, id, page) {
    const start = html.indexOf(`id="${id}"`);
    if (start < 0) return ["the whole page"];
    const end = html.indexOf('<div class="bloom-page', start);
    const saved = html
        .slice(html.lastIndexOf("<div", start), end < 0 ? undefined : end)
        .replaceAll("&nbsp;", "\u00a0");
    // The three marks that a text may have, and nothing else of HTML.
    const toHtml = (text) =>
        text
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replace(/&lt;(\/?(?:strong|em|u))&gt;/g, "<$1>");
    const items = [
        { text: page.title ?? "" },
        page.sentence,
        page.correct?.picture,
        page.correct?.words,
        page.wrong?.picture,
        page.wrong?.words,
        ...[
            "rectangles",
            "pictures",
            "videos",
            "labels",
            "pieces",
            "choices",
        ].flatMap((kind) => page[kind] ?? []),
    ].filter((item) => item);
    const words = items
        .flatMap((item) =>
            typeof item.text === "string"
                ? [item.text]
                : Object.values(item.text ?? {}),
        )
        .flatMap((text) => text.split("\n"));
    const files = items
        .flatMap((item) => [item.image, item.video])
        .concat(page.sounds)
        .filter((name) => name)
        .map((name) => (saved.includes(name) ? "" : encodeURIComponent(name)));
    const settings = Object.keys(page.settings ?? {}).map(
        (name) => `&quot;${name}&quot;`,
    );
    const ids = (page.targets ?? []).map((t) => `data-target-of="${t.id}"`);
    return [...words.map(toHtml), ...files, ...settings, ...ids].filter(
        (part) => !saved.includes(part),
    );
}

/** Reads a list, and gives each page what it does not say from `defaults`. */
export async function readList(file) {
    const full = path.resolve(file);
    const list = full.endsWith(".json")
        ? JSON.parse(readFileSync(full, "utf8"))
        : (await import(pathToFileURL(full).href)).default;
    const pages = list.pages.map((page) =>
        layPuzzlePieces({ ...list.defaults, ...page }),
    );
    const names = pages.map((page) => page.name);
    const twice = names.find((name, i) => !name || names.indexOf(name) !== i);
    if (twice !== undefined)
        throw new Error(`the page name "${twice}" is used twice`);
    for (const page of pages)
        if (!g.templateIds[page.template])
            throw new Error(
                `${page.name}: templateIds has no "${page.template}"`,
            );
    return { ...list, pages };
}

async function main([port, file, ...only]) {
    if (!Number(port))
        throw new Error(
            `"${port}" is no port. Is your Bloom running? See launcherControl.mjs --status --json`,
        );
    const list = await readList(file);
    const unknown = only.find(
        (name) => !list.pages.some((p) => p.name === name),
    );
    if (unknown) throw new Error(`the list has no page "${unknown}"`);
    const idsFile = `${path.resolve(file)}.ids.json`;
    const ids = existsSync(idsFile)
        ? JSON.parse(readFileSync(idsFile, "utf8"))
        : {};

    const b = await g.openBook(Number(port), list.collectionFile, list.bookId);
    // Bloom deletes files that no page uses when it opens a book, so they go in now.
    const bookFolder = await g.findBookFolder(b.page, list.bookId);
    for (const folder of list.media ? ["", "audio", "video"] : []) {
        const from = path.join(list.media, folder);
        if (!existsSync(from)) continue;
        mkdirSync(path.join(bookFolder, folder), { recursive: true });
        for (const name of readdirSync(from))
            if (statSync(path.join(from, name)).isFile())
                copyFileSync(
                    path.join(from, name),
                    path.join(bookFolder, folder, name),
                );
    }

    const frame = () => g.pageFrame(b.page);
    const built = [];
    let previous = list.insertAfterPageId;
    for (const page of list.pages) {
        const isWanted = !only.length || only.includes(page.name);
        if (isWanted) {
            const start = Date.now();
            built.push(page);
            if (!ids[page.name]) {
                await g.goToPage(b.page, previous);
                ids[page.name] = await g.addGamePage(
                    b.page,
                    g.templateIds[page.template],
                );
                writeFileSync(idsFile, JSON.stringify(ids, null, 2));
            }
            await g.goToPage(b.page, ids[page.name]);
            await g.showGameTool(b.page);
            await g.gameTab(b.page, "Start");
            await frame().evaluate(clearPage, page);
            const [dragsPictures, hasTitleBar] = await frame().evaluate(() => [
                document.querySelector(".bloom-page").dataset.activity ===
                    "drag-image-to-target",
                !!document.querySelector(".bloom-passive-element"),
            ]);
            let tab = "Start";
            for (const item of listItems(page, dragsPictures, hasTitleBar)) {
                if (item.tab !== tab) await g.gameTab(b.page, (tab = item.tab));
                await g.addItem(
                    b.page,
                    item.testId,
                    item.nth,
                    { x: 0.4, y: 0.6 },
                    {
                        "data-build": item.name,
                    },
                );
            }
            await g.gameTab(b.page, "Start");
            const problems = await frame().evaluate(arrangePage, {
                page,
                language: list.language,
            });
            await g.markRecordings(frame());
            // Bloom drops an edit made less than about two seconds before the page is left.
            await new Promise((r) => setTimeout(r, 2500));
            await g.goToPage(b.page, list.insertAfterPageId);
            console.log(
                page.name,
                ids[page.name],
                `${Math.round((Date.now() - start) / 1000)}s`,
                problems.join("; ") || "ok",
            );
        }
        previous = ids[page.name] ?? previous;
    }
    // Bloom saved each page as it was left. Look in the file.
    const htm = path.join(
        bookFolder,
        readdirSync(bookFolder).find((name) => name.endsWith(".htm")),
    );
    const html = readFileSync(htm, "utf8");
    for (const page of built) {
        const missing = findMissing(html, ids[page.name], page);
        if (missing.length)
            console.log(`${page.name}: NOT in ${htm}:`, missing.join(" | "));
    }
    await b.close();
    process.exit(0);
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
    await main(process.argv.slice(2));
