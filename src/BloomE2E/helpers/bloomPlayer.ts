// Drive and read Bloom Player as the BloomPUB preview shows it: move between its pages, click the
// answers of a choice activity, hear which sound it plays, and follow its narration.
//
// The preview is Bloom Player itself, running in a frame of the Publish tab (showBloomPubPreview in
// helpers/publish.ts returns that frame), so what a test sees here is what a reader sees in Bloom
// Reader. Bloom Player keeps the pages beside the one showing in the document as well, so every
// reader here works on the active slide only.
//
// Bloom Player's code is in the bloom-player repository. The choice activities are
// src/activities/domActivities/SimpleDomChoice.ts there, and their sounds are played by
// playCorrectOrWrongSound in src/shared/dragActivityRuntime.ts.

import * as Path from "node:path";
import {
    expect,
    type Frame,
    type FrameLocator,
    type Locator,
    type Page,
    type Route,
} from "@playwright/test";
import { getPages } from "./bookMaking";
import type { IRect } from "./geometry";
import { slowed } from "../fixtures/slowMode";

/** The page Bloom Player is showing. */
export function activePreviewPage(player: Frame): Locator {
    return player.locator(".swiper-slide-active .bloom-page");
}

/** The id of the page Bloom Player is showing, which is the id the page has in the book. */
export async function getActivePreviewPageId(player: Frame): Promise<string> {
    const shown = activePreviewPage(player);
    await expect(shown, "Bloom Player is not showing a page.").toHaveCount(1, {
        timeout: slowed(30000),
    });
    return (await shown.getAttribute("id")) ?? "";
}

/**
 * Move Bloom Player to the page with this id by clicking its Next and Previous arrows, the way a
 * reader does, and return once it is showing that page and has stopped sliding.
 *
 * Bloom Player puts only the page showing and its two neighbours in the document (the rest are
 * empty slides until the reader comes near them), so which way to go is worked out from the
 * order of the book's pages in Bloom (getPages), which is the order Bloom Player shows them in.
 *
 * Every click must turn the page: one that does not fails the test.
 */
export async function goToPreviewPage(
    page: Page,
    player: Frame,
    pageId: string,
): Promise<void> {
    const order = (await getPages(page)).map((p) => p.id);
    const target = order.indexOf(pageId);
    if (target < 0)
        throw new Error(
            `The book has no page "${pageId}". Its pages are: ${order.join(", ")}.`,
        );
    await waitForPreviewToSettle(player);
    // One turn for each page of the book is enough to reach any page from any other.
    for (let turns = 0; turns <= order.length; turns++) {
        await dismissBigPlayButton(player);
        const shown = await getActivePreviewPageId(player);
        if (shown === pageId) {
            // Playwright scrolls what it clicks into view. While the page still slides in, that
            // scrolls the player itself, and leaves the page cut off at one side.
            await waitForPreviewTurnToFinish(player);
            return;
        }
        const forward = order.indexOf(shown) < target;
        await player
            .locator(forward ? ".swiper-button-next" : ".swiper-button-prev")
            .click();
        await expect
            .poll(() => getActivePreviewPageId(player), {
                timeout: slowed(30000),
                message: `Bloom Player's ${forward ? "Next" : "Previous"} arrow did not turn the page.`,
            })
            .not.toBe(shown);
    }
    throw new Error(
        `Bloom Player never reached page "${pageId}"; it is showing "${await getActivePreviewPageId(player)}".`,
    );
}

/**
 * Move Bloom Player forward, by clicking its Next arrow the way a reader does, until it shows the
 * front or back matter page that the pack calls `xmatterPage` (its data-xmatter-page, e.g.
 * "frontCover", "titlePage", "credits"), and return once it is showing it.
 *
 * The BloomPUB swaps the book's front and back matter for the Device pack's, whose pages have ids
 * of their own, so goToPreviewPage, which goes by the ids the book has in Bloom, cannot find them;
 * the Device pack keeps each page's data-xmatter-page. Fails when the last page comes first.
 */
export async function goToPreviewXmatterPage(
    player: Frame,
    xmatterPage: string,
): Promise<void> {
    await waitForPreviewToSettle(player);
    const seen: string[] = [];
    for (;;) {
        await dismissBigPlayButton(player);
        await expect(
            activePreviewPage(player),
            "Bloom Player is not showing a page.",
        ).toHaveCount(1, { timeout: slowed(30000) });
        const shown =
            (await activePreviewPage(player).getAttribute(
                "data-xmatter-page",
            )) ?? "(content page)";
        if (shown === xmatterPage) return;
        seen.push(shown);
        if (await isPreviewOnLastPage(player))
            throw new Error(
                `Bloom Player reached its last page without showing a "${xmatterPage}" page. Going forward it showed: ${seen.join(", ")}.`,
            );
        await turnPreviewPage(player, "next");
    }
}

/**
 * Wait until Bloom Player's page turn has stopped sliding. A second turn asked for while the
 * first is still sliding lands on a slide that Bloom Player never fills in (BL-17188), and Bloom
 * Player finishes a page (a text box gets its scroll bar then) only once it is the one showing.
 * Swiper keeps its instance on its container element and says there whether it is animating.
 */
export async function waitForPreviewTurnToFinish(player: Frame): Promise<void> {
    await expect
        .poll(
            () =>
                player.evaluate(
                    () =>
                        (
                            document.querySelector(".swiper-container") as
                                | (Element & {
                                      swiper?: { animating: boolean };
                                  })
                                | null
                        )?.swiper?.animating === false,
                ),
            {
                timeout: slowed(30000),
                message:
                    "The BloomPUB preview's page turn never finished sliding.",
            },
        )
        .toBe(true);
}

/**
 * Whether Bloom Player is showing the last page of the book, where Swiper disables its Next arrow.
 * The preview leaves out pages with nothing on them, such as an empty back cover, so this can be a
 * page that is not last in Bloom.
 */
export async function isPreviewOnLastPage(player: Frame): Promise<boolean> {
    return player
        .locator(".swiper-button-next")
        .first()
        .evaluate((button) =>
            button.classList.contains("swiper-button-disabled"),
        );
}

/**
 * The link on the page Bloom Player is showing that goes to `address`: a hyperlink in the text
 * (href), or a navigation button or a book grid's book button (data-href). Bloom Player follows
 * both kinds alike (handlePageClick in its bloom-player.tsx).
 */
export function previewLink(player: Frame, address: string): Locator {
    return activePreviewPage(player).locator(
        `[href="${address}"], [data-href="${address}"]`,
    );
}

/**
 * Click `link` on the page Bloom Player is showing, as a reader taps it, and return the id of the
 * page that Bloom Player then shows, once it has moved there and stopped sliding. A link to
 * another book makes Bloom Player open that book in the same frame, so the id can be a page of
 * another book. Fails when the click takes Bloom Player nowhere.
 */
export async function followPreviewLink(
    player: Frame,
    link: Locator,
): Promise<string> {
    const before = await getActivePreviewPageId(player);
    await link.click();
    await expect
        .poll(() => getActivePreviewPageId(player), {
            timeout: slowed(60000),
            message: `Clicking the link on page "${before}" did not take Bloom Player to another page.`,
        })
        .not.toBe(before);
    await waitForPreviewTurnToFinish(player);
    return getActivePreviewPageId(player);
}

/**
 * Click the link to the web address `address` on the page Bloom Player is showing, as a reader
 * taps it, and return the address that the window it opened went to. Bloom Player opens such a
 * link with window.open, and Bloom's WebView2 shows it in a window of its own, which Playwright
 * sees as a popup of `page`. The website is never reached: while the link is followed, a request
 * for `address` gets a stand-in page, and the window is closed afterwards. Fails when the click
 * opens no window, when the window never asks for `address`, or when Bloom Player leaves its page.
 */
export async function followPreviewWebLink(
    page: Page,
    player: Frame,
    address: string,
): Promise<string> {
    const before = await getActivePreviewPageId(player);
    const context = page.context();
    const asked: string[] = [];
    const standIn = async (route: Route) => {
        asked.push(route.request().url());
        await route.fulfill({
            contentType: "text/html",
            body: "<html><body>A stand-in for the website</body></html>",
        });
    };
    await context.route(address, standIn);
    try {
        const [popup] = await Promise.all([
            page.waitForEvent("popup", { timeout: slowed(30000) }),
            previewLink(player, address).click(),
        ]);
        await expect
            .poll(() => popup.url(), {
                timeout: slowed(15000),
                message: `The window that the link to ${address} opened never went to a web address.`,
            })
            .toMatch(/^https?:/);
        const opened = popup.url();
        await popup.close();
        expect(
            asked,
            `The window that the link opened should have asked for ${address}.`,
        ).toContain(address);
        expect(
            await getActivePreviewPageId(player),
            "A link to a web address should leave Bloom Player on its page.",
        ).toBe(before);
        return opened;
    } finally {
        await context.unroute(address, standIn);
    }
}

/**
 * Click Bloom Player's Next or Previous arrow once, as a reader does, and return once the page
 * has turned and stopped sliding. Fails when the click does not turn the page.
 */
export async function turnPreviewPage(
    player: Frame,
    direction: "next" | "previous",
): Promise<void> {
    const before = await getActivePreviewPageId(player);
    await player
        .locator(
            direction === "next"
                ? ".swiper-button-next"
                : ".swiper-button-prev",
        )
        .first()
        .click();
    await expect
        .poll(() => getActivePreviewPageId(player), {
            timeout: slowed(30000),
            message: `Bloom Player's ${direction} arrow did not turn the page.`,
        })
        .not.toBe(before);
    await waitForPreviewTurnToFinish(player);
}

/**
 * Whether Bloom Player offers its Previous and Next arrows to the reader: an arrow counts as there
 * when the browser lays it out and does not hide it with visibility: hidden (checkVisibility), not
 * merely when it is in the document. A page whose player options say hideNavigation, such as a
 * Captive Widget Page, has Bloom Player take both away.
 */
export async function getPreviewArrowsShown(
    player: Frame,
): Promise<{ previous: boolean; next: boolean }> {
    const shown = async (selector: string) => {
        const arrows = player.locator(selector);
        await expect(
            arrows.first(),
            `Bloom Player has no "${selector}" arrow in its document at all.`,
        ).toBeAttached({ timeout: slowed(30000) });
        // display: none and visibility: hidden both leave the reader nothing to see, tap or reach
        // with the Tab key. An arrow at opacity 0 still takes taps and focus, so it still lets the
        // reader leave the page, and counts as there.
        return arrows.evaluateAll((elements) =>
            elements.some((e) =>
                e.checkVisibility({ visibilityProperty: true }),
            ),
        );
    };
    return {
        previous: await shown(".swiper-button-prev"),
        next: await shown(".swiper-button-next"),
    };
}

/**
 * The document of the HTML5 widget on the page Bloom Player is showing, which must hold exactly
 * one widget.
 */
export async function getPreviewWidgetFrame(
    player: Frame,
): Promise<FrameLocator> {
    const frameElement = activePreviewPage(player).locator(
        ".bloom-widgetContainer iframe",
    );
    await expect(
        frameElement,
        "The page Bloom Player is showing should hold one widget frame.",
    ).toHaveCount(1, { timeout: slowed(30000) });
    return frameElement.contentFrame();
}

/**
 * What Bloom Player's Play/Pause button shows the reader for the page it is showing: "pause" while
 * its sound plays, "play" while it is paused, and "none" when the reader sees no icon there. The
 * control bar keeps the button in place on every page, but draws its icon only when the page has
 * narration, music or video (showPlayPause in bloom-player-controls.tsx, in the bloom-player
 * repository). An icon that is drawn but hidden, by the control bar or by the icon's own style,
 * shows the reader nothing, so it counts as "none". The icon is told by the title it carries, so
 * this expects Bloom Player's UI in English.
 */
export async function getPreviewPlayPauseButton(
    player: Frame,
): Promise<"pause" | "play" | "none"> {
    const button = player.locator('[aria-label="PlayPause"]');
    await expect(
        button,
        "Bloom Player's control bar should have one Play/Pause button.",
    ).toHaveCount(1, { timeout: slowed(30000) });
    const icons = button.locator("svg");
    if ((await icons.count()) === 0) return "none";
    const shown = await icons.first().evaluate(
        (icon) =>
            icon.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
            }) && icon.getBoundingClientRect().width > 0,
    );
    if (!shown) return "none";
    const title = (await icons.locator("title").textContent())?.trim();
    return title === "Pause" ? "pause" : "play";
}

/**
 * Click Bloom Player's Play/Pause button in its control bar, as a reader does to pause the page's
 * sound or to start it again. The caller waits for whatever the click should change.
 */
export async function clickPreviewPlayPause(player: Frame): Promise<void> {
    await player.locator('[aria-label="PlayPause"]').click();
}

/**
 * Wait until Bloom Player has settled on the first page of a book it has just loaded. Until then
 * it holds the book on that page, so a click on an arrow is undone (startingUpSwiper in
 * bloom-player-core). When it lets go, it makes the arrows reachable with the Tab key by giving
 * them a tabindex, in the same step; that is the only thing in the document that says so.
 */
export async function waitForPreviewToSettle(player: Frame): Promise<void> {
    await expect(
        player.locator(".swiper-button-next[tabindex]").first(),
        "Bloom Player never finished settling on the first page of the book.",
    ).toBeAttached({ timeout: slowed(30000) });
}

/**
 * When the browser will not let Bloom Player start sound by itself, it covers the page with a big
 * Play button, and a reader's first act is to tap it. Tap it if it is there.
 */
async function dismissBigPlayButton(player: Frame): Promise<void> {
    const bigPlayButton = player.locator(".bigButtonOverlay .bigPlayButton");
    if (await bigPlayButton.isVisible()) {
        await bigPlayButton.click();
        await bigPlayButton.waitFor({ state: "hidden" });
    }
}

/** Which kind of answer a choice is, as the page marks it in data-activityRole. */
export type ChoiceRole = "correct-answer" | "wrong-answer";

/** One answer button of a choice activity on the page Bloom Player is showing. */
export interface IPreviewChoice {
    role: ChoiceRole;
    /** The text the button shows, trimmed; empty for a picture button. */
    text: string;
    /**
     * The file name of the picture the button shows, without its folder or extension; empty for
     * a word button, for a picture Bloom Player has not loaded yet, and for one whose file
     * the browser cannot draw.
     */
    picture: string;
    /** Bloom Player marks a button chosen-correct when the reader picks the right answer. */
    chosenCorrect: boolean;
    /** Bloom Player marks a button chosen-wrong when the reader picks a wrong answer. */
    chosenWrong: boolean;
    /** Where the button is drawn. */
    rect: IRect;
    /** Where the button's text is drawn: the extent of its letters, descenders included. */
    textRect: IRect | undefined;
}

/**
 * The answer buttons of the choice activity on the page Bloom Player is showing, in the order the
 * reader sees them. Bloom Player shuffles them as it loads the book, so this order is the one to
 * compare with the order in the Edit tab.
 */
export async function getPreviewChoices(
    player: Frame,
): Promise<IPreviewChoice[]> {
    const buttons = activePreviewPage(player).locator(
        "button.player-button[data-activityrole]",
    );
    await expect(
        buttons.first(),
        "The page Bloom Player is showing has no answer buttons.",
    ).toBeVisible({ timeout: slowed(30000) });
    return buttons.evaluateAll(async (elements) => {
        // Bloom Player draws a button's picture as the background of its canvas, once the page
        // is near enough to showing to be worth loading. A background that names a file the
        // browser cannot draw shows the reader nothing, so the name counts only when the
        // file decodes as a picture.
        const pictureName = async (within: Element) => {
            const canvas = within.querySelector<HTMLElement>(".bloom-canvas");
            const url = /url\("(.*)"\)/.exec(
                canvas?.style.backgroundImage ?? "",
            )?.[1];
            if (!url) return "";
            const picture = new Image();
            picture.src = url;
            const drawable = await picture.decode().then(
                () => true,
                () => false,
            );
            if (!drawable) return "";
            return decodeURIComponent(
                new URL(url).pathname.split("/").pop()!,
            ).replace(/\.[^.]*$/, "");
        };
        const pictures = await Promise.all(elements.map(pictureName));
        return elements.map((button, index) => {
            const toRect = (r: DOMRect) => ({
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
            });
            // Only the language the reader sees is displayed; the others are hidden boxes.
            const shownText = Array.from(
                button.querySelectorAll<HTMLElement>(".bloom-editable"),
            ).find((box) => box.offsetParent !== null);
            let textRect: ReturnType<typeof toRect> | undefined;
            const doc = button.ownerDocument;
            const letters =
                shownText &&
                doc
                    .createTreeWalker(shownText, NodeFilter.SHOW_TEXT, {
                        acceptNode: (node) =>
                            node.nodeValue!.trim()
                                ? NodeFilter.FILTER_ACCEPT
                                : NodeFilter.FILTER_SKIP,
                    })
                    .nextNode();
            if (letters) {
                // The box the browser gives a run of text is as tall as the font allows any
                // letter to be, which for Andika is well above and below the letters of a
                // word. What the reader sees is the ink, so work that out from the font's
                // measurements of this word: how far its letters rise above the baseline
                // and how far they fall below it. Those are in the font's own pixels, and
                // Bloom Player draws the page at a scale, so they are scaled by how tall the
                // browser drew the run. An answer is one word, so the run is one line.
                const range = doc.createRange();
                range.selectNodeContents(letters);
                const run = range.getBoundingClientRect();
                const style = getComputedStyle(letters.parentElement!);
                const canvas = doc.createElement("canvas").getContext("2d")!;
                canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
                const ink = canvas.measureText(letters.nodeValue!.trim());
                const scale =
                    run.height /
                    (ink.fontBoundingBoxAscent + ink.fontBoundingBoxDescent);
                const baseline = run.y + ink.fontBoundingBoxAscent * scale;
                textRect = {
                    x: run.x,
                    y: baseline - ink.actualBoundingBoxAscent * scale,
                    width: run.width,
                    height:
                        (ink.actualBoundingBoxAscent +
                            ink.actualBoundingBoxDescent) *
                        scale,
                };
            }
            return {
                role: button.getAttribute("data-activityrole") as
                    | "correct-answer"
                    | "wrong-answer",
                text: shownText?.innerText.trim() ?? "",
                picture: pictures[index],
                chosenCorrect: button.classList.contains("chosen-correct"),
                chosenWrong: button.classList.contains("chosen-wrong"),
                rect: toRect(button.getBoundingClientRect()),
                textRect,
            };
        });
    });
}

/**
 * Click an answer button on the page Bloom Player is showing, the way a reader taps it: the
 * `index`th button of that kind, counted in the order the reader sees them. Returns once Bloom
 * Player has marked it chosen.
 */
export async function clickPreviewChoice(
    player: Frame,
    role: ChoiceRole,
    index = 0,
): Promise<void> {
    await dismissBigPlayButton(player);
    const button = activePreviewPage(player)
        .locator(`button.player-button[data-activityrole="${role}"]`)
        .nth(index);
    await button.click();
    await expect(
        button,
        `Bloom Player did not mark the ${role} it was clicked.`,
    ).toHaveClass(
        role === "correct-answer" ? /chosen-correct/ : /chosen-wrong/,
        { timeout: slowed(15000) },
    );
}

/**
 * Click an answer of the comprehension quiz on the page Bloom Player is showing, the way a reader
 * taps it: the `index`th answer that the page marks correct (`correct` true) or not, counted among
 * the answers that have text, which are the ones Bloom Player shows. Returns once Bloom Player has
 * marked it chosen (SimpleCheckboxQuiz in the bloom-player repository adds wasSelectedAtOnePoint).
 */
export async function clickPreviewQuizAnswer(
    player: Frame,
    correct: boolean,
    index = 0,
): Promise<void> {
    await dismissBigPlayButton(player);
    const answer = activePreviewPage(player)
        .locator(
            `.checkbox-and-textbox-choice:not(.empty)${correct ? ".correct-answer" : ":not(.correct-answer)"}`,
        )
        .nth(index);
    await expect(
        answer,
        "The page Bloom Player is showing has no such quiz answer.",
    ).toBeVisible({ timeout: slowed(30000) });
    await answer.click();
    await expect(
        answer,
        `Bloom Player did not mark the ${correct ? "correct" : "wrong"} quiz answer it was clicked.`,
    ).toHaveClass(/\bwasSelectedAtOnePoint\b/, { timeout: slowed(15000) });
}

/**
 * Start noting every sound Bloom Player plays from here on. Bloom Player plays an activity's sounds
 * through audio elements (playSound in its dragActivityRuntime.ts); this wraps their play() so that
 * each call records the file it was asked to play, then plays it as before, and records how the
 * play turned out: "playing" once the browser started it, or the error that stopped it (a file
 * the BloomPUB lacks fails with NotSupportedError). The record lives in the player's document, so
 * it ends when the preview is rebuilt; call this again after that.
 */
export async function startRecordingPreviewSounds(
    player: Frame,
): Promise<void> {
    await player.evaluate(() => {
        const w = window as unknown as {
            e2eSoundsPlayed?: { url: string; outcome: string }[];
        };
        if (w.e2eSoundsPlayed) {
            w.e2eSoundsPlayed.length = 0;
            return;
        }
        w.e2eSoundsPlayed = [];
        const originalPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
            const record = {
                url: this.currentSrc || this.src,
                outcome: "pending",
            };
            w.e2eSoundsPlayed!.push(record);
            const playing = originalPlay.call(this);
            playing.then(
                () => (record.outcome = "playing"),
                (error: Error) => (record.outcome = `failed: ${error.name}`),
            );
            return playing;
        };
    });
}

/** One sound Bloom Player was asked to play: its file name and how the play turned out. */
interface IPreviewSoundPlay {
    name: string;
    /** "pending" until the browser starts or refuses it, then "playing" or "failed: <error>". */
    outcome: string;
}

async function getPreviewSoundPlays(
    player: Frame,
): Promise<IPreviewSoundPlay[]> {
    const played = await player.evaluate(
        () =>
            (
                window as unknown as {
                    e2eSoundsPlayed?: { url: string; outcome: string }[];
                }
            ).e2eSoundsPlayed,
    );
    if (!played)
        throw new Error(
            "Nothing is recording Bloom Player's sounds; call startRecordingPreviewSounds first.",
        );
    return played.map(({ url, outcome }) => ({
        name: decodeURIComponent(
            Path.posix.basename(new URL(url).pathname),
        ).replace(/^(right_answer|wrong_answer)-[^.]+\.mp3$/, "$1.mp3"),
        outcome,
    }));
}

/**
 * The file names of the sounds Bloom Player has played since startRecordingPreviewSounds, in order,
 * e.g. ["wrong_answer.mp3"]. Bloom Player's built-in sounds are served with a hash in their name
 * (right_answer-1a2b3c.mp3); this returns them without it.
 */
export async function getPreviewSoundsPlayed(player: Frame): Promise<string[]> {
    return (await getPreviewSoundPlays(player)).map((play) => play.name);
}

/**
 * Wait until Bloom Player has played exactly these sounds since startRecordingPreviewSounds, in
 * this order, by file name (see getPreviewSoundsPlayed), and the browser has started each of them:
 * a sound whose file is missing from the publication fails here.
 */
export async function expectPreviewSoundsPlayed(
    player: Frame,
    expected: string[],
    message: string,
): Promise<void> {
    // Wait until as many sounds as expected have been asked for and the browser has settled each
    // of them, or until it has refused one, which no wait can undo. Then compare every sound and
    // how it turned out in one reading, so nothing can change between two checks.
    await player
        .waitForFunction(
            (count) => {
                const plays = (
                    window as unknown as {
                        e2eSoundsPlayed?: { outcome: string }[];
                    }
                ).e2eSoundsPlayed;
                // Nothing is recording: stop waiting, and let the reading below say so.
                if (!plays) return true;
                return (
                    plays.some((p) => p.outcome.startsWith("failed")) ||
                    (plays.length >= count &&
                        plays.every((p) => p.outcome !== "pending"))
                );
            },
            expected.length,
            { timeout: slowed(15000) },
        )
        .catch((error: Error) => {
            // On a timeout, the comparison below says what was played instead.
            if (error.name !== "TimeoutError") throw error;
        });
    expect(
        (await getPreviewSoundPlays(player)).map(
            (play) => `${play.name}: ${play.outcome}`,
        ),
        `${message}, and the browser should have started each sound`,
    ).toEqual(expected.map((name) => `${name}: playing`));
}

/** One button of a book grid (helpers/linkGrid.ts) on the page Bloom Player is showing. */
export interface IPreviewBookLink {
    /** The bookInstanceId of the book the button opens. */
    bookId: string;
    /** The title the button shows under its picture, or "" when the title is not drawn. */
    label: string;
    /** Whether the button's picture of the book's cover is drawn: it has a size, is not hidden, and its file loads and decodes. */
    pictureShown: boolean;
}

/** The book grid buttons on the page Bloom Player is showing, in the order the reader sees them. */
export async function getPreviewBookLinks(
    player: Frame,
): Promise<IPreviewBookLink[]> {
    return activePreviewPage(player)
        .locator(".bloom-bookButton")
        .evaluateAll(async (buttons) =>
            Promise.all(
                buttons.map(async (button) => {
                    // An element counts as shown only when it is drawn: it has a size, and
                    // neither it nor anything around it is hidden or fully transparent.
                    const drawn = (el: Element | null): el is Element => {
                        if (!el) return false;
                        const box = el.getBoundingClientRect();
                        return (
                            box.width > 0 &&
                            box.height > 0 &&
                            el.checkVisibility({
                                checkOpacity: true,
                                checkVisibilityCSS: true,
                            })
                        );
                    };
                    const img = button.querySelector("img");
                    const pictureShown =
                        !!img?.getAttribute("src") &&
                        drawn(img) &&
                        (await img.decode().then(
                            () => img.naturalWidth > 0,
                            () => false,
                        ));
                    const title = button.querySelector("p");
                    return {
                        bookId: button.getAttribute("data-bloom-book-id") ?? "",
                        label: drawn(title)
                            ? (title.textContent?.trim() ?? "")
                            : "",
                        pictureShown,
                    };
                }),
            ),
        );
}

/**
 * Tap the book grid button for the book `bookId` on the page Bloom Player is showing, as a reader
 * does to open that book, and return once Bloom Player has left the page. Bloom Player loads the
 * other book in place (navigate in bloom-player-core.tsx), from "/book/<bookId>/index.htm", which
 * Bloom's server sends to the book's folder in the collection (ServerHandlerForBloomPlayer.cs).
 */
export async function clickPreviewBookLink(
    player: Frame,
    bookId: string,
): Promise<void> {
    await waitForPreviewToSettle(player);
    await dismissBigPlayButton(player);
    const button = activePreviewPage(player).locator(
        `.bloom-bookButton[data-bloom-book-id="${bookId}"]`,
    );
    if ((await button.count()) === 0)
        throw new Error(
            `The page Bloom Player is showing has no book grid button for "${bookId}". It has: ` +
                `${(await getPreviewBookLinks(player)).map((l) => l.bookId).join(", ") || "(none)"}.`,
        );
    const before = await getActivePreviewPageId(player);
    await button.click();
    await expect
        .poll(() => getActivePreviewPageId(player), {
            timeout: slowed(60000),
            message: `Tapping the book grid button for "${bookId}" did not leave the page.`,
        })
        .not.toBe(before);
}

/** Every video on the page Bloom Player is showing. */
export function previewVideos(player: Frame): Locator {
    return activePreviewPage(player).locator(".bloom-videoContainer video");
}

/** A video that Bloom Player played to its end. */
export interface IPreviewVideoPlayed {
    /** The id of the book page the video is on. */
    pageId: string;
    /** The video's file name, without its folder. */
    fileName: string;
}

/**
 * Start recording which videos Bloom Player plays to their end, from now on (see
 * getPreviewVideosPlayed). Call it before the page with the video is shown: Bloom Player plays a
 * page's video as soon as the reader turns to it. The record lives in the player's document, so it
 * ends when the preview is rebuilt; call this again after that.
 *
 * Only reaching the end is recorded, not each start: on the way to playing a video through, Bloom
 * Player starts it, stops it at once and starts it again a second later, so the starts say nothing
 * a reader would notice.
 */
export async function startRecordingPreviewVideos(
    player: Frame,
): Promise<void> {
    await player.evaluate(() => {
        const w = window as unknown as {
            e2eVideosPlayed?: { pageId: string; src: string }[];
        };
        if (w.e2eVideosPlayed) {
            w.e2eVideosPlayed.length = 0;
            return;
        }
        const played: { pageId: string; src: string }[] = [];
        w.e2eVideosPlayed = played;
        // A media element's events do not bubble, so this one is caught on its way down.
        document.addEventListener(
            "ended",
            (e) => {
                if (!(e.target instanceof HTMLVideoElement)) return;
                played.push({
                    pageId: e.target.closest(".bloom-page")?.id ?? "",
                    src: e.target.currentSrc,
                });
            },
            true,
        );
    });
}

/**
 * The videos Bloom Player has played to their end since startRecordingPreviewVideos, in order. A
 * video played through twice is there twice.
 */
export async function getPreviewVideosPlayed(
    player: Frame,
): Promise<IPreviewVideoPlayed[]> {
    const played = await player.evaluate(
        () =>
            (
                window as unknown as {
                    e2eVideosPlayed?: { pageId: string; src: string }[];
                }
            ).e2eVideosPlayed,
    );
    if (!played)
        throw new Error(
            "Nothing is recording Bloom Player's videos; call startRecordingPreviewVideos first.",
        );
    return played.map((video) => ({
        pageId: video.pageId,
        fileName: decodeURIComponent(
            Path.posix.basename(new URL(video.src).pathname),
        ),
    }));
}

/**
 * Wait until Bloom Player has played exactly these videos to their end since
 * startRecordingPreviewVideos, in this order (see getPreviewVideosPlayed).
 */
export async function expectPreviewVideosPlayed(
    player: Frame,
    expected: IPreviewVideoPlayed[],
    message: string,
): Promise<void> {
    await expect
        .poll(() => getPreviewVideosPlayed(player), {
            timeout: slowed(30000),
            message,
        })
        .toEqual(expected);
}

/**
 * Tap the only video on the page Bloom Player is showing, as a reader does to play it again once
 * it has stopped.
 */
export async function tapPreviewVideo(player: Frame): Promise<void> {
    const videos = previewVideos(player);
    await expect(
        videos,
        "The page Bloom Player is showing should have one video.",
    ).toHaveCount(1);
    await videos.click();
}

/**
 * One thing that happened in Bloom Player: one of its media elements started a file ("play"),
 * played it to its end ("ended") or failed to load it ("error"), or what it highlights changed
 * ("highlight").
 */
interface IPlaybackEvent {
    event: string;
    /** The file name of what the media element was playing; empty for "highlight". */
    name: string;
    /** The text of each element Bloom Player was highlighting as read, at that moment. */
    highlighted: string[];
    /** The id of the page Bloom Player was showing; empty for "highlight". */
    pageId?: string;
    /**
     * Whether Bloom Player was moving the showing page's picture, as it does in a Motion Book (it
     * moves a copy of the picture in a .bloom-ui-animationWrapper); absent for "highlight".
     */
    moving?: boolean;
}

/**
 * Start noting, in Bloom Player's document, each IPlaybackEvent. Called again, it empties the
 * record.
 */
async function startNotingPlayback(player: Frame): Promise<void> {
    await player.evaluate(() => {
        const w = window as unknown as { e2ePlayback?: unknown[] };
        if (w.e2ePlayback) {
            w.e2ePlayback.length = 0;
            return;
        }
        const events: unknown[] = [];
        w.e2ePlayback = events;
        // Bloom Player marks the sentence it is reading ui-audioCurrent (bloom-player's
        // narration.ts), on the page showing.
        const highlighted = () =>
            Array.from(
                document.querySelectorAll(
                    ".swiper-slide-active .ui-audioCurrent",
                ),
            ).map((e) => (e.textContent ?? "").trim());
        let lastHighlight = "";
        new MutationObserver(() => {
            const now = highlighted();
            if (JSON.stringify(now) === lastHighlight) return;
            lastHighlight = JSON.stringify(now);
            events.push({ event: "highlight", name: "", highlighted: now });
        }).observe(document.body, {
            attributes: true,
            attributeFilter: ["class"],
            subtree: true,
        });
        // A media element's events do not bubble, so they are caught on their way down, which is
        // also before Bloom Player's own handlers move the highlight on. The page's background
        // music, which Bloom Player plays through its #music-player under the narration, is not a
        // recording (music.ts getPreviewMusic and startNotingAudio follow it).
        for (const type of ["play", "ended", "error"])
            document.addEventListener(
                type,
                (e) => {
                    const media = e.target;
                    if (
                        !(media instanceof HTMLMediaElement) ||
                        media.id === "music-player"
                    )
                        return;
                    events.push({
                        event: type,
                        name: decodeURIComponent(
                            (media.currentSrc || media.src || "")
                                .split("?")[0]
                                .split("/")
                                .pop() ?? "",
                        ),
                        highlighted: highlighted(),
                        pageId:
                            document.querySelector(
                                ".swiper-slide-active .bloom-page",
                            )?.id ?? "",
                        moving: !!document.querySelector(
                            ".swiper-slide-active .bloom-ui-animationWrapper",
                        ),
                    });
                },
                true,
            );
    });
}

async function getPlayback(player: Frame): Promise<IPlaybackEvent[]> {
    return player.evaluate(
        () =>
            (window as unknown as { e2ePlayback: IPlaybackEvent[] })
                .e2ePlayback,
    );
}

/**
 * Where in `events` Bloom Player finished reading the page, or -1 while it has not: every one of
 * `expected` has ended, and since the last of them Bloom Player has taken its highlight off the
 * page, as it does when the page's narration is over rather than moving it to another sentence.
 * What comes after is the next page's: Bloom Player turns a Motion Book's pages by itself.
 */
function pageFinishedAt(events: IPlaybackEvent[], expected: string[]): number {
    const lastEnd = Math.max(
        ...expected.map((name) =>
            events.findIndex((e) => e.event === "ended" && e.name === name),
        ),
    );
    if (
        expected.some(
            (name) =>
                !events.some((e) => e.event === "ended" && e.name === name),
        )
    )
        return -1;
    const cleared = events
        .slice(lastEnd + 1)
        .findIndex(
            (e) => e.event === "highlight" && e.highlighted.length === 0,
        );
    return cleared < 0 ? -1 : lastEnd + 1 + cleared;
}

/**
 * One recording that a page of the BloomPUB preview should play: the id that names its file in
 * audio/, and the text Bloom Player should highlight while it plays.
 */
export interface IPreviewRecording {
    id: string;
    /** The text of the sentence or the whole text box, as Bloom Player's highlight covers it. */
    text: string;
}

/**
 * Turn the preview to `pageId` and check that Bloom Player, as it does for a reader, plays each of
 * the page's `recordings` once, to its end, while highlighting that recording's text, and
 * plays nothing else before it finishes the page. Returns the ids of the recordings in the order
 * Bloom Player started them, for a caller to which that order matters.
 */
export async function expectPreviewPageToPlayRecordings(
    page: Page,
    player: Frame,
    pageId: string,
    recordings: IPreviewRecording[],
    what: string,
): Promise<string[]> {
    await startNotingPlayback(player);
    await goToPreviewPage(page, player, pageId);
    return (await waitForPageReading(player, 0, recordings, what)).played;
}

/**
 * One page that Bloom Player should read in a Motion Book (see expectMotionBookPreviewToReadPages):
 * the page's id, its recordings, and how a failure names it.
 */
export interface IPreviewPageReading {
    pageId: string;
    recordings: IPreviewRecording[];
    what: string;
}

/**
 * Turn the preview to the first of `pages`, and check that Bloom Player reads it and then each
 * of the others in turn, as it reads a Motion Book shown in landscape: it turns to the next page by
 * itself once a page's narration is over. Each page is checked as expectPreviewPageToPlayRecordings
 * checks one, from where the page before it finished. `pages` must follow one another in the
 * book.
 */
export async function expectMotionBookPreviewToReadPages(
    page: Page,
    player: Frame,
    pages: IPreviewPageReading[],
): Promise<void> {
    await startNotingPlayback(player);
    await goToPreviewPage(page, player, pages[0].pageId);
    let from = 0;
    for (const reading of pages) {
        const result = await waitForPageReading(
            player,
            from,
            reading.recordings,
            reading.what,
        );
        expect(
            result.events
                .filter((e) => e.event === "play")
                .map(
                    (e) =>
                        `${e.name}: page ${e.pageId}${e.moving ? ", moving" : ", NOT moving"}`,
                )
                .sort(),
            `each recording of ${reading.what} should play while Bloom Player shows that page and moves its picture`,
        ).toEqual(
            reading.recordings
                .map((r) => `${r.id}.mp3: page ${reading.pageId}, moving`)
                .sort(),
        );
        from = result.next;
    }
}

/**
 * Wait until Bloom Player has finished reading a page whose narration starts at `from` in the
 * record of startNotingPlayback, and check that it played each of the page's `recordings` once, to
 * its end, while highlighting that recording's text, and played nothing else before it finished
 * the page. Returns the ids of the recordings in the order Bloom Player started them, and where in
 * the record the next page's narration starts.
 */
async function waitForPageReading(
    player: Frame,
    from: number,
    recordings: IPreviewRecording[],
    what: string,
): Promise<{ played: string[]; next: number; events: IPlaybackEvent[] }> {
    const expected = recordings.map((r) => `${r.id}.mp3`);
    await expect
        .poll(
            async () => {
                const events = (await getPlayback(player)).slice(from);
                // A file that fails to load can never end; stop waiting and let the checks below
                // say which.
                if (events.some((e) => e.event === "error")) return "error";
                return pageFinishedAt(events, expected) >= 0
                    ? "finished"
                    : "waiting";
            },
            {
                timeout: slowed(60000),
                message: `Bloom Player never finished reading ${what}, playing each of its recordings to its end.`,
            },
        )
        .not.toBe("waiting");
    const allEvents = (await getPlayback(player)).slice(from);
    const finishedAt = pageFinishedAt(allEvents, expected);
    // Up to the end of the page: a Motion Book goes on to read the next page by itself.
    const events =
        finishedAt < 0 ? allEvents : allEvents.slice(0, finishedAt + 1);
    expect(
        events.filter((e) => e.event === "error").map((e) => e.name),
        `no recording of ${what} should fail to load`,
    ).toEqual([]);
    expect(
        events
            .filter((e) => e.event === "play")
            .map((e) => e.name)
            .sort(),
        `${what} should play each of its recordings once, and nothing else`,
    ).toEqual([...expected].sort());
    expect(
        events
            .filter((e) => e.event === "ended")
            .map((e) => e.name)
            .sort(),
        `each recording of ${what} should play to its end once`,
    ).toEqual([...expected].sort());
    for (const recording of recordings)
        expect(
            events
                .filter(
                    (e) =>
                        (e.event === "play" || e.event === "ended") &&
                        e.name === `${recording.id}.mp3`,
                )
                .map((e) => `${e.event}: ${e.highlighted.join(" | ")}`),
            `"${recording.text}" should be the sentence highlighted while its recording starts and ends`,
        ).toEqual([`play: ${recording.text}`, `ended: ${recording.text}`]);
    // Every change in what Bloom Player highlights is noted, so none between a recording's start
    // and its end means its sentence stayed highlighted all the while it played.
    for (const recording of recordings) {
        const name = `${recording.id}.mp3`;
        const start = events.findIndex(
            (e) => e.event === "play" && e.name === name,
        );
        const end = events.findIndex(
            (e) => e.event === "ended" && e.name === name,
        );
        expect(
            events
                .slice(start + 1, end)
                .filter((e) => e.event === "highlight")
                .map((e) => e.highlighted.join(" | ")),
            `"${recording.text}" should stay highlighted, and nothing else be highlighted, while its recording plays`,
        ).toEqual([]);
    }
    return {
        played: events
            .filter((e) => e.event === "play")
            .map((e) => e.name.replace(/\.mp3$/, "")),
        next: from + events.length,
        events,
    };
}
