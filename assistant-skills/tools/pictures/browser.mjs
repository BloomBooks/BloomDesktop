// Opens a book in a browser without a window, to photograph its pages and to measure them. It works on
// a temporary copy of the page file, and never writes in the book's folder.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { bookFile, readCollection, readText } from "../lib/books.mjs";
import { ToolError } from "../lib/command.mjs";
import { printedNumbers } from "../compare/book-model.mjs";
import { bloomFonts } from "../lib/installed-bloom.mjs";
import { languagesOfBook, languagesOfGroup } from "../lib/shown-languages.mjs";
import {
    isShutInByWindows,
    kAskToBeLetOut,
    localAppData,
} from "../lib/sandbox.mjs";

/** The browser to use. Every Windows computer has Edge. A Mac has neither Edge nor Chrome until somebody installs one. */
function findBrowser() {
    const places = {
        win32: [
            process.env["ProgramFiles(x86)"],
            process.env.ProgramFiles,
            localAppData(),
        ]
            .filter(Boolean)
            .flatMap((p) => [
                path.join(p, "Microsoft/Edge/Application/msedge.exe"),
                path.join(p, "Google/Chrome/Application/chrome.exe"),
            ]),
        darwin: ["Google Chrome", "Microsoft Edge", "Chromium"].map(
            (n) => `/Applications/${n}.app/Contents/MacOS/${n}`,
        ),
        linux: [
            "google-chrome",
            "microsoft-edge",
            "chromium",
            "chromium-browser",
        ].map((n) => `/usr/bin/${n}`),
    };
    const found = [
        process.env.BLOOM_TOOLS_BROWSER,
        ...(places[process.platform] ?? []),
    ].find((p) => p && fs.existsSync(p));
    if (found) return found;
    throw new ToolError(
        process.platform === "win32"
            ? "Microsoft Edge is not in its usual place. Set BLOOM_TOOLS_BROWSER to the path of msedge.exe or chrome.exe."
            : "This needs Google Chrome or Microsoft Edge, and neither is installed. Safari cannot do it. Ask the person whether you may install Chrome, or set BLOOM_TOOLS_BROWSER to the path of one.",
    );
}

/** A running browser, spoken to through a pipe, so that no port is opened. */
export class Browser {
    /** `more` are options of the browser. One that is given twice counts as it was given last. */
    static async start(more = []) {
        // It would start, but now and then stop loading a page for ever.
        if (isShutInByWindows()) throw new ToolError(kAskToBeLetOut);
        const program = findBrowser(); // before the folder is made, because there may be none
        const browser = new Browser();
        browser.folder = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-pages-"));
        const options = [
            "--headless=new",
            "--remote-debugging-pipe",
            "--allow-file-access-from-files",
            "--hide-scrollbars",
            "--mute-audio",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            "--force-color-profile=srgb",
            "--host-resolver-rules=MAP * ~NOTFOUND", // Nothing in a book needs the internet.
            `--user-data-dir=${path.join(browser.folder, "profile")}`,
            ...more,
            "about:blank",
        ];
        browser.process = spawn(program, options, {
            stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
        });
        browser.waiting = new Map();
        browser.listeners = new Set();
        browser.lastId = 0;
        const fail = (reason) => {
            browser.failure = new ToolError(
                `The browser stopped: ${reason}. Try again.`,
            );
            for (const { reject } of browser.waiting.values())
                reject(browser.failure);
            browser.waiting.clear();
        };
        browser.process.on("error", (e) => fail(e.message));
        browser.process.on("exit", (code) => fail(`exit code ${code}`));
        browser.process.stdio[3].on("error", () => {}); // The "exit" event says the same.
        let rest = [];
        browser.process.stdio[4].on("data", (data) => {
            for (let end = data.indexOf(0); end >= 0; end = data.indexOf(0)) {
                browser.receive(
                    JSON.parse(
                        Buffer.concat([
                            ...rest,
                            data.subarray(0, end),
                        ]).toString("utf8"),
                    ),
                );
                rest = [];
                data = data.subarray(end + 1);
            }
            rest.push(data);
        });
        return browser;
    }

    receive(message) {
        if (!message.id) {
            for (const listener of this.listeners) listener(message);
            return;
        }
        const { resolve, reject } = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
    }

    send(method, params = {}, sessionId = undefined) {
        if (this.failure) return Promise.reject(this.failure);
        const id = ++this.lastId;
        return new Promise((resolve, reject) => {
            this.waiting.set(id, { resolve, reject });
            this.process.stdio[3].write(
                `${JSON.stringify({ id, method, params, sessionId })}\0`,
            );
        });
    }

    /** Opens a page file and waits until its pictures and fonts are there. */
    async open(file) {
        const tab = await this.openTab();
        await tab.go(pathToFileURL(file).href);
        return tab;
    }

    /** An empty tab, in which nothing has run yet. */
    async openTab({ width = 1600, height = 1200 } = {}) {
        const { targetId } = await this.send("Target.createTarget", {
            url: "about:blank",
        });
        const { sessionId } = await this.send("Target.attachToTarget", {
            targetId,
            flatten: true,
        });
        const tab = new Tab(this, targetId, sessionId);
        await tab.send("Page.enable");
        await tab.send("Emulation.setDeviceMetricsOverride", {
            width, // unless somebody asks for another, wider than an A3 page
            height,
            deviceScaleFactor: 1,
            mobile: false,
        });
        return tab;
    }

    waitFor(test, milliseconds) {
        return new Promise((resolve, reject) => {
            const stop = () => {
                clearTimeout(timer);
                this.listeners.delete(listener);
            };
            const listener = (message) => {
                if (!test(message)) return;
                stop();
                resolve(message);
            };
            const timer = setTimeout(() => {
                stop();
                reject(
                    new ToolError(
                        "The browser did not finish loading the page in a minute.",
                    ),
                );
            }, milliseconds);
            this.listeners.add(listener);
        });
    }

    async close() {
        const gone = new Promise((resolve) =>
            this.process.once("exit", resolve),
        );
        if (!this.failure) {
            this.send("Browser.close").catch(() => {});
            const killer = setTimeout(() => this.process.kill(), 5000);
            await gone;
            clearTimeout(killer);
        }
        try {
            fs.rmSync(this.folder, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 200,
            });
        } catch {
            // A virus checker may still hold a file. It is in the computer's folder for temporary files.
        }
    }
}

/** Runs something with a browser, and closes the browser whatever happens. */
export async function withBrowser(action, more) {
    const browser = await Browser.start(more);
    try {
        return await action(browser);
    } finally {
        await browser.close();
    }
}

class Tab {
    constructor(browser, targetId, sessionId) {
        Object.assign(this, { browser, targetId, sessionId });
    }
    send(method, params) {
        return this.browser.send(method, params, this.sessionId);
    }
    /** Goes to an address, and waits until it is loaded. */
    async go(url) {
        const loaded = this.browser.waitFor(
            (m) =>
                m.sessionId === this.sessionId &&
                m.method === "Page.loadEventFired",
            60000,
        );
        await this.send("Page.navigate", { url });
        await loaded;
    }
    /** Runs a function in the page. It must not use anything from outside itself, except its arguments. */
    async run(action, ...values) {
        const { result, exceptionDetails } = await this.send(
            "Runtime.evaluate",
            {
                expression: `(${action})(${values.map((v) => JSON.stringify(v)).join(",")})`,
                awaitPromise: true,
                returnByValue: true,
            },
        );
        if (exceptionDetails)
            throw new Error(
                `In the page: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`,
            );
        return result.value;
    }
    /** A PNG of a rectangle of the page, in the page's own pixels. */
    async photograph({ x, y, width, height }, scale = 1) {
        const { data } = await this.send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
            clip: { x, y, width, height, scale },
        });
        return Buffer.from(data, "base64");
    }
    close() {
        return this.browser.send("Target.closeTarget", {
            targetId: this.targetId,
        });
    }
}

// Bloom shows books that name this older font in its successor.
const kSuccessors = { Andika: ["Andika New Basic"] };

const fontRules = () =>
    bloomFonts()
        .flatMap((f) =>
            [f.family, ...(kSuccessors[f.family] ?? [])].map((family) => ({
                ...f,
                family,
            })),
        )
        .map(
            (f) =>
                `@font-face{font-family:"${f.family}";font-weight:${f.bold ? "bold" : "normal"};font-style:${f.italic ? "italic" : "normal"};src:url("${pathToFileURL(f.file).href}")}`,
        )
        .join("\n");

// The space that Bloom's preview puts between pages is not part of a page.
const kPlainPages = "div.bloom-page{border-bottom-width:0!important}";
// As placeHolderImages.less does in Bloom: the flower for a missing picture does not show behind other things on a canvas.
// Bloom draws it as the background of the container.
const kHidePlaceholders =
    '.bloom-canvas:has(>.bloom-canvas-element:not(.bloom-backgroundImage))>.bloom-backgroundImage .bloom-imageContainer:has(img[src*="placeHolder.png"]){visibility:hidden!important}';
// About where Bloom will put the main picture of a pane when it lays the page out again: as large as fits.
// A cropped picture keeps its numbers, because its frame has the shape of the part that shows.
const kRefitPictures = `.bloom-canvas>.bloom-backgroundImage:not(:has(img[style*=width])){width:100%!important;height:100%!important;left:0!important;top:0!important}
.bloom-canvas>.bloom-backgroundImage .bloom-imageContainer{width:100%;height:100%}
.bloom-canvas>.bloom-backgroundImage img:not([style*=width]){width:100%!important;height:100%!important;object-fit:contain!important}`;

/** Whether a book is marked for Bloom to lay out its pages again. */
export const awaitsLayout = (folder) =>
    /name="pageLayoutUpdateLevel"\s+content="-1"/.test(
        readText(bookFile(folder)),
    );

/**
 * The languages that a group shows, by its data-default-languages. Bloom marks the boxes that show when it
 * saves the page, so a new page has no such marks yet.
 */
function shownBySetting(html, collection) {
    const inCollection = collection?.languages.map((l) => l.tag);
    const ofBook = languagesOfBook(
        [1, 2, 3].map((n) =>
            html
                .match(
                    new RegExp(`data-book="contentLanguage${n}"[^>]*>([^<]*)<`),
                )?.[1]
                .trim(),
        ),
        inCollection,
    );
    const settings = [
        "",
        ...[...html.matchAll(/data-default-languages="([^"]*)"/g)].map(
            (m) => m[1],
        ),
    ];
    return Object.fromEntries(
        settings.map((setting) => [
            setting,
            ofBook && languagesOfGroup(setting, ofBook, inCollection),
        ]),
    );
}

let copies = 0;
/**
 * Opens a book: { tab, pages, missingFonts, isRefitted, close }. `show` and `hide` are languages to turn
 * on and off in the temporary copy. `isRefitted` places pictures about where Bloom will put them, which
 * is usual for a book that waits for that; compare two books only with the same choice. Each page has { id, name, x, y, width, height }.
 */
export async function openBook(
    browser,
    folder,
    { show = [], hide = [], isRefitted = awaitsLayout(folder) } = {},
) {
    const html = readText(bookFile(folder));
    const base = `<base href="${pathToFileURL(path.resolve(folder)).href.replace(/"/g, "%22")}/">`;
    const styles = `<style>${fontRules()}\n${kPlainPages}${kHidePlaceholders}${isRefitted ? kRefitPictures : ""}</style>`;
    // Bloom links to this file the next time that it reads the book, if the theme uses appearance.css.
    const isLinked = (name) => html.includes(`href="${name}"`);
    const bookStyles =
        fs.existsSync(path.join(folder, "customBookStyles2.css")) &&
        isLinked("appearance.css") &&
        !isLinked("customBookStyles2.css")
            ? '<link rel="stylesheet" href="customBookStyles2.css">'
            : "";
    const copy = path.join(browser.folder, `book${++copies}.htm`);
    fs.writeFileSync(
        copy,
        html
            .replace(/<head[^>]*>/i, (head) => head + base)
            .replace(/<\/head>/i, () => `${bookStyles}${styles}</head>`),
    );
    const tab = await browser.open(copy);
    const found = await tab.run(
        prepareBook,
        show,
        hide,
        shownBySetting(
            html,
            readCollection(path.dirname(path.resolve(folder))),
        ),
    );
    const numbers = printedNumbers(found.pages);
    const pages = found.pages.map(({ id, matter, box }, i) => {
        let name = `page at position ${i + 1}`;
        if (matter)
            name = matter.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`);
        else if (numbers[i]) name = `page ${numbers[i]}`;
        return { id, name, number: matter ? "" : numbers[i], ...box };
    });
    const { missingFonts, namelessFont } = found;
    return {
        tab,
        pages,
        missingFonts,
        namelessFont,
        isRefitted,
        close: () => tab.close(),
    };
}

/**
 * Runs a function in the page of a book: { found, nameOf, notes }, where `found` is what it returns, `nameOf` gives the
 * name of a page from its id, and `notes` are the cautions. `options` are those of openBook.
 */
export async function measureBook(browser, folder, options, inPage, ...values) {
    const book = await openBook(browser, folder, options);
    const found = await book.tab.run(inPage, ...values);
    await book.close();
    const names = new Map(book.pages.map((p) => [p.id, p.name]));
    return { found, nameOf: (id) => names.get(id), notes: cautions(book) };
}

/** Runs in the page: marks the boxes that Bloom will show on a new page, turns languages on and off, waits for the fonts, and lists the pages and missing fonts. */
async function prepareBook(show, hide, shownBySetting) {
    /* global document, getComputedStyle, scrollX, scrollY */
    for (const group of document.querySelectorAll(
        ".bloom-page .bloom-translationGroup:not([data-visibility-variable],:has(>.bloom-visibility-code-on))",
    )) {
        const setting = group.getAttribute("data-default-languages") ?? "";
        for (const box of group.children)
            if (shownBySetting[setting]?.includes(box.getAttribute("lang")))
                box.classList.add("bloom-visibility-code-on");
    }
    for (const box of document.querySelectorAll(
        ".bloom-page .bloom-editable",
    )) {
        if (box.closest(".bloom-imageDescription")) continue;
        const lang = box.getAttribute("lang");
        if (hide.includes(lang))
            box.classList.remove("bloom-visibility-code-on");
        if (show.includes(lang) && box.textContent.trim()) {
            box.classList.add("bloom-visibility-code-on");
            if (getComputedStyle(box).display === "none")
                box.style.setProperty("display", "block", "important");
        }
    }
    // A label such as "ISBN" with nothing beside it. Bloom's preview and print hide it, and phones never show it.
    for (const label of document.querySelectorAll(
        ".bloom-doNotPublishIfParentOtherwiseEmpty",
    ))
        if (label.parentElement.querySelector("*:empty"))
            label.style.setProperty("visibility", "hidden", "important");
    const pages = [...document.querySelectorAll(".bloom-page")];
    const used = new Set();
    const namelessFont = new Set();
    for (const page of pages)
        for (const e of page.querySelectorAll("*")) {
            const hasText = [...e.childNodes].some(
                (n) => n.nodeType === 3 && n.data.trim(),
            );
            if (!hasText || !e.getClientRects().length) continue;
            const family = getComputedStyle(e)
                .fontFamily.split(",")[0]
                .trim()
                .replace(/^["']|["']$/g, "");
            if (family) used.add(family);
            else
                namelessFont.add(
                    e.closest("[lang]")?.getAttribute("lang") || "?",
                );
        }
    await Promise.all(
        [...used].map((f) =>
            document.fonts.load(`16px "${f}"`).catch(() => {}),
        ),
    );
    await document.fonts.ready;
    await Promise.all(
        [...document.images].map((i) => i.decode().catch(() => {})),
    );
    // A font that is not there gives the same widths as the font that stands in for it.
    const pen = document.createElement("canvas").getContext("2d");
    const width = (font) => {
        pen.font = `48px ${font}`;
        return pen.measureText("mmmwWiIlQg0&@").width;
    };
    const generic = ["serif", "sans-serif", "monospace"];
    const isThere = (f) =>
        generic.includes(f) ||
        generic.some((g) => width(`"${f}", ${g}`) !== width(g));
    return {
        namelessFont: [...namelessFont],
        missingFonts: [...used].filter((f) => !isThere(f)),
        pages: pages.map((page) => {
            const r = page.getBoundingClientRect();
            return {
                id: page.id,
                matter: page.dataset.xmatterPage,
                classes: [...page.classList],
                number: page.dataset.pageNumber,
                box: {
                    x: r.left + scrollX,
                    y: r.top + scrollY,
                    width: r.width,
                    height: r.height,
                },
            };
        }),
    };
}

/** The notes that belong under every picture and measurement. */
export function cautions({ missingFonts, namelessFont, isRefitted }) {
    return [
        namelessFont.length &&
            `NO FONT NAME for text in ${namelessFont.join(", ")}: defaultLangStyles.css has an empty font-family, as after "Bloom.exe hydrate". The browser's own font stands in, so "it fits" is not certain. Put the collection's font there, in this copy, and measure again.`,
        missingFonts.length &&
            `MISSING FONTS: ${missingFonts.join(", ")}. Another font stands in, so lines break elsewhere, and "it fits" is not certain.`,
        isRefitted &&
            "Bloom has not laid out this book again yet, so the place of pictures is an estimate of what Bloom will do.",
    ].filter(Boolean);
}
