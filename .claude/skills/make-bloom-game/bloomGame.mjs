// Helpers for building game pages in a running Bloom over CDP. Import from a script with a
// file:/// URL, e.g.
//   import * as g from "file:///<your worktree>/.claude/skills/make-bloom-game/bloomGame.mjs";
//   const bloom = await g.connect(httpPort);   // httpPort from launcherControl.mjs --status --json
// Every wait here waits for a condition, with a deadline after which it throws.
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectToBloom } from "../run-bloom/driveCollectionSettings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "..", "..", "..");
/** The Games template book as the dev build serves it; the Add Page dialog sends this path. */
export const gamesTemplatePath = path.join(
    repoRoot,
    "output/browser/templates/template books/Games/Games.html",
);
/** Template page ids in Games.html, from each page div's id. */
export const templateIds = {
    "Multiple Choice with Text (landscape)":
        "EF72A49D-6BC5-4FA0-ABCD-33000465A7AB",
    "Multiple Choice with Text (portrait)":
        "2C3ADA07-6235-4708-AF5F-04FD61B3139A",
    "Multiple Choice with Pictures (landscape)":
        "8DA09C37-3C65-4A34-AE52-7ED598FAF10A",
    "Multiple Choice with Pictures (portrait)":
        "54011F3D-4BE0-41E9-984F-6DBDE7EDF1FA",
    "Choose Word from Image (landscape)":
        "D7CD1630-1660-4993-9946-A18DA2C92461",
    "Choose Word from Image (portrait)": "ED7784E3-A011-49E6-9741-A4DCCA6A9666",
    "Choose Image from Word (landscape)":
        "7DC77F96-A7F9-4D14-81DB-9B272ADBEAD0",
    "Choose Image from Word (portrait)": "CA154B81-5040-49E6-AE0F-DD0B8AB13DE4",
    "Drag Images to Targets (landscape)":
        "c8f4834c-1efd-4864-bc2c-8548ef26bb5b",
    "Drag Images to Targets (portrait)": "F6F6229B-8290-4368-95EC-764FE64D868E",
    "Match Word with Image (landscape)": "d4fd048e-64c0-472c-bb23-f136ce2a4868",
    "Match Word with Image (portrait)": "5FBB33AB-AD1F-4CB6-ABC4-FC5AD7896B6B",
    "Drag Images to Words (landscape)": "74859844-0066-4365-B90B-FA37B953FF1B",
    "Drag Images to Words (portrait)": "F37517CC-B0E3-404D-AA1C-3FBE95E8F01A",
    "Drag Sound to Word (landscape)": "7f680864-9ab4-4af5-b9f6-b96cea22ff63",
    "Drag Sound to Word (portrait)": "4B6C02A6-94D0-4A41-8BD3-FAF2FE33C61E",
    "Drag Sounds to Words (landscape)": "7a7d68c0-f694-407a-a3e3-837e16feca73",
    "Drag Sounds to Words (portrait)": "16BB554D-25A9-40F3-8B31-47148DA58965",
    "Order Words (landscape)": "8227374b-a449-4105-9c14-9d03e3ce0de3",
    "Order Words (portrait)": "08FAF0AA-3652-410F-AC3E-06C79B86EEC2",
    // One page for both orientations.
    "Custom Game": "82330919-7ed8-4684-bc4a-d6b53cdb5b74",
};

/** Attach to the Bloom on httpPort. Returns { page, close, ... } where page is the shell page. */
export async function connect(httpPort) {
    return connectToBloom(httpPort);
}

/**
 * Call Bloom's HTTP API from inside the shell page, so the request carries Bloom's own origin.
 * Never pass an endpoint you have not found registered in src/BloomExe: an unknown one raises a
 * modal dialog on the developer's screen.
 */
export async function api(page, endpoint, body, contentType = "text/plain") {
    return page.evaluate(
        async ({ endpoint, body, contentType }) => {
            const init =
                body === undefined
                    ? {}
                    : {
                          method: "POST",
                          body:
                              typeof body === "string"
                                  ? body
                                  : JSON.stringify(body),
                          headers: { "Content-Type": contentType },
                      };
            const r = await fetch("/bloom/api/" + endpoint, init);
            const text = await r.text();
            if (!r.ok) throw new Error(`${endpoint}: ${r.status} ${text}`);
            return text;
        },
        { endpoint, body, contentType },
    );
}

/** Poll fn until it returns a truthy value; throw `message` after timeoutMs. */
export async function waitFor(fn, message, timeoutMs = 60000) {
    const end = Date.now() + timeoutMs;
    for (;;) {
        const v = await fn().catch(() => undefined);
        if (v) return v;
        if (Date.now() > end) throw new Error(message);
        await new Promise((r) => setTimeout(r, 250));
    }
}

/**
 * Make `collectionFile` the open collection (opening it if another is open), then open the book
 * whose bookInstanceId (from its meta.json) is `bookId` in the Edit tab. Returns a fresh
 * connection, because opening a collection replaces Bloom's window.
 */
export async function openBook(httpPort, collectionFile, bookId) {
    const name = path.basename(collectionFile, ".bloomCollection");
    let b = await connect(httpPort);
    // While Bloom is (re)opening a collection, collection/settings answers with an error.
    const openName = await waitFor(
        async () => (await b.settings()).values.advanced.collectionName,
        "collection/settings never answered",
        120000,
    );
    if (openName !== name) {
        // Bloom can close this window before the request answers, so ignore the error.
        await api(b.page, "workspace/openCollection", collectionFile).catch(
            () => {},
        );
        await b.close().catch(() => {});
        b = await waitFor(
            async () => {
                const c = await connect(httpPort);
                const open = (await c.settings()).values.advanced
                    .collectionName;
                if (open === name) return c;
                await c.close();
            },
            `Bloom never opened ${collectionFile}`,
            120000,
        );
    }
    // A Bloom that has just started can load a book twice when it is asked before its collection is there, and
    // then refuses every jump to a page.
    await waitFor(
        () => findBookFolder(b.page, bookId),
        `the collection never listed the book ${bookId}`,
        120000,
    );
    await api(b.page, `collections/selectAndEditBook?id=${bookId}`, "");
    // The page shown must be one of this book's: right after the switch the frame can still hold
    // the old book's page, and every jump is then refused.
    const showsPage = async () => {
        const id = await pageFrame(b.page)
            ?.locator(".bloom-page")
            .first()
            .getAttribute("id", { timeout: 1000 });
        return !!id && (await pageIds(b.page)).includes(id);
    };
    // Switching books has left the Edit tab blank (its page frame on about:blank, every jump
    // refused because "the edit tab was not in a state to save"); going to the Collections tab and
    // back brings the page.
    const shown = await waitFor(showsPage, "", 30000).catch(() => false);
    if (!shown) {
        await b.page.getByText("Collections", { exact: true }).first().click();
        await new Promise((r) => setTimeout(r, 2000));
        await b.page.getByText("Edit", { exact: true }).first().click();
        await waitFor(showsPage, "the Edit tab never showed a page", 90000);
    }
    return b;
}

/** The Game tool's section of the toolbox's accordion; it holds the palette for the tab showing. */
export const gameToolPanel = '.MuiAccordion-root:has([data-toolid="game"])';

/** Show the toolbox if it is hidden, expand the Game tool's section, and wait for the Game tool's Start/Correct/Wrong/Play tabs. */
export async function showGameTool(page) {
    const toolbox = page.frame({ name: "toolbox" });
    // The Start/Correct/Wrong/Play tabs can show while the toolbox is closed, or while another
    // tool's section (often the Talking Book Tool) is the expanded one. So look at the Game tool's
    // own section: open when it is expanded and its header lies inside the window.
    const section = toolbox.locator(gameToolPanel);
    const header = section.locator(".MuiAccordionSummary-root");
    const inWindow = async () => {
        const box = await header.boundingBox().catch(() => undefined);
        const vp =
            page.viewportSize() ??
            (await page.evaluate(() => ({ width: innerWidth })));
        // Closed, the toolbox sits just off the window's right edge (x one pixel inside it).
        return !!box && box.x > 0 && box.x + 50 <= vp.width;
    };
    // On the Play tab the toolbox shows only "Try it out!" and its open/close toggle is disabled.
    // Reloading the page that is showing (jumpToPage to it) keeps whatever tab it was on, and the
    // reloaded page puts itself back on Play a moment later, even after a click on Start. So keep
    // checking until the toolbox is open on a page that is not on Play.
    const toggle = page.locator("label.pure-toggle-label");
    await waitFor(
        async () => {
            if (
                (await toggle.getAttribute("class")).includes(
                    "toolbox-disabled",
                )
            ) {
                await page.getByText("Start", { exact: true }).click();
                return false;
            }
            if (!(await inWindow())) {
                await toggle.click();
                await waitFor(inWindow, "the toolbox did not open", 5000).catch(
                    () => {},
                );
                return false;
            }
            if (
                !(await section.getAttribute("class")).includes("Mui-expanded")
            ) {
                await header.click();
                return false;
            }
            return true;
        },
        "the Game tool never showed in the toolbox",
        45000,
    );
    await page.getByText("Game Setup mode:").waitFor({ timeout: 30000 });
}

/** Click one of the Game tool's mode tabs above the page: "Start", "Correct", "Wrong", "Play". */
export async function gameTab(page, name) {
    const click = () =>
        page
            .getByText(name, { exact: true })
            .filter({ visible: true })
            .first()
            .click();
    await click();
    const cls = {
        Start: "drag-activity-start",
        Correct: "drag-activity-correct",
        Wrong: "drag-activity-wrong",
        Play: "drag-activity-play",
    }[name];
    const isThere = async () =>
        pageFrame(page).evaluate(
            (c) =>
                !!document
                    .querySelector(".bloom-page")
                    ?.parentElement?.classList.contains(c),
            cls,
        );
    // A click in the first instant after a page has opened can be lost.
    if (!(await waitFor(isThere, "", 4000).catch(() => false))) {
        await click();
        await waitFor(
            isThere,
            `the page never went into the ${name} tab`,
            15000,
        );
    }
}

/**
 * Fill in a Multiple Choice page that Bloom added from the template, the way an author would:
 * type the prompt into the header box, put the book's pictures in the choices, size and place
 * them, pick the "One answer" / "One or more answers" setting in the Game tool, and mark the right
 * answers with the check in each choice's corner on the Start tab.
 *
 * spec = { pageId, prompt, mode: "single" | "multiple",
 *          choices: [{ image: "Page 18.jpg", correct: true, left, top, width, height }, ...] }
 * Positions and sizes are in the page's own CSS pixels (the canvas, not the zoomed screen); the
 * choices are filled in the order they come in the page.
 */
export async function fillMultipleChoicePage(page, spec) {
    await goToPage(page, spec.pageId);
    await showGameTool(page);
    await gameTab(page, "Start");
    const frame = pageFrame(page);

    const count = await frame.evaluate((choices) => {
        const els = [
            ...document.querySelectorAll(".bloom-canvas-element.game-choice"),
        ];
        if (els.length !== choices.length)
            return `the page has ${els.length} choices, the spec ${choices.length}`;
        choices.forEach((c, i) => {
            const el = els[i];
            el.style.left = c.left + "px";
            el.style.top = c.top + "px";
            el.style.width = c.width + "px";
            el.style.height = c.height + "px";
            el.querySelector("img").setAttribute(
                "src",
                encodeURIComponent(c.image),
            );
        });
        return "ok";
    }, spec.choices);
    if (count !== "ok") throw new Error(count);

    await typePrompt(page, spec.prompt);

    const toolbox = page.frame({ name: "toolbox" });
    // The toolbox is narrow enough that the radio's label runs off its right edge, so click the
    // radio itself.
    await toolbox
        .getByRole("radio", {
            name:
                spec.mode === "multiple" ? "One or more answers" : "One answer",
            exact: true,
        })
        .click();
    await waitFor(
        async () =>
            (await frame
                .locator(".bloom-page")
                .first()
                .getAttribute("data-choice-mode")) === spec.mode,
        "the page never took the answer mode",
        10000,
    );

    // Mark the right answers. In "One answer" mode marking one unmarks the others, so mark only the
    // right one there; in "One or more" each click toggles its own choice.
    const choices = frame.locator(".bloom-canvas-element.game-choice");
    for (let i = 0; i < spec.choices.length; i++) {
        const isRight = async () =>
            (await choices.nth(i).getAttribute("class")).includes(
                "game-choice-correct",
            );
        if ((await isRight()) === !!spec.choices[i].correct) continue;
        // The corner check shows only while the mouse is over the page.
        await choices.nth(i).hover({ force: true });
        // force: the comical canvas lies over the choices and takes the pointer; the click still lands at
        // the corner check, which is what the Game tool listens for.
        await choices.nth(i).click({ position: { x: 20, y: 20 }, force: true });
        await waitFor(
            async () => (await isRight()) === !!spec.choices[i].correct,
            `clicking choice ${i}'s corner check did not change whether it is right`,
            5000,
        );
    }
}

/** The right-answer state of each choice on the page being edited, in page order. */
export async function choiceStates(page) {
    return pageFrame(page).evaluate(() =>
        [...document.querySelectorAll(".bloom-canvas-element.game-choice")].map(
            (e) => ({
                correct: e.classList.contains("game-choice-correct"),
                image: decodeURIComponent(
                    e.querySelector("img").getAttribute("src"),
                ),
            }),
        ),
    );
}

/**
 * Click the middle of an element in the page frame with the real mouse, at the coordinates its
 * bounding box gives. On the Play tab Playwright's own locator.click() on a game button can fail
 * with "element is not visible" though the button shows (the page is zoomed), so play clicks go
 * through here.
 *
 * The button is held for kPressMs, as a person holds it. A click that arrives with no time between
 * down and up passes where a person's click fails: Chromium sends no click to an element that left
 * the document while the button was down, even if it came straight back.
 */
export const kPressMs = 120;
export async function clickCenter(page, locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await waitFor(
        async () => locator.boundingBox(),
        "the element to click has no box (it is not showing)",
        10000,
    );
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
        delay: kPressMs,
    });
}

/**
 * How many times the page being shown changed (its elements, attributes or text) in `ms` with
 * nobody touching it. On the Play tab of a finished game this must be 0 unless the game animates
 * by itself: Bloom takes a copy of the page for saving after every change, so a page that keeps
 * changing keeps Bloom copying it.
 */
export async function changesWhileIdle(page, ms = 3000) {
    return pageFrame(page).evaluate(
        (ms) =>
            new Promise((resolve) => {
                let changes = 0;
                const observer = new MutationObserver((records) => {
                    changes += records.length;
                });
                observer.observe(document.querySelector(".bloom-page"), {
                    childList: true,
                    subtree: true,
                    attributes: true,
                    characterData: true,
                });
                setTimeout(() => {
                    observer.disconnect();
                    resolve(changes);
                }, ms);
            }),
        ms,
    );
}

/**
 * On the Play tab, tap the choices at `indexes` (page order), tap Check, and return "correct" or
 * "wrong" from the class the game puts on the page (or its parent). Leaves the result showing;
 * call playTryAgain before the next round.
 */
export async function playRound(page, indexes) {
    const frame = pageFrame(page);
    const choices = frame.locator(".bloom-canvas-element.game-choice");
    for (const i of indexes) {
        await clickCenter(page, choices.nth(i));
        await waitFor(
            async () =>
                (await choices.nth(i).getAttribute("class")).includes(
                    "game-choice-selected",
                ),
            `tapping choice ${i} did not select it`,
            5000,
        );
    }
    await clickCenter(page, frame.locator(".check-button"));
    return waitFor(
        async () =>
            frame.evaluate(() => {
                const p = document.querySelector(".bloom-page");
                const has = (c) =>
                    p.classList.contains(c) ||
                    p.parentElement.classList.contains(c);
                if (has("drag-activity-correct")) return "correct";
                if (has("drag-activity-wrong")) return "wrong";
                return undefined;
            }),
        "Check showed neither the Correct nor the Wrong screen",
        10000,
    );
}

/** Tap Try Again (it shows only on the Wrong screen) and wait until no choice is selected and no
 * result shows. To leave the Correct screen, click the Start tab. */
export async function playTryAgain(page) {
    const frame = pageFrame(page);
    await clickCenter(page, frame.locator(".try-again-button"));
    await waitFor(
        async () =>
            frame.evaluate(() => {
                const p = document.querySelector(".bloom-page");
                const has = (c) =>
                    p.classList.contains(c) ||
                    p.parentElement.classList.contains(c);
                return (
                    !has("drag-activity-correct") &&
                    !has("drag-activity-wrong") &&
                    !document.querySelector(".game-choice-selected")
                );
            }),
        "Try Again did not reset the page",
        10000,
    );
}

/** The frame that shows the page being edited. */
export function pageFrame(page) {
    return page.frame({ name: "page" });
}

/** Ids of the pages in the book, in order, from pageList/pages. */
export async function pageIds(page) {
    const pages = JSON.parse(await api(page, "pageList/pages"));
    return (pages.pages ?? pages).map((p) => p.key ?? p.id);
}

/** Show a page in the Edit tab (this also saves the page being left) and wait until it shows. */
export async function goToPage(page, pageId) {
    // Already showing it: no jump, because jumping to the page being shown reloads it, and a
    // reloaded page returns to Play a moment later if it was on Play.
    if (
        (await pageFrame(page)
            ?.locator(`.bloom-page[id="${pageId}"]`)
            .count()) === 0
    ) {
        await waitFor(
            async () => {
                await api(page, "editView/jumpToPage", pageId);
                return true;
            },
            `jumpToPage ${pageId} kept failing`,
            30000,
        );
    }
    await waitFor(
        async () =>
            (await pageFrame(page)
                ?.locator(`.bloom-page[id="${pageId}"]`)
                .count()) > 0,
        `page ${pageId} never showed`,
    );
    // A game page is ready for the Game tool's tabs only once the tool has put it on a tab (it
    // adds a drag-activity-* class to the page's parent). A tab clicked before then is undone a
    // moment later: Play reverts, and a Correct/Wrong result vanishes.
    await waitFor(
        async () =>
            pageFrame(page).evaluate(() => {
                const p = document.querySelector(".bloom-page");
                // The pages that the Game tool puts on a tab (isCanvasGamePage in GameInfo.ts). A
                // widget page and the older choice and quiz pages also have a data-activity.
                const hasGameTabs =
                    p.getAttribute("data-tool-id") === "game" &&
                    /^(drag-|multiple-choice$)/.test(
                        p.getAttribute("data-activity") ?? "",
                    );
                return (
                    !hasGameTabs ||
                    /\bdrag-activity-/.test(p.parentElement.className)
                );
            }),
        `the Game tool never set up page ${pageId}`,
        30000,
    );
}

/**
 * Delete a page, as the page's Remove Page command does. Right after another page was deleted,
 * Bloom sometimes answers the delete and keeps the page (it was still loading the page it showed
 * next), so this repeats the delete until the page list no longer has the page.
 */
export async function deletePage(page, pageId) {
    for (let attempt = 0; attempt < 4; attempt++) {
        await goToPage(page, pageId);
        await api(page, "edit/pageControls/deletePage", "");
        const gone = await waitFor(
            async () => !(await pageIds(page)).includes(pageId),
            "",
            20000,
        ).catch(() => false);
        if (gone) return;
    }
    throw new Error(`page ${pageId} was not deleted`);
}

/** Ask Bloom to add a page. It answers 503 while it is still busy, above all in a new book: then nothing was added. */
async function postAddPage(page, request) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await api(page, "addPage", request, "application/json");
        } catch (e) {
            if (attempt === 5 || !/addPage: 503/.test(e.message)) throw e;
            await new Promise((r) => setTimeout(r, 2000));
        }
    }
}

/**
 * Add a page from the Games template after the page being edited, as the Add Page dialog does,
 * and return the new page's id.
 */
export async function addGamePage(page, templatePageId) {
    // An add that comes sooner after a jump to an ordinary page can be dropped with no message.
    await new Promise((r) => setTimeout(r, 2000));
    const before = new Set(await pageIds(page));
    await postAddPage(page, {
        templateBookPath: gamesTemplatePath,
        pageId: templatePageId,
        numberToAdd: 1,
        convertWholeBook: false,
        allowDataLoss: false,
        dataToolId: "game",
    });
    // A good add shows in the page list within a second. Bloom answers 200 even when it drops the
    // add (it did for the first add after jumpToPage to a freshly opened book), and a dropped add
    // has been seen to land a minute later, so never post again: wait for the page list.
    const added = await waitFor(
        async () => {
            const fresh = (await pageIds(page)).filter((id) => !before.has(id));
            return fresh.length ? fresh : undefined;
        },
        "Bloom did not add the page within 2 minutes. Check pageList/pages before adding again.",
        120000,
    );
    return added[0];
}

/**
 * Add an ordinary Canvas page of the Basic Book template after the page `afterId`, for closing words, teaching
 * or a menu, and return its id. Fill it with fillCanvasPage.
 */
export async function addCanvasPage(page, afterId) {
    await goToPage(page, afterId);
    // An add that comes sooner, after an ordinary page, can be dropped with no message.
    await new Promise((r) => setTimeout(r, 2000));
    const before = new Set(await pageIds(page));
    await postAddPage(page, {
        templateBookPath: path.join(
            repoRoot,
            "output/browser/templates/template books/Basic Book/Basic Book.html",
        ),
        pageId: "3d5adbdc-d42e-4b32-8032-04910cea0036",
        numberToAdd: 1,
        convertWholeBook: false,
        allowDataLoss: false,
        dataToolId: "",
    });
    return waitFor(
        async () => (await pageIds(page)).find((id) => !before.has(id)),
        "Bloom did not add the Canvas page",
        60000,
    );
}

/**
 * Runs in the frame of a Canvas page (frame.evaluate(fillCanvasPage, {...})): takes away what is on the canvas, and puts these items on it,
 * back to front. `background` is a picture for the whole canvas, if wanted. An item is { box: [left, top, width, height] }
 * for a page of 672 x 378, with `text` ("\n" starts a paragraph; <strong>, <em> and <u> mark words; a plain string in `language`, or one for each language),
 * `image` or `video` (file names in the book), and, if wanted:
 *   href        the id of the page that a tap on it goes to. Bloom draws such an item on a white card, unless it has
 *   plain       true: no card
 *   look        more CSS for its box, such as "background-color: white; border-radius: 8px;"
 *   style, color    for a text
 *   bubble      { tip: [x, y], color }: a speech bubble round the text, whose tail points at that place. It is about 1.3
 *               times as wide and 1.4 times as high as the box
 *   recording   { file, seconds } for a text of one paragraph, or one for each language, as in a list for buildPages.mjs.
 *               Call markRecordings(frame) afterwards
 * Wait 2.5 seconds before you leave the page, or Bloom drops the change.
 */
export function fillCanvasPage({ language, items, background }) {
    // The three marks that a text may have, and nothing else of HTML.
    const toHtml = (text) =>
        text
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replace(/&lt;(\/?(?:strong|em|u))&gt;/g, "<$1>");
    const canvas = document.querySelector(".bloom-canvas");
    canvas.classList.add("bloom-has-canvas-element");
    canvas
        .querySelectorAll(".bloom-canvas-element:not(.bloom-backgroundImage)")
        .forEach((e) => e.remove());
    // The canvas of an ordinary page is smaller than the page, by its margins. Without the size that the places
    // are for, Bloom moves everything the next time that it opens the page.
    const [width, height] = [canvas.offsetWidth, canvas.offsetHeight];
    canvas.setAttribute("data-imgsizebasedon", `${width},${height}`);
    const scale = width / 672;
    const back = canvas.querySelector(".bloom-backgroundImage");
    if (background) {
        const img = back.querySelector("img");
        img.setAttribute("src", encodeURIComponent(background));
        img.removeAttribute("style");
        Object.assign(back.style, {
            left: "0px",
            top: "0px",
            width: `${width}px`,
            height: `${height}px`,
        });
    }
    const make = (parent, className, tag = "div") => {
        const e = document.createElement(tag);
        if (className) e.className = className;
        parent.append(e);
        return e;
    };
    items.forEach((item, i) => {
        const [left, top, w, h] = item.box.map((n) => Math.round(n * scale));
        const place = `left: ${left}px; top: ${top}px; width: ${w}px; height: ${h}px;`;
        const element = make(
            canvas,
            `bloom-canvas-element bloom-noAutoHeight${item.href ? " bloom-canvas-button" : ""}`,
        );
        const look =
            place +
            (item.color ? ` color: ${item.color};` : "") +
            (item.plain
                ? " background-color: transparent; box-shadow: none;"
                : "") +
            (item.look ? ` ${item.look}` : "");
        element.setAttribute("style", look);
        const bubble = {
            version: "1.0",
            style: "none",
            tails: [],
            level: i + 2,
            backgroundColors: ["transparent"],
            shadowOffset: 0,
        };
        if (item.bubble) {
            const [tipX, tipY] = item.bubble.tip.map((n) => n * scale);
            bubble.style = "speech";
            bubble.backgroundColors = [item.bubble.color ?? "#ffffff"];
            bubble.tails = [
                {
                    tipX,
                    tipY,
                    midpointX: (tipX + left + w / 2) / 2,
                    midpointY: (tipY + top + h * 0.7) / 2,
                    autoCurve: true,
                },
            ];
        }
        element.setAttribute(
            "data-bubble",
            JSON.stringify(bubble).replaceAll('"', "`"),
        );
        if (item.href) element.setAttribute("data-href", `#${item.href}`);
        if (item.text) {
            const group = make(
                element,
                "bloom-translationGroup bloom-leadingElement",
            );
            group.setAttribute("data-default-languages", "V");
            const words =
                typeof item.text === "string"
                    ? { [language]: item.text }
                    : item.text;
            for (const [lang, text] of Object.entries(words)) {
                const shows =
                    lang === language
                        ? " bloom-visibility-code-on bloom-content1"
                        : "";
                const box = make(
                    group,
                    `bloom-editable ${item.style ?? "GameTextSmallCenter-style"}${shows}`,
                );
                box.lang = lang;
                box.setAttribute("contenteditable", "true");
                box.setAttribute(
                    "data-bubble-alternate",
                    `{\`lang\`:\`${lang}\`,\`style\`:\`${look}\`,\`tails\`:[]}`,
                );
                const sound = item.recording?.file
                    ? lang === language && item.recording
                    : item.recording?.[lang];
                if (sound)
                    box.setAttribute("data-build-sound", JSON.stringify(sound));
                for (const line of text.split("\n"))
                    make(box, "", "p").innerHTML = toHtml(line);
            }
        } else if (item.video) {
            const container = make(
                element,
                "bloom-videoContainer bloom-leadingElement",
            );
            const source = document.createElement("source");
            source.setAttribute(
                "src",
                `video/${encodeURIComponent(item.video)}`,
            );
            make(container, "", "video").append(source);
        } else {
            const container = make(
                element,
                "bloom-imageContainer bloom-leadingElement",
            );
            // Without this class, publishing makes the white of a drawing transparent.
            const img = make(container, "bloom-opaque", "img");
            img.setAttribute("src", encodeURIComponent(item.image));
            img.alt = "";
        }
    });
}

/** Click into the game page's header box (a translation group) and type `text`, as an author does. */
export async function typePrompt(page, text) {
    const header = pageFrame(page)
        .locator(".bloom-canvas-element.bloom-passive-element .bloom-editable")
        .filter({ visible: true })
        .first();
    await typeIntoBox(page, header, text);
}

/**
 * Click into a text box (a `.bloom-editable` locator in the page frame), replace its text with
 * `text` by typing, as an author or translator does, and wait until the box says it.
 */
export async function typeIntoBox(page, box, text) {
    // While another canvas element is selected, the first click only selects the box's
    // element and the typing goes nowhere, so click until the box itself has the focus.
    // The selected element's handles cover the middle of its neighbours: its rotate handle sits
    // over the box right above it, so click a point of the box that nothing covers. Its context
    // controls (Duplicate among them) sit over the box right under it and show only once the mouse
    // is there, so type such boxes from the bottom up, or the click copies the selected element.
    const freePoint = () =>
        box.evaluate((e) => {
            const r = e.getBoundingClientRect();
            for (const fx of [0.5, 0.15, 0.85])
                for (const fy of [0.5, 0.8, 0.2]) {
                    const x = r.left + r.width * fx;
                    const y = r.top + r.height * fy;
                    if (e.contains(e.ownerDocument.elementFromPoint(x, y)))
                        return { x: r.width * fx, y: r.height * fy };
                }
            return { x: r.width / 2, y: r.height / 2 };
        });
    await waitFor(
        async () => {
            await box.scrollIntoViewIfNeeded();
            await box.click({ force: true, position: await freePoint() });
            return box.evaluate((e) => e.ownerDocument.activeElement === e);
        },
        "the text box never took the focus",
        10000,
    );
    await page.keyboard.press("Control+A");
    // A "\n" types Enter, which starts a new paragraph; textContent runs the paragraphs together.
    await page.keyboard.type(text);
    await waitFor(
        async () =>
            (await box.textContent()).trim() === text.replace(/\n/g, ""),
        `the text box does not say "${text}"`,
        5000,
    );
}

/** Set the editor's zoom (percent, as the zoom control beside the page shows it); returns the old
 * zoom. A whole A5 portrait page fits a 1080-pixel-high window at about 110. */
export async function setZoom(page, zoom) {
    const old = JSON.parse(await api(page, "workspace/zoom")).zoom;
    await api(page, "workspace/zoom", { zoom }, "application/json");
    return old;
}

/**
 * Drop an item from the Game tool's palette onto the page's canvas, as an author drags it there.
 * `nth` picks among the palette's visible items with that test id, in toolbox order. On the Start
 * tab of a drag game the palette has two "palette-image" items: nth 0, under "Objects to drag",
 * makes a draggable picture with its own target; nth 1, lower down, makes a plain picture. In the
 * same way "palette-none" is a word to drag (nth 0) and plain text (nth 1), and "palette-video" a video to
 * drag and one that stays. On other kinds of page, and on the Correct and Wrong tabs, there is one of each.
 * `at` is the drop point as fractions of the canvas. The drag is dispatched as HTML5 drag events,
 * as BloomE2E's dispatchPaletteDrag does (a real mouse drag cannot cross from the toolbox frame).
 */
export async function dropPaletteItem(page, testId, nth, at) {
    const failure = await page.evaluate(
        ({ testId, nth, at, panel }) => {
            const docOf = (name, from = document) => {
                for (const f of from.querySelectorAll("iframe")) {
                    const d = f.contentDocument;
                    if (!d) continue;
                    if (f.name === name || f.id === name) return d;
                    const deeper = docOf(name, d);
                    if (deeper) return deeper;
                }
            };
            const tb = docOf("toolbox");
            const pg = docOf("page");
            const source = [
                ...tb.querySelectorAll(`${panel} [data-testid="${testId}"]`),
            ].filter((e) => e.getClientRects().length > 0)[nth];
            if (!source)
                return `the Game tool's palette has no visible ${testId} number ${nth}`;
            const target = pg.querySelector(".bloom-page .bloom-canvas");
            const transfer = new DataTransfer();
            const fire = (el, type, x, y) =>
                el.dispatchEvent(
                    new el.ownerDocument.defaultView.DragEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                        dataTransfer: transfer,
                        clientX: x,
                        clientY: y,
                    }),
                );
            const s = source.getBoundingClientRect();
            fire(
                source,
                "dragstart",
                s.left + s.width / 2,
                s.top + s.height / 2,
            );
            // elementsFromPoint finds nothing off screen, so bring the drop point into view.
            const win = pg.defaultView;
            let r = target.getBoundingClientRect();
            const wantY = r.top + r.height * at.y;
            if (wantY < 0 || wantY >= win.innerHeight) {
                win.scrollBy(0, wantY - win.innerHeight / 2);
                r = target.getBoundingClientRect();
            }
            const x = r.left + r.width * at.x;
            const y = r.top + r.height * at.y;
            fire(target, "dragover", x, y);
            fire(target, "drop", x, y);
            fire(source, "dragend", x, y);
            return "";
        },
        { testId, nth, at, panel: gameToolPanel },
    );
    if (failure) throw new Error(failure);
}

/**
 * Drop an item from the palette, as dropPaletteItem does, and give the canvas element that it adds these
 * attributes. Returns when the element is there. (Bloom does not always add it last.)
 */
export async function addItem(page, testId, nth, at, attributes) {
    const frame = pageFrame(page);
    await frame.evaluate(() => {
        window.knownElements = new Set(
            document.querySelectorAll(".bloom-canvas-element"),
        );
    });
    await dropPaletteItem(page, testId, nth, at);
    await waitFor(
        () =>
            frame.evaluate((attributes) => {
                const added = [
                    ...document.querySelectorAll(".bloom-canvas-element"),
                ].find((e) => !window.knownElements.has(e));
                for (const [name, value] of Object.entries(attributes))
                    added?.setAttribute(name, value);
                return !!added;
            }, attributes),
        `the palette's ${testId} number ${nth} added nothing`,
        15000,
    );
}

/**
 * Add an item with data-game-role="role", by which later steps and a game's script find it. Does
 * nothing when the page already has that role, so that a build can be run again. Returns a locator of
 * the element.
 */
export async function addItemWithRole(page, role, testId, nth, at) {
    const item = pageFrame(page).locator(`[data-game-role="${role}"]`);
    if (!(await item.count()))
        await addItem(page, testId, nth, at, { "data-game-role": role });
    return item;
}

/** The books of the collection that is open: { id, folderPath, ... } of each. It fails while Bloom loads them. */
export async function booksOfCollection(page) {
    const name = await api(
        page,
        "collections/getCurrentEditableCollectionName",
    );
    const { id } = JSON.parse(await api(page, "collections/list")).find(
        (c) => c.name === name,
    );
    return JSON.parse(
        await api(
            page,
            `collections/books?collection-id=${encodeURIComponent(id)}`,
        ),
    );
}

/** The folder of a book of the open collection, by its bookInstanceId. Bloom renames it after its title. */
export async function findBookFolder(page, bookId) {
    const book = (await booksOfCollection(page)).find((b) => b.id === bookId);
    if (!book) throw new Error(`the collection has no book ${bookId}`);
    return book.folderPath;
}

/**
 * Put text in the visible language of a canvas element (a locator of it), without typing. "\n" starts a
 * paragraph; `boldFirst` makes the first one bold. `style`, such as "GameTextSmallCenter-style",
 * replaces the Game... style of the element's text boxes in every language. Bloom saves it as it saves
 * typed text, and it can be repeated, which typing over bold text cannot.
 */
export async function setText(item, text, { boldFirst = false, style } = {}) {
    await item.evaluate(
        (e, { text, boldFirst, style }) => {
            const doc = e.ownerDocument;
            const box = e.querySelector(
                ".bloom-editable.bloom-visibility-code-on",
            );
            box.replaceChildren(
                ...text.split("\n").map((words, i) => {
                    const p = doc.createElement("p");
                    const holder =
                        boldFirst && i === 0
                            ? p.appendChild(doc.createElement("strong"))
                            : p;
                    holder.textContent = words;
                    return p;
                }),
            );
            if (!style) return;
            for (const editable of e.querySelectorAll(".bloom-editable")) {
                for (const c of [...editable.classList])
                    if (/^Game.*-style$/.test(c)) editable.classList.remove(c);
                editable.classList.add(style);
            }
        },
        { text, boldFirst, style },
    );
}

/**
 * On the page being edited, give each canvas element's text box of language `to` the words, style and
 * place of its box of language `from`, making the box when there is none. It replaces words that are
 * already there. Use it when a reader of `to` would otherwise see an empty page, and report it,
 * because Bloom then takes those boxes for translated.
 */
export async function copyTextToLanguage(page, from, to) {
    await pageFrame(page).evaluate(
        ({ from, to }) => {
            const boxes = document.querySelectorAll(
                `.bloom-canvas-element .bloom-editable[lang="${from}"]`,
            );
            for (const source of boxes) {
                if (!source.textContent.trim()) continue;
                let copy = source.parentElement.querySelector(
                    `:scope > .bloom-editable[lang="${to}"]`,
                );
                if (!copy) {
                    copy = document.createElement("div");
                    copy.className = "bloom-editable";
                    copy.lang = to;
                    copy.setAttribute("contenteditable", "true");
                    source.after(copy);
                }
                const isStyle = (c) => c.endsWith("-style");
                copy.classList.remove(...[...copy.classList].filter(isStyle));
                copy.classList.add(...[...source.classList].filter(isStyle));
                copy.innerHTML = source.innerHTML;
                const place = source.getAttribute("data-bubble-alternate");
                if (place)
                    copy.setAttribute(
                        "data-bubble-alternate",
                        place.replace(`\`${from}\``, `\`${to}\``),
                    );
                else copy.removeAttribute("data-bubble-alternate");
            }
        },
        { from, to },
    );
}

/**
 * Center a target on a gap in a sentence, where the gap is a run of no-break spaces (U+00A0), three
 * or more. `sentence` is a locator of the sentence's canvas element, `gap` counts its gaps from 0,
 * `id` is the target's data-target-of, and the target gets the size `width` x `height`.
 */
export async function putTargetOnGap(sentence, gap, id, width, height) {
    await sentence.evaluate(
        (e, { gap, id, width, height }) => {
            const doc = e.ownerDocument;
            const walker = doc.createTreeWalker(
                e.querySelector(".bloom-visibility-code-on"),
                NodeFilter.SHOW_TEXT,
            );
            const gaps = [];
            while (walker.nextNode())
                for (const m of walker.currentNode.data.matchAll(
                    /\u00a0{3,}/g,
                )) {
                    const range = doc.createRange();
                    range.setStart(walker.currentNode, m.index);
                    range.setEnd(walker.currentNode, m.index + m[0].length);
                    gaps.push(range.getBoundingClientRect());
                }
            const at = gaps[gap];
            const target = doc.querySelector(`[data-target-of="${id}"]`);
            if (!at || !target)
                throw new Error(`no gap ${gap}, or no target of ${id}`);
            // The editor zooms the page, so turn screen pixels into the page's own.
            const canvas = e.closest(".bloom-canvas");
            const area = canvas.getBoundingClientRect();
            const zoom = area.width / canvas.offsetWidth;
            Object.assign(target.style, {
                left: `${(at.x + at.width / 2 - area.x) / zoom - width / 2}px`,
                top: `${(at.y + at.height / 2 - area.y) / zoom - height / 2}px`,
                width: `${width}px`,
                height: `${height}px`,
            });
        },
        { gap, id, width, height },
    );
}

/**
 * Mark a text box (a `.bloom-editable` locator of one paragraph, already holding its text) as
 * recorded "By Whole Text Box" with audio/<id>.mp3 of the book, which is `seconds` long. Start the
 * id with a letter. Copy the file into the book first: Bloom deletes sounds that nothing names.
 */
export async function setRecording(box, id, seconds) {
    const text = (await box.textContent()).trim();
    await box.evaluate(
        (e, { id, seconds, md5, text }) => {
            e.id = id;
            e.classList.add("audio-sentence", "bloom-postAudioSplit");
            e.setAttribute("data-audiorecordingmode", "TextBox");
            e.setAttribute("data-duration", String(seconds));
            e.setAttribute("data-audiorecordingendtimes", String(seconds));
            e.setAttribute("recordingmd5", md5);
            const segment = e.ownerDocument.createElement("span");
            segment.className = "bloom-highlightSegment";
            segment.textContent = text;
            e.querySelector("p").replaceChildren(segment);
        },
        {
            id,
            seconds,
            text,
            md5: createHash("md5").update(text).digest("hex"),
        },
    );
}

/** Mark every text that arrangePage or fillCanvasPage gave a recording, on the page that `frame` (or a Playwright page) shows. */
export async function markRecordings(frame) {
    const next = frame.locator("[data-build-sound]").first();
    while (await next.count()) {
        const { file, seconds } = JSON.parse(
            await next.getAttribute("data-build-sound"),
        );
        // By its id, because `next` is another box as soon as this one's mark is gone.
        const id = path.parse(file).name;
        await setRecording(next, id, seconds);
        await frame
            .locator(`[id="${id}"]`)
            .evaluate((e) => e.removeAttribute("data-build-sound"));
    }
}

/** Selector for the plain pictures on a game page: image canvas elements that are not draggable,
 * not the background, and not shown only on the Correct or Wrong tab. */
const plainPictureSelector =
    ".bloom-canvas-element:not(.bloom-backgroundImage):not([data-draggable-id])" +
    ":not(.drag-item-correct):not(.drag-item-wrong):has(> .bloom-imageContainer)";

/**
 * Fill in a Drag Images to Targets page that Bloom added from the template, as an author would:
 * type the prompt, drag in more draggable pictures and plain pictures from the Game tool's palette
 * until the page has as many as the spec, choose each one's picture, and place and size everything.
 *
 * spec = { pageId, prompt,
 *   pictures: [{ image, left, top, width, height, crop?: { x, y, w, h } }],
 *   pieces:   [{ image, left, top, width, height, targetLeft, targetTop, crop? }],
 *   results?: { correct: [{ left, top, width, height }], wrong: [...] },
 *   wrongText?: { text, left, top, width, height } }
 * pictures are plain (not draggable); pieces are the draggables, each with the target it belongs
 * on. crop is the part of the picture to show, as fractions of its width and height; it is stored
 * the way the crop handles store it (see setPicture). results moves the template's Correct and
 * Wrong items (a rectangle and a GIF each, in page order) to the given boxes. Bloom sets the
 * header box's height to fit its text, so leave room under it for a second line.
 * wrongText adds a text box on the Wrong tab (tagged data-game-role="wrong-line", in the Game
 * tool's smaller text style) and types the line for the player into it.
 * Positions and sizes are in the page's own CSS pixels.
 */
export async function fillDragPage(page, spec) {
    await goToPage(page, spec.pageId);
    await showGameTool(page);
    await gameTab(page, "Start");
    const frame = pageFrame(page);
    const count = (sel) => frame.locator(sel).count();

    // More draggables and plain pictures from the palette, dropped on the empty middle of the page.
    for (
        let n = await count("[data-draggable-id]");
        n < spec.pieces.length;
        n++
    ) {
        await dropPaletteItem(page, "palette-image", 0, { x: 0.5, y: 0.85 });
        await waitFor(
            async () => (await count("[data-draggable-id]")) > n,
            "no draggable was added",
            15000,
        );
    }
    for (
        let n = await count(plainPictureSelector);
        n < spec.pictures.length;
        n++
    ) {
        await dropPaletteItem(page, "palette-image", 1, {
            x: 0.3 + 0.1 * n,
            y: 0.85,
        });
        await waitFor(
            async () => (await count(plainPictureSelector)) > n,
            "no picture was added",
            15000,
        );
    }
    if ((await count("[data-draggable-id]")) !== spec.pieces.length)
        throw new Error(
            "the page has more draggables than the spec has pieces",
        );
    if ((await count(plainPictureSelector)) !== spec.pictures.length)
        throw new Error(
            "the page has more plain pictures than the spec has pictures",
        );

    for (const [i, p] of spec.pictures.entries())
        await setPicture(page, frame.locator(plainPictureSelector).nth(i), p);
    for (const [i, p] of spec.pieces.entries()) {
        const el = frame.locator("[data-draggable-id]").nth(i);
        // Selected, the Game tool copies the piece's picture into its target as it changes.
        await el.click({ force: true });
        await setPicture(page, el, p);
        await el.evaluate((d, p) => {
            const t = d.ownerDocument.querySelector(
                `[data-target-of="${d.getAttribute("data-draggable-id")}"]`,
            );
            Object.assign(t.style, {
                left: p.targetLeft + "px",
                top: p.targetTop + "px",
                width: p.width + "px",
                height: p.height + "px",
            });
        }, p);
    }
    if (spec.results)
        await frame.evaluate((results) => {
            // The template's rectangle and GIF; not the Wrong tab's line, which a fill adds.
            for (const kind of ["correct", "wrong"])
                [
                    ...document.querySelectorAll(
                        `.bloom-canvas-element.drag-item-${kind}:not([data-game-role])`,
                    ),
                ].forEach((el, i) => {
                    const b = results[kind][i];
                    Object.assign(el.style, {
                        left: b.left + "px",
                        top: b.top + "px",
                        width: b.width + "px",
                        height: b.height + "px",
                    });
                });
        }, spec.results);
    if (spec.wrongText) {
        const w = spec.wrongText;
        await gameTab(page, "Wrong");
        if ((await count('[data-game-role="wrong-line"]')) === 0) {
            await frame.evaluate(
                () =>
                    (window.knownElements = new Set(
                        document.querySelectorAll(".bloom-canvas-element"),
                    )),
            );
            await dropPaletteItem(page, "palette-none", 0, { x: 0.5, y: 0.5 });
            await waitFor(
                () =>
                    frame.evaluate(() =>
                        [
                            ...document.querySelectorAll(
                                ".bloom-canvas-element",
                            ),
                        ].some((e) => !window.knownElements.has(e)),
                    ),
                "the Wrong tab's text box was not added",
                15000,
            );
            await frame.evaluate(() =>
                [...document.querySelectorAll(".bloom-canvas-element")]
                    .find((e) => !window.knownElements.has(e))
                    .setAttribute("data-game-role", "wrong-line"),
            );
        }
        await frame
            .locator('[data-game-role="wrong-line"]')
            .evaluate((e, w) => {
                // The smaller of the Game tool's text styles, as the Format dialog would set it.
                e.querySelectorAll(".GameTextMediumCenter-style").forEach(
                    (ed) =>
                        ed.classList.replace(
                            "GameTextMediumCenter-style",
                            "GameTextSmallCenter-style",
                        ),
                );
                Object.assign(e.style, {
                    left: w.left + "px",
                    top: w.top + "px",
                    width: w.width + "px",
                    height: w.height + "px",
                });
            }, w);
        await typeIntoBox(
            page,
            frame
                .locator('[data-game-role="wrong-line"] .bloom-editable')
                .filter({ visible: true })
                .first(),
            w.text,
        );
        await gameTab(page, "Start");
    }
    await typePrompt(page, spec.prompt);
    // Bloom drops an edit made less than about two seconds before the page is left.
    await new Promise((r) => setTimeout(r, 2500));
}

/**
 * Give an image canvas element its picture, box and crop. Bloom stores a crop made with the crop
 * handles as the element's box (the part showing) plus the img's inline style: its width (the
 * whole picture's width at this scale) and, when the top or left is cropped, a negative top/left.
 * The bloom-imageContainer clips the rest. Uncropped, the img has no style and fits the box.
 */
export async function setPicture(page, el, p) {
    await el.evaluate((e, p) => {
        Object.assign(e.style, {
            left: p.left + "px",
            top: p.top + "px",
            width: p.width + "px",
            height: p.height + "px",
        });
        const img = e.querySelector(".bloom-imageContainer img");
        img.setAttribute("src", encodeURIComponent(p.image));
        img.removeAttribute("style");
        if (p.crop) {
            const w = p.width / p.crop.w;
            img.style.width = `${w}px`;
            img.style.left = `${-p.crop.x * w}px`;
            // The pictures' height follows from the width; crop.y is a fraction of the height.
            img.style.top = `${-p.crop.y * (p.height / p.crop.h)}px`;
        }
    }, p);
}

/**
 * On the Play tab of a drag game, drag each draggable (page order) with the real mouse onto the
 * target given by `targetOf[i]`, the data-draggable-id whose target piece i goes to, then tap
 * Check and return "correct" or "wrong". Leaves the result showing.
 */
export async function playDragRound(page, targetOf) {
    const frame = pageFrame(page);
    // Every piece and target must be on screen for the mouse to reach it.
    await frame.evaluate(() => window.scrollTo(0, 0));
    const pieces = frame.locator("[data-draggable-id]");
    for (const [i, id] of targetOf.entries()) {
        const from = await pieces.nth(i).boundingBox();
        const to = await frame
            .locator(`[data-target-of="${id}"]`)
            .boundingBox();
        await page.mouse.move(
            from.x + from.width / 2,
            from.y + from.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
            steps: 10,
        });
        await page.mouse.up();
        await waitFor(
            async () => {
                // The target's dashed border makes its box a few pixels bigger, so compare centres.
                const b = await pieces.nth(i).boundingBox();
                const dx = b.x + b.width / 2 - (to.x + to.width / 2);
                const dy = b.y + b.height / 2 - (to.y + to.height / 2);
                return Math.hypot(dx, dy) < 8;
            },
            `piece ${i} did not settle on target ${id}`,
            5000,
        );
    }
    await clickCenter(page, frame.locator(".check-button"));
    return waitFor(
        async () =>
            frame.evaluate(() => {
                const p = document.querySelector(".bloom-page");
                const has = (c) =>
                    p.classList.contains(c) ||
                    p.parentElement.classList.contains(c);
                if (has("drag-activity-correct")) return "correct";
                if (has("drag-activity-wrong")) return "wrong";
                return undefined;
            }),
        "Check showed neither the Correct nor the Wrong screen",
        10000,
    );
}

/** The data-draggable-id of each draggable on the page being edited, in page order. */
export async function draggableIds(page) {
    return pageFrame(page)
        .locator("[data-draggable-id]")
        .evaluateAll((els) =>
            els.map((e) => e.getAttribute("data-draggable-id")),
        );
}
