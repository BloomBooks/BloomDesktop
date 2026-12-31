// Plays a widget or a game page as a reader does, in a browser without a window: it opens it, says what shows, taps, drags,
// types, and takes pictures. It changes no book. play-page.mjs is the tool that an AI runs.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { withAllSlides } from "../lib/active-presenter.mjs";
import { ToolError } from "../lib/command.mjs";
import { bloomFolders } from "../lib/installed-bloom.mjs";
import { attributesInPlay } from "../validate/lib/advanced-games.mjs";

/** How long the buttons of a game page ignore a press after they changed (400 ms), and a little more. */
const kDeafSeconds = 0.5;

/** Options for withBrowser. Everything but our own little server stays out of reach. */
export const kPlayOptions = [
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
    "--autoplay-policy=no-user-gesture-required",
];

const kTypes = {
    ".htm": "text/html",
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".webm": "video/webm",
    ".mp4": "video/mp4",
    ".woff2": "font/woff2",
};

/**
 * Serves folders of this computer to this computer only: { "/book/": "C:/books/x" }, or single files. `change(file, text)`
 * can give another text for a .js or .htm file. Returns { origin, close }.
 */
async function serve(folders, change) {
    const server = http.createServer((request, response) => {
        const url = decodeURIComponent(
            new URL(request.url, "http://x").pathname,
        );
        const prefix = Object.keys(folders).find((p) => url.startsWith(p));
        const root = prefix && path.resolve(folders[prefix]);
        const file =
            url === prefix && !prefix.endsWith("/")
                ? root
                : root && path.join(root, url.slice(prefix.length));
        const isThere =
            file &&
            (file === root || file.startsWith(root + path.sep)) &&
            fs.statSync(file, { throwIfNoEntry: false })?.isFile();
        if (!isThere) {
            // Bloom has this picture for a place without one, and readers never see it.
            const isEmpty = /\/placeHolder\.png$/.test(url);
            return response
                .writeHead(isEmpty ? 200 : 404, {
                    "Content-Type": "image/svg+xml",
                })
                .end(
                    isEmpty
                        ? '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
                        : "",
                );
        }
        let content = fs.readFileSync(file);
        if (change && /\.(js|htm)$/i.test(file))
            content = Buffer.from(change(file, content.toString("utf8")));
        const headers = {
            "Content-Type":
                kTypes[path.extname(file).toLowerCase()] ??
                "application/octet-stream",
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store",
        };
        // A browser gives up on many videos when it gets the whole file for a part.
        const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
        if (range) {
            const end = Math.min(
                Number(range[2] || content.length - 1),
                content.length - 1,
            );
            headers["Content-Range"] =
                `bytes ${range[1]}-${end}/${content.length}`;
            content = content.subarray(Number(range[1]), end + 1);
        }
        response.writeHead(range ? 206 : 200, headers).end(content);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    // When a page does not open, nobody gets the means to close this, and the program must still end.
    server.unref();
    return {
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => {
            server.close();
            server.closeAllConnections();
        },
    };
}

/** Runs in every frame before anything else: the same random order on every run, and a list of the sounds that play. */
function prepareFrame(seed) {
    /* global window, HTMLMediaElement */
    let state = seed;
    Math.random = () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
    const top = window.parent === window ? window : window.parent;
    try {
        top.heardSounds ??= [];
    } catch {
        return; // a frame from elsewhere
    }
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
        this.addEventListener(
            "playing",
            () =>
                top.heardSounds.push(
                    decodeURIComponent(
                        this.currentSrc.split(/[?#]/)[0].split("/").pop(),
                    ),
                ),
            { once: true },
        );
        return play.call(this);
    };
    // A message box would stop everything.
    window.alert = () => {};
    window.confirm = () => true;
}

/**
 * Runs in the page: everything that shows and that a reader could tap, drag, read or fill, from back to front.
 * Each is { name, text, kind, x, y, width, height, state? }.
 */
function listThings() {
    /* global document, getComputedStyle */
    const found = [];
    const short = (text) => (text ?? "").replace(/\s+/g, " ").trim();
    const fileOf = (e) =>
        decodeURIComponent(
            (
                e.currentSrc ||
                e.src ||
                getComputedStyle(e).backgroundImage.match(
                    /url\("?([^")]*)/,
                )?.[1] ||
                ""
            )
                .split(/[?#]/)[0]
                .split("/")
                .pop(),
        ).slice(0, 60);
    const look = (doc, left, top) => {
        const page = doc.querySelector(".swiper-slide-active .bloom-page");
        const isPresenter = !!doc.querySelector(".ap-slide");
        const all = page
            ? page.querySelectorAll(
                  ".bloom-canvas-element, [data-target-of], .drag-item-order-word, button, input, .bloom-editable",
              )
            : isPresenter
              ? doc.querySelectorAll(".ap-ctrl")
              : doc.body.querySelectorAll("*");
        for (const e of all) {
            if (
                !e.checkVisibility({
                    visibilityProperty: true,
                    opacityProperty: !isPresenter,
                })
            )
                continue;
            const r = e.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            const box = {
                x: Math.round(left + r.left),
                y: Math.round(top + r.top),
                width: Math.round(r.width),
                height: Math.round(r.height),
            };
            if (e.tagName === "IFRAME") {
                try {
                    look(e.contentDocument, box.x, box.y);
                } catch {
                    found.push({ kind: "frame", name: "frame", ...box });
                }
                continue;
            }
            const text = short(e.innerText);
            const has = (name) => e.classList.contains(name);
            let kind;
            let name;
            if (page) {
                if (has("game-drawer"))
                    [kind, name] = ["drawer", `drawer ${e.dataset.drawerId}`];
                else if (e.dataset.targetOf !== undefined)
                    [kind, name] = ["place", `place ${e.dataset.targetOf}`];
                else if (e.dataset.draggableId)
                    [kind, name] = ["piece", `piece ${e.dataset.draggableId}`];
                else if (e.dataset.gameRole)
                    [kind, name] = [
                        "part",
                        [e.dataset.gameRole, e.dataset.gameValue]
                            .filter((part) => part !== undefined)
                            .join(" "),
                    ];
                else if (has("game-choice"))
                    [kind, name] = [
                        "answer",
                        text || fileOf(e.querySelector("img, video") ?? e),
                    ];
                else if (has("game-drawer-control"))
                    [kind, name] = ["drawer end", e.getAttribute("aria-label")];
                else if (e.tagName === "BUTTON")
                    [kind, name] = [
                        "button",
                        has("check-button")
                            ? "check"
                            : has("try-again-button")
                              ? "try again"
                              : has("show-correct-button")
                                ? "show answer"
                                : has("game-next-button")
                                  ? "next"
                                  : has("game-play-again-button")
                                    ? "play again"
                                    : "",
                    ];
                else if (
                    has("bloom-canvas-element") ||
                    has("drag-item-order-word")
                )
                    [kind, name] = [
                        e.querySelector("img, video") ? "picture" : "text",
                        text || fileOf(e.querySelector("img, video") ?? e),
                    ];
                if (!name || has("bloom-backgroundImage")) continue;
            } else if (isPresenter) {
                [kind, name] = ["", e.getAttribute("aria-label") ?? ""];
            } else {
                const own = [...e.childNodes].some(
                    (n) => n.nodeType === 3 && n.data.trim(),
                );
                const style = getComputedStyle(e);
                kind = /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)
                    ? "field"
                    : e.draggable && e.tagName !== "IMG" && e.tagName !== "A"
                      ? "piece"
                      : e.matches(
                              "button, a[href], [role=button], [onclick], label, summary",
                          ) || style.cursor === "pointer"
                        ? "button"
                        : /^(grab|move)$/.test(style.cursor)
                          ? "piece"
                          : /^(IMG|VIDEO|CANVAS|svg)$/.test(e.tagName)
                            ? "picture"
                            : own
                              ? "text"
                              : "";
                if (!kind || text.length > 300) continue;
                name = short(
                    e.getAttribute("aria-label") ||
                        e.alt ||
                        (e.id && `#${e.id}`) ||
                        text ||
                        e.title ||
                        fileOf(e),
                );
            }
            found.push({
                kind,
                name,
                text,
                ...box,
                ...(e.closest("[data-get-attention]") && { asks: true }),
                ...(e.dataset.inDrawer !== undefined &&
                    !e.contains(
                        doc.elementFromPoint(
                            r.left + r.width / 2,
                            r.top + r.height / 2,
                        ),
                    ) && { isCovered: true }),
                ...(e.disabled && { state: "off" }),
                ...(isPresenter && { id: e.id }),
            });
        }
    };
    look(document, 0, 0);
    // Of a button in a box in a box, only the outermost, which the reader can touch anywhere.
    return found.filter(
        (o, i) =>
            o.id !== undefined ||
            !found.some(
                (p, j) =>
                    j < i &&
                    o.name === p.name &&
                    o.kind === p.kind &&
                    ["button", "text"].includes(o.kind) &&
                    o.x >= p.x &&
                    o.y >= p.y &&
                    o.x + o.width <= p.x + p.width &&
                    o.y + o.height <= p.y + p.height,
            ),
    );
}

/** A widget or a game page that is being played. */
class Stage {
    constructor(tab, server, area) {
        Object.assign(this, { tab, server, area });
    }
    wait(seconds) {
        return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
    list() {
        return this.tab.run(listThings);
    }
    /** The thing on top among those that are called this, or a point, such as "120,300". */
    async find(what) {
        const point = /^(\d+)\s*,\s*(\d+)$/.exec(what);
        if (point) {
            const { x, y } = await this.area();
            return {
                name: what,
                x: x + Number(point[1]),
                y: y + Number(point[2]),
                width: 0,
                height: 0,
            };
        }
        const same = (a) => (a ?? "").toLowerCase() === what.toLowerCase();
        const all = await this.list();
        const fits = (test) => all.filter((o) => test(o.name) || test(o.text));
        let found = fits(same);
        if (!found.length)
            found = fits((a) =>
                (a ?? "").toLowerCase().includes(what.toLowerCase()),
            );
        // Of a text in a box in a box, the innermost.
        return found
            .sort((a, b) => b.width * b.height - a.width * a.height)
            .at(-1);
    }
    /** The middle of a thing, once it stands still. */
    async middleOf(what) {
        let before;
        let stillSince;
        for (let look = 0; look < 40; look++) {
            const o = await this.find(what);
            const at = o && [o.x + o.width / 2, o.y + o.height / 2];
            // What asks for attention pulses or wiggles around its middle.
            const slack = o?.asks ? Math.min(o.width, o.height) / 10 : 0;
            const place = o && [...at, ...(o.asks ? [] : [o.width, o.height])];
            const isStill =
                before?.length === place?.length &&
                place?.every((n, i) => Math.abs(n - before[i]) <= slack);
            if (!isStill || o?.state === "off") stillSince = Date.now();
            else if (
                place &&
                (o.kind !== "button" ||
                    Date.now() - stillSince >= kDeafSeconds * 1000)
            )
                return at;
            before = place;
            await this.wait(0.15);
        }
        const names = (await this.list()).map((o) => o.name).filter(Boolean);
        throw new ToolError(
            before
                ? `"${what}" shows, but it moves or is off.`
                : `Nothing shows that is called "${what}". There are: ${[...new Set(names)].join(" | ").slice(0, 1500)}`,
        );
    }
    mouse(type, [x, y], buttons = 1) {
        return this.tab.send("Input.dispatchMouseEvent", {
            type,
            x,
            y,
            button: type === "mouseMoved" && !buttons ? "none" : "left",
            buttons,
            clickCount: 1,
        });
    }
    async tap(what) {
        const at = await this.middleOf(what);
        await this.mouse("mouseMoved", at, 0);
        await this.mouse("mousePressed", at);
        await this.wait(0.12); // as a person does
        await this.mouse("mouseReleased", at, 0);
        await this.wait(0.3);
    }
    async drag(what, onto) {
        const [from, to] = [
            await this.middleOf(what),
            await this.middleOf(onto),
        ];
        // Things that are dragged in the browser's own way send no more movements of the mouse.
        let carried;
        const listener = (m) => {
            if (m.method === "Input.dragIntercepted") carried = m.params.data;
        };
        this.tab.browser.listeners.add(listener);
        await this.tab.send("Input.setInterceptDrags", { enabled: true });
        const dragged = (type, [x, y]) =>
            this.tab.send("Input.dispatchDragEvent", {
                type,
                x,
                y,
                data: carried,
            });
        await this.mouse("mouseMoved", from, 0);
        await this.mouse("mousePressed", from);
        const kSteps = 14;
        for (let i = 1; i <= kSteps; i++) {
            const at = from.map((n, k) => n + ((to[k] - n) * i) / kSteps);
            if (carried)
                await dragged(i === kSteps ? "dragEnter" : "dragOver", at);
            else await this.mouse("mouseMoved", at);
            await this.wait(0.02);
        }
        if (carried) {
            await dragged("dragOver", to);
            await dragged("drop", to);
        }
        await this.mouse("mouseReleased", to, 0);
        await this.tab.send("Input.setInterceptDrags", { enabled: false });
        this.tab.browser.listeners.delete(listener);
        await this.wait(0.3);
    }
    /** Turns the mouse wheel over a thing. */
    async scroll(what, by) {
        const [x, y] = await this.middleOf(what);
        await this.tab.send("Input.dispatchMouseEvent", {
            type: "mouseWheel",
            x,
            y,
            deltaX: 0,
            deltaY: by,
        });
        await this.wait(0.3);
    }
    async type(words, into) {
        await this.tap(into);
        await this.tab.send("Input.insertText", { text: words });
    }
    /** Goes to a slide of an ActivePresenter widget by its id. */
    async goToSlide(id) {
        const shown = await this.tab.run(async (id) => {
            const [show] = Object.values(window.AtomiAP.presentations);
            show.showSlideById(id);
            await new Promise((r) => setTimeout(r, 700));
            return show.slideId(show.slideIndex);
        }, id);
        if (shown !== id) throw new ToolError(`Slide ${id} did not open.`);
    }
    /** The sounds that have played since it opened. */
    heard() {
        return this.tab.run(() => window.heardSounds ?? []);
    }
    /** A PNG of the page or the slide, `width` pixels wide. */
    async photograph(width = 640) {
        const area = await this.area();
        return this.tab.photograph(area, width / area.width);
    }
    async close() {
        await this.tab.close();
        this.server.close();
    }
}

async function openTab(browser, seed) {
    // As large as an ActivePresenter slide.
    const tab = await browser.openTab({ width: 1280, height: 720 });
    const { userAgent } = await browser.send("Browser.getVersion");
    // bloom-player sizes pages wrongly in a browser that says "Headless".
    await tab.send("Emulation.setUserAgentOverride", {
        userAgent: userAgent.replace("Headless", ""),
    });
    await tab.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(${prepareFrame})(${seed})`,
    });
    return tab;
}

/** Waits until `test`, a function that runs in the page, returns something. */
async function until(tab, test, seconds, problem) {
    for (let waited = 0; waited < seconds; waited += 0.2) {
        const found = await tab.run(test);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new ToolError(problem);
}

/** Opens a widget, by the path of its .html file. With `allSlides`, goToSlide reaches slides that are drawn at random too. */
export async function openWidget(browser, file, { seed = 1, allSlides } = {}) {
    const server = await serve(
        { "/": path.dirname(file) },
        allSlides &&
            ((name, text) =>
                path.basename(name) === "rlprez.js"
                    ? withAllSlides(text)
                    : text),
    );
    const tab = await openTab(browser, seed);
    await tab.go(`${server.origin}/${encodeURIComponent(path.basename(file))}`);
    const isPresenter = fs.existsSync(
        path.join(path.dirname(file), "rlprez.js"),
    );
    if (isPresenter)
        await until(
            tab,
            () => !!document.querySelector(".ap-slide"),
            30,
            "The widget did not start in half a minute.",
        );
    const stage = new Stage(tab, server, () =>
        tab.run(() => {
            const slide = [...document.querySelectorAll(".ap-slide")].find(
                (e) => e.checkVisibility(),
            );
            const r = slide?.getBoundingClientRect();
            return r?.width
                ? { x: r.x, y: r.y, width: r.width, height: r.height }
                : { x: 0, y: 0, width: 1280, height: 720 };
        }),
    );
    // Slides fade their parts in, and nothing says when they have finished.
    await stage.wait(isPresenter ? 2.5 : 1.5);
    return stage;
}

/**
 * Bloom's own stylesheets for all pages, for those of the book that are older and do not know the things on a game. Bloom
 * puts them in the book when it opens it.
 */
function newerBasePages(folder) {
    const newer = {};
    for (const name of ["basePage.css", "basePage-legacy-5-6.css"]) {
        const own = path.join(folder, name);
        if (
            !fs.existsSync(own) ||
            fs.readFileSync(own, "utf8").includes("bloom-canvas-element")
        )
            continue;
        const found = bloomFolders()
            .map((b) => path.join(b, "browser/bookLayout", name))
            .find((f) => fs.existsSync(f));
        if (found) newer[`/book/${name}`] = found;
    }
    return newer;
}

/** The folder of the bloom-player that came with Bloom. */
function findPlayer() {
    const found = bloomFolders()
        .map((bloom) => path.join(bloom, "browser", "bloom-player", "dist"))
        .find((f) => fs.existsSync(path.join(f, "bloomplayer.htm")));
    if (!found)
        throw new ToolError(
            "No Bloom with its book player is on this computer, so this page cannot be played.",
        );
    return found;
}
const fontsFolder = () =>
    bloomFolders()
        .map((bloom) => path.join(bloom, "fonts"))
        .find((f) => fs.existsSync(f));

/** Opens a page of a book in the player that readers use. `htm` is the book's file. */
export async function openGame(browser, htm, pageId, { seed = 1 } = {}) {
    const fonts = fontsFolder();
    const folder = path.dirname(htm);
    // The themes of the book's own games are there. Bloom links to it when it opens the book.
    const own = "customBookStyles2.css";
    const isLinked = (html) =>
        !fs.existsSync(path.join(folder, own)) ||
        html.includes(`href="${own}"`);
    const server = await serve(
        {
            ...(fonts && { "/player/host/fonts/": fonts }),
            "/player/": findPlayer(),
            ...newerBasePages(folder),
            "/book/": folder,
        },
        (file, text) =>
            file !== path.resolve(htm) || isLinked(text)
                ? text
                : text.replace(
                      /<\/head>/i,
                      `<link rel="stylesheet" href="${own}" type="text/css"></link></head>`,
                  ),
    );
    const tab = await openTab(browser, seed);
    const book = `/book/${encodeURIComponent(path.basename(htm))}#${pageId}`;
    await tab.go(
        `${server.origin}/player/bloomplayer.htm?${new URLSearchParams({ url: book })}`,
    );
    await until(
        tab,
        () => !!document.querySelector(".swiper-slide-active .bloom-page"),
        30,
        "The book did not open in half a minute.",
    );
    const stage = new Stage(tab, server, () =>
        tab.run(() => {
            const r = document
                .querySelector(".swiper-slide-active .bloom-page")
                .getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        }),
    );
    stage.attributes = attributesInPlay(fs.readFileSync(htm, "utf8"), pageId);
    // The player holds its first page for a moment, and says nowhere when that ends.
    await stage.wait(1.5);
    const shown = await tab.run(
        () => document.querySelector(".swiper-slide-active .bloom-page").id,
    );
    if (shown !== pageId)
        throw new ToolError(
            "The player leaves this page out. A game page needs a subscription, or something on it is wrong: see the validator.",
        );
    return stage;
}

/** What a game page shows: "playing", "right", "wrong" or "answer shown". */
export const stateOf = (stage) =>
    stage.tab.run(() => {
        const { classList } = document.querySelector(
            ".swiper-slide-active .bloom-page",
        ).parentElement;
        for (const [name, state] of [
            ["solution", "answer shown"],
            ["correct", "right"],
            ["wrong", "wrong"],
        ])
            if (classList.contains(`drag-activity-${name}`)) return state;
        return "playing";
    });

/** What a page needs for a right answer: { activity, script, settings, mode, rights, wrongs, places, pieces, words }, in the page's own words. */
export async function readAnswers(stage) {
    const found = await stage.tab.run(() => {
        const page = document.querySelector(".swiper-slide-active .bloom-page");
        const { activity, choiceMode } = page.dataset;
        const all = (selector) => [...page.querySelectorAll(selector)];
        const middle = (e) => {
            const box = e.getBoundingClientRect();
            const whole = page.getBoundingClientRect();
            return [
                Math.round(box.x + box.width / 2 - whole.x),
                Math.round(box.y + box.height / 2 - whole.y),
            ].join();
        };
        const pieces = all("[data-draggable-id]").map((e) => ({
            id: e.dataset.draggableId,
            at: middle(e),
        }));
        return {
            activity,
            mode: choiceMode,
            // What the scripts of games-from-widget need.
            roles: all("[data-game-role]").map((e) => ({
                role: e.dataset.gameRole,
                value: e.dataset.gameValue,
                at: middle(e),
            })),
            rights: all(".game-choice-correct").map(middle),
            wrongs: all(".game-choice:not(.game-choice-correct)").map(middle),
            pieces,
            places: all("[data-target-of]").map((e) => {
                const own = e.dataset.targetOf;
                const count = Number(e.dataset.targetCount);
                return {
                    own,
                    at: middle(e),
                    accepts: e.dataset.targetAccepts?.split(/\s+/),
                    needs: Number.isInteger(count)
                        ? count
                        : e.dataset.targetHolds
                          ? pieces.filter((p) => p.id === own).length
                          : 1,
                };
            }),
        };
    });
    // The page in the player does not have what its game says.
    const read = (name, usual) => JSON.parse(stage.attributes[name] || usual);
    return {
        ...found,
        script: stage.attributes["data-game-script"],
        settings: read("data-game-settings", "{}"),
        tasks: read("data-game-tasks", "[]").length,
    };
}
