// Checks one book on disk: its HTML (check-html.mjs) and the files around it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readCollection } from "../../lib/books.mjs";
import { isPlaceholder } from "../../lib/pictures.mjs";
import { checkGameTheme } from "./advanced-games.mjs";
import { Findings, checkHtml } from "./check-html.mjs";
import { parseStyle } from "./parse-html.mjs";

// HTML files that Bloom does not take for the book (BookStorage.FindBookHtmlInFolder), and the
// "read me" that a template may have.
const DECOY =
    /^\.|configuration|_broken_|_conflict|\[conflict\]|conflicted copy|^readme/i;

const isHtml = (name) => /\.html?$/i.test(name);

/**
 * Choose a book's HTML file among the names of the files in its folder, by Bloom's rules.
 * @returns {{file?: string, candidates: string[]}} `file` is undefined when Bloom would find none.
 */
export const chooseBookHtml = (folderName, fileNames) => {
    const names = fileNames.filter(isHtml);
    const candidates = names.filter((name) => !DECOY.test(name));
    const file =
        [".htm", ".html"]
            .map((ext) =>
                names.find(
                    (n) => n.toLowerCase() === folderName.toLowerCase() + ext,
                ),
            )
            .find(Boolean) ??
        (candidates.length === 1 ? candidates[0] : undefined) ??
        candidates.find((n) => /^templatePages\.html?$/i.test(n));
    return { file, candidates };
};

/** The same for a folder on disk. `file` is a path. */
export const findBookHtml = (folder) => {
    const { file, candidates } = chooseBookHtml(
        path.basename(path.resolve(folder)),
        fs.readdirSync(folder),
    );
    return { file: file && path.join(folder, file), candidates };
};

/** Lists file names in lower case, because Windows does not tell them apart by case. */
const listing = (folder) => {
    try {
        return new Set(
            fs
                .readdirSync(folder)
                .map((name) => name.normalize("NFC").toLowerCase()),
        );
    } catch {
        return undefined; // no such folder
    }
};

const readIfThere = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;

/** The start of an element's text, to recognize it by. */
const snippet = (el) => el.text().replace(/\s+/g, " ").trim().slice(0, 25);

/** The file that a src attribute names, or undefined when it is not a file of the book. */
export const fileOfSrc = (src) => {
    const url = src.split(/[?#]/)[0].trim();
    if (!url || /^([a-z][a-z0-9+.-]*:|\/)/i.test(url)) return undefined;
    try {
        return decodeURIComponent(url);
    } catch {
        return url; // a name with a % that is not an encoding
    }
};

/**
 * Validate a book.
 * @param {string} input the book's folder or its HTML file
 * @param {{htmlOnly?: boolean}} options `htmlOnly` checks the HTML file and no file around it.
 * @returns {{name: string, folder: string, htmlPath?: string, instanceId?: string, findings: object[]}}
 */
export const checkBook = (input, { htmlOnly = false } = {}) => {
    const isFolder = fs.statSync(input).isDirectory();
    const folder = path.resolve(isFolder ? input : path.dirname(input));
    const findings = new Findings();
    let htmlPath = isFolder ? undefined : path.resolve(input);
    if (isFolder) {
        const { file, candidates } = findBookHtml(folder);
        if (!file) {
            findings.add(
                "structure/html-file",
                candidates.length === 0
                    ? "This folder has no book HTML file."
                    : `This folder has ${candidates.length} HTML files (${candidates.join(", ")}), and none has the folder's name, so Bloom finds no book in it.`,
            );
            return {
                name: path.basename(folder),
                folder,
                findings: findings.list,
            };
        }
        htmlPath = file;
    }
    const name = isFolder
        ? path.basename(folder)
        : path.basename(htmlPath).replace(/\.html?$/i, "");
    const html = fs.readFileSync(htmlPath, "utf8");

    const customCss = htmlOnly
        ? []
        : fs
              .readdirSync(folder)
              // Bloom's own sheets define only its own styles; the rest are the book's or its
              // template's.
              .filter(
                  (n) =>
                      /\.css$/i.test(n) &&
                      !/^(basePage|appearance|origami|editMode)/i.test(n),
              )
              .map((n) => fs.readFileSync(path.join(folder, n), "utf8"));

    const book = checkHtml(html, {
        customCss,
        collectionLanguages: htmlOnly
            ? undefined
            : languagesOfCollection(path.dirname(folder)),
        findings,
    });
    if (htmlOnly) return { name, folder, htmlPath, findings: findings.list };

    checkGameThemes(folder, book, findings);
    checkMedia(folder, book, findings);
    const instanceId = checkMetadata(folder, book, findings);
    return { name, folder, htmlPath, instanceId, findings: findings.list };
};

/** Check that a stylesheet that Bloom uses for the book has a rule for the theme of each page. */
const checkGameThemes = (
    folder,
    { everything, inDataDiv, pageOf },
    findings,
) => {
    const isLegacy = /"cssThemeName"\s*:\s*"legacy-5-6"/.test(
        readIfThere(path.join(folder, "appearance.json")) ?? "",
    );
    // In a collection, Bloom uses the collection's own file instead of the copy in the book's folder.
    const isInCollection = !!languagesOfCollection(path.dirname(folder));
    const stylesheets = fs
        .readdirSync(folder)
        .filter(
            (name) =>
                /\.css$/i.test(name) &&
                !(
                    isInCollection &&
                    /^customCollectionStyles\.css$/i.test(name)
                ) &&
                !(isLegacy && /^customBookStyles2\.css$/i.test(name)),
        )
        .map((name) => path.join(folder, name))
        .concat(path.join(folder, "..", "customCollectionStyles.css"))
        .map((file) => readIfThere(file) ?? "");
    for (const el of everything)
        if (el.has("bloom-page") && !inDataDiv.has(el))
            checkGameTheme(el, stylesheets, (rule, message) =>
                findings.add(rule, message, { el, page: pageOf(el) }),
            );
};

/** The tags of the languages of the collection in a folder, or undefined when there is none. */
const languagesOfCollection = (folder) => {
    try {
        return readCollection(folder)?.languages.map((l) => l.tag);
    } catch {
        return undefined; // The folder above cannot be read.
    }
};

const checkMedia = (folder, book, findings) => {
    const { everything, inDataDiv, pageOf } = book;
    const listings = new Map();
    const moduleProblems = new Map();
    /** Whether the book has this file; `relative` may name a subfolder. */
    const has = (relative) => {
        const dir = path.dirname(relative);
        if (!listings.has(dir))
            listings.set(dir, listing(path.join(folder, dir)));
        return !!listings
            .get(dir)
            ?.has(path.basename(relative).normalize("NFC").toLowerCase());
    };

    for (const el of everything) {
        if (inDataDiv.has(el)) continue;
        const page = pageOf(el);
        if (!page) continue;
        if (el === page.el && "data-game-script" in el.attrs) {
            const file = el.attrs["data-game-script"];
            if (
                !file ||
                /[\\/:]/.test(file) ||
                file === "." ||
                file === ".." ||
                !has(file) ||
                !fs
                    .statSync(path.join(folder, file), {
                        throwIfNoEntry: false,
                    })
                    ?.isFile()
            )
                findings.add(
                    "game/script-file",
                    `The script of this page must be a file beside the book HTML. Found "${file}".`,
                    { el, page },
                );
            else {
                if (!moduleProblems.has(file)) {
                    const inspector = fileURLToPath(
                        new URL("./inspect-game-module.mjs", import.meta.url),
                    );
                    moduleProblems.set(
                        file,
                        execFileSync(
                            process.execPath,
                            [
                                "--no-warnings",
                                "--experimental-vm-modules",
                                inspector,
                                path.join(folder, file),
                            ],
                            { encoding: "utf8", windowsHide: true },
                        ).trim(),
                    );
                }
                const problem = moduleProblems.get(file);
                if (problem)
                    findings.add("game/script-file", `${file}: ${problem}`, {
                        el,
                        page,
                    });
            }
        }
        const background = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))/.exec(
            parseStyle(el.attrs.style)["background-image"] ?? "",
        );
        const src =
            el.tag === "img"
                ? el.attrs.src
                : (background?.[1] ?? background?.[2] ?? background?.[3]);
        // Bloom rebuilds the front and back matter and supplies its pictures. The cover picture
        // is the book's own.
        const isBooksOwn =
            !page.isMatter || el.attrs["data-book"] === "coverImage";
        if (src && isBooksOwn && !isPlaceholder(src)) {
            const file = fileOfSrc(src);
            if (file && !has(file))
                findings.add(
                    "image/file-missing",
                    `The picture "${file}" is not in the book folder.`,
                    { el, page },
                );
        }
        if (el.tag === "source" || el.tag === "video") {
            const file = el.attrs.src && fileOfSrc(el.attrs.src);
            if (file && !has(file))
                findings.add(
                    "video/file-missing",
                    `The video "${file}" is not in the book folder.`,
                    { el, page },
                );
        }
        for (const name of [
            "data-correct-sound",
            "data-wrong-sound",
            "data-sound",
        ]) {
            const sound = el.attrs[name];
            if (sound && sound !== "none" && !has(`audio/${sound}`))
                findings.add(
                    "game/sound-missing",
                    `${name} is "${sound}", which is not in the book's audio folder.`,
                    { el, page },
                );
        }
        const widget =
            el.tag === "iframe" && el.attrs.src && fileOfSrc(el.attrs.src);
        if (widget && !has(widget))
            findings.add(
                "game/widget",
                `"${widget}" is not in the book folder.`,
                { el, page },
            );
        const music = el.has("bloom-page") && el.attrs["data-backgroundaudio"];
        if (music && !has(`audio/${fileOfSrc(music) ?? music}`))
            findings.add(
                "audio/music-missing",
                `The music "${music}" is not in the book's audio folder.`,
                { el, page },
            );
    }

    // Bloom marks up sentences as soon as the Talking Book tool is opened, so a book with no
    // recordings at all is an ordinary one.
    const sentences = everything.filter(
        (el) =>
            el.has("audio-sentence") &&
            el.attrs.id &&
            !inDataDiv.has(el) &&
            pageOf(el),
    );
    const isRecorded = (el) =>
        [".mp3", ".wav"].some((ext) => has(`audio/${el.attrs.id}${ext}`));
    const missing = sentences.filter((el) => !isRecorded(el));
    if (missing.length === sentences.length) return;
    const byPage = new Map();
    for (const el of missing)
        byPage.set(pageOf(el), [...(byPage.get(pageOf(el)) ?? []), el]);
    // Whether a reader sees the sentence as part of the story. A hidden language, the description of a
    // picture and the credits are often left without a sound on purpose.
    const isStory = (el) =>
        !!el.closest((e) => e.has("bloom-visibility-code-on")) &&
        !el.closest((e) => e.has("bloom-imageDescription")) &&
        !el.closest((e) => e.attrs["data-xmatter-page"] !== undefined);
    for (const [page, those] of byPage)
        for (const [rule, some, what] of [
            [
                "audio/file-missing",
                those.filter(isStory),
                "of the text that shows",
            ],
            [
                "audio/unseen-file-missing",
                those.filter((el) => !isStory(el)),
                "in a hidden language, a picture description or the front and back pages",
            ],
        ]) {
            if (!some.length) continue;
            findings.add(
                rule,
                `${some.length} ${some.length === 1 ? "sentence has" : "sentences have"} no recording, ${what}: ${some
                    .slice(0, 5)
                    .map((el) => `${el.attrs.id} ("${snippet(el)}")`)
                    .join(", ")}${some.length > 5 ? ", …" : ""}.`,
                { el: some[0], page },
            );
        }
};

const checkMetadata = (folder, book, findings) => {
    let instanceId;
    const metaText = readIfThere(path.join(folder, "meta.json"));
    if (metaText === undefined)
        findings.add("meta/present", "The book folder has no meta.json.");
    else {
        try {
            const meta = JSON.parse(metaText.replace(/^\ufeff/, ""));
            instanceId = meta.bookInstanceId || undefined;
            const htmlId = book.metas.get("bloomBookId");
            if (!instanceId)
                findings.add(
                    "meta/instance-id",
                    "meta.json has no bookInstanceId.",
                );
            else if (htmlId && htmlId !== instanceId)
                findings.add(
                    "meta/id-matches-html",
                    `meta.json has the bookInstanceId ${instanceId}, and the HTML has the bloomBookId ${htmlId}.`,
                );
        } catch (error) {
            findings.add(
                "meta/present",
                `meta.json is not valid JSON: ${error.message}`,
            );
        }
    }
    const appearance = readIfThere(path.join(folder, "appearance.json"));
    if (appearance !== undefined) {
        try {
            JSON.parse(appearance.replace(/^\ufeff/, ""));
        } catch (error) {
            findings.add(
                "appearance/parses",
                `appearance.json is not valid JSON: ${error.message}`,
            );
        }
    }
    return instanceId;
};

/**
 * The book folders of a collection, or undefined when the folder is itself a book.
 * Bloom skips folders that start with a period, xMatter folders and those with BloomIgnore.txt.
 * Bloom also skips a folder with a meta.json and no HTML file: a book that has lost its pages.
 * `withLostPages` adds those.
 */
export const booksInCollection = (folder, { withLostPages = false } = {}) => {
    const entries = fs.readdirSync(folder, { withFileTypes: true });
    const isCollection = entries.some((e) =>
        /\.bloomCollection$/i.test(e.name),
    );
    if (!isCollection && findBookHtml(folder).candidates.length > 0)
        return undefined;
    const books = entries
        .filter(
            (e) =>
                e.isDirectory() &&
                !e.name.startsWith(".") &&
                !/xmatter/i.test(e.name),
        )
        .map((e) => path.join(folder, e.name))
        .filter((dir) => {
            const names = fs.readdirSync(dir);
            return (
                !names.includes("BloomIgnore.txt") &&
                names.some(
                    (n) =>
                        isHtml(n) ||
                        n === "bookhtml.bak" ||
                        (withLostPages && n === "meta.json"),
                )
            );
        });
    return books.length > 0 || isCollection ? books : undefined;
};

/** Add a finding to each book whose bookInstanceId another book in the list has too. */
export const checkUniqueInstanceIds = (books) => {
    const first = new Map();
    for (const book of books) {
        if (!book.instanceId) continue;
        const other = first.get(book.instanceId);
        if (!other) {
            first.set(book.instanceId, book);
            continue;
        }
        const findings = new Findings();
        findings.add(
            "collection/unique-instance-ids",
            `This book has the same bookInstanceId as "${other.name}". The newer of the two needs a new GUID in its meta.json.`,
        );
        book.findings.push(...findings.list);
    }
};
