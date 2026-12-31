// Play a game page in the Play tab of the Edit tab, whatever kind of game it is: press its buttons,
// read what the page says of the answer and which buttons it offers, and drag its pieces with the
// real mouse. helpers/multipleChoice.ts adds what only the Multiple Choice pages have (choices),
// and helpers/games.ts the game tabs that lead here.
//
// bloom-player's code plays the page, and says how play stands with classes on the page's parent:
// drag-activity-correct, drag-activity-wrong or drag-activity-solution (the answer is shown). A page
// that names any setting in data-game-settings also gets, when it is finished, the buttons Next and
// Play again (gamePagePlay.ts in bloom-player).

import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import * as fs from "fs";
import { bookHtmlPath } from "./bookHtml";
import { activePreviewPage } from "./bloomPlayer";
import { editablePageFrame } from "./bookMaking";
import { realClick } from "./realClick";
import { slowed } from "../fixtures/slowMode";

/** The buttons of a game page in Play. */
export type GameButton =
    | "Check"
    | "Try Again"
    | "Show Answer"
    | "Next"
    | "Play again";

const kGameButtonClass: Record<GameButton, string> = {
    Check: "check-button",
    "Try Again": "try-again-button",
    "Show Answer": "show-correct-button",
    Next: "game-next-button",
    "Play again": "game-play-again-button",
};

/**
 * Bloom Player in the Edit tab, while Play shows the page in it (js/bookPlayer.tsx): a page that a script
 * plays, or one that leads to other pages. Undefined in the other tabs, and for a page that Play plays in
 * place. Its address names the page to begin with, which that of a preview in the Publish tab does not.
 */
export function playerInEditTab(page: Page): Frame | undefined {
    return page
        .frames()
        .find((frame) => /\/bloomplayer\.htm\?.*%23/.test(frame.url()));
}

/**
 * The game page that the person sees in the Edit tab: in Play the page that is played, wherever that is,
 * and in the other tabs the page being edited. Ask again after the tab has changed.
 */
export function gamePageShown(page: Page): Locator {
    const player = playerInEditTab(page);
    return player
        ? activePreviewPage(player)
        : editablePageFrame(page).locator(".bloom-page").first();
}

function gameButton(page: Page, button: GameButton): Locator {
    return gamePageShown(page).locator(`.${kGameButtonClass[button]}`);
}

/** In Play, press one of the page's game buttons with the real mouse. */
export async function pressGameButton(
    page: Page,
    button: GameButton,
): Promise<void> {
    await waitUntilButtonWorks(gameButton(page, button));
    await realClick(gameButton(page, button));
}

/**
 * Wait as a person does before pressing a button of a game page that has just come. Such buttons do nothing for a
 * moment, so that a double tap on one of them does not press the next.
 */
export async function waitUntilButtonWorks(button: Locator): Promise<void> {
    await expect(button).toBeVisible({ timeout: slowed(15000) });
    await expect(button).not.toHaveAttribute("data-waits", {
        timeout: slowed(5000),
    });
}

/** Press a button of a game page that a reader sees, such as in the preview of a BloomPUB. */
export async function pressReadersGameButton(button: Locator): Promise<void> {
    await waitUntilButtonWorks(button);
    await button.click();
}

/**
 * Wait until the page's Check button can be pressed, or cannot. On a page that a script plays, the
 * script says when Check means something; until then the button is dim and does nothing.
 */
export async function expectCheckEnabled(
    page: Page,
    enabled: boolean,
    message: string,
): Promise<void> {
    await expect(gameButton(page, "Check"), message).toBeEnabled({
        enabled,
        timeout: slowed(15000),
    });
}

/** What a game page in Play tells the player. */
export interface IGameState {
    /**
     * What the page says of the answer: nothing yet ("none"), that it is right or wrong, or the
     * right answer (after Show Answer).
     */
    outcome: "none" | "right" | "wrong" | "answer shown";
    /** The game buttons that show, in the order GameButton lists them. */
    buttons: GameButton[];
}

/** The outcome that the classes of a played page's parent tell. */
export function getOutcome(parentClasses: string): IGameState["outcome"] {
    const classes = parentClasses.split(/\s+/);
    if (classes.includes("drag-activity-solution")) return "answer shown";
    if (classes.includes("drag-activity-correct")) return "right";
    if (classes.includes("drag-activity-wrong")) return "wrong";
    return "none";
}

/** What the game page being played tells the player now. */
export async function getGameState(page: Page): Promise<IGameState> {
    const { parentClasses, buttons } = await gamePageShown(page).evaluate(
        (pageElement, buttonClasses) => {
            const buttons = Object.entries(buttonClasses)
                .filter(([, className]) =>
                    Array.from(
                        pageElement.querySelectorAll(`.${className}`),
                    ).some((e) =>
                        e.checkVisibility({
                            opacityProperty: true,
                            visibilityProperty: true,
                        }),
                    ),
                )
                .map(([name]) => name as GameButton);
            return {
                parentClasses: pageElement.parentElement!.className,
                buttons,
            };
        },
        kGameButtonClass,
    );
    return { outcome: getOutcome(parentClasses), buttons };
}

/**
 * Wait until the game page being played tells the player `expected`, and fail with `message` if it
 * never does. A script can take seconds to judge an answer (it may count the pieces one by one).
 */
export async function expectGameState(
    page: Page,
    expected: IGameState,
    message: string,
): Promise<void> {
    await expect
        .poll(() => getGameState(page), { timeout: slowed(20000), message })
        .toEqual(expected);
}

/** The pieces of the page being played with this draggable id: several can share one id. */
export function gamePieces(page: Page, draggableId: string): Locator {
    return gamePageShown(page).locator(`[data-draggable-id="${draggableId}"]`);
}

/** The target of the pieces with this draggable id. */
export function gameTarget(page: Page, draggableId: string): Locator {
    return gamePageShown(page).locator(`[data-target-of="${draggableId}"]`);
}

/** The draggable ids of the page's pieces, each once, in document order. */
export async function getPieceIds(page: Page): Promise<string[]> {
    const ids = await gamePageShown(page)
        .locator("[data-draggable-id]")
        .evaluateAll((pieces) =>
            pieces.map((piece) => piece.getAttribute("data-draggable-id")!),
        );
    return Array.from(new Set(ids));
}

/**
 * In Play, drag something to a point of something else with the real mouse, as a player does: press
 * on its middle, move there and let go. `at` is that point, as fractions of the width and height of
 * `onto`; it defaults to the middle. Scrolls the page first so that both ends of the drag are in
 * view, since a press outside the window reaches nothing. Says nothing of where the piece ends up:
 * ask with expectPiecesOnTarget, or read what the game's script made of it.
 */
export async function dragInPlay(
    page: Page,
    what: Locator,
    onto: Locator,
    at: { xFraction: number; yFraction: number } = {
        xFraction: 0.5,
        yFraction: 0.5,
    },
): Promise<void> {
    await what.waitFor({ state: "visible", timeout: slowed(15000) });
    await onto.waitFor({ state: "attached", timeout: slowed(15000) });
    const ontoHandle = await onto.elementHandle();
    await what.evaluate((e, target) => {
        const a = e.getBoundingClientRect();
        const b = target!.getBoundingClientRect();
        const view = e.ownerDocument.defaultView!;
        const top = Math.min(a.top, b.top);
        const bottom = Math.max(a.bottom, b.bottom);
        if (top < 0 || bottom > view.innerHeight)
            view.scrollBy(0, (top + bottom) / 2 - view.innerHeight / 2);
    }, ontoHandle);
    await ontoHandle?.dispose();
    const from = await what.boundingBox();
    const to = await onto.boundingBox();
    if (!from || !to)
        throw new Error(
            `${from ? onto : what} has no box on screen to drag between.`,
        );
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        to.x + to.width * at.xFraction,
        to.y + to.height * at.yFraction,
        { steps: 10 },
    );
    await page.mouse.up();
}

/**
 * Wait until exactly `count` of the pieces with the id `pieceId` lie on the target of `targetOf`
 * (their own target or another's), with their middles inside it, and fail with `message` if that
 * never comes. A piece that a target refuses goes back to where it started.
 */
export async function expectPiecesOnTarget(
    page: Page,
    pieceId: string,
    targetOf: string,
    count: number,
    message: string,
): Promise<void> {
    await expect
        .poll(
            () =>
                gamePageShown(page).evaluate(
                    (pageElement, ids) => {
                        const target = pageElement
                            .querySelector(
                                `[data-target-of="${ids.targetOf}"]`,
                            )!
                            .getBoundingClientRect();
                        return Array.from(
                            pageElement.querySelectorAll(
                                `[data-draggable-id="${ids.pieceId}"]`,
                            ),
                        ).filter((piece) => {
                            const r = piece.getBoundingClientRect();
                            const x = r.left + r.width / 2;
                            const y = r.top + r.height / 2;
                            return (
                                piece.classList.contains(
                                    "bloom-draggedToTarget",
                                ) &&
                                x > target.left &&
                                x < target.right &&
                                y > target.top &&
                                y < target.bottom
                            );
                        }).length;
                    },
                    { pieceId, targetOf },
                ),
            { timeout: slowed(10000), message },
        )
        .toBe(count);
}

/**
 * The marks that playing leaves on a page, which must never reach the book: the Next and Play again
 * buttons, a selected choice, a piece dragged to a target. Returns the class names found on the
 * saved page, so an empty list is a clean page.
 */
export async function readPlayMarkupInSavedPage(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<string[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return editablePageFrame(page).evaluate(
        (saved) => {
            const bookPage = new DOMParser()
                .parseFromString(saved.html, "text/html")
                .getElementById(saved.pageId);
            if (!bookPage)
                throw new Error(
                    `The saved book has no page with id ${saved.pageId}.`,
                );
            return [
                "game-finished-buttons",
                "game-choice-selected",
                "bloom-draggedToTarget",
                "bloom-ui-dragging",
                "game-script-refusal",
            ].filter((className) => bookPage.querySelector(`.${className}`));
        },
        { html, pageId },
    );
}

/**
 * Wait until the strip above the game page being played shows this score: how many of the pages
 * that share it were answered right, and how many have been finished (gameScoreDisplay.ts in
 * bloom-player). Only a page whose settings name a score (addScoreTo) shows one. `playedIn` is the
 * shell page, for the Play tab, or Bloom Player's frame, for the BloomPUB preview.
 */
export async function expectGameScore(
    playedIn: Page | Frame,
    score: { right: number; played: number },
    message: string,
): Promise<void> {
    // Bloom Player keeps the pages beside the one showing in the document too.
    const numbers =
        "mainFrame" in playedIn
            ? editablePageFrame(playedIn).locator(".game-score-numbers")
            : playedIn.locator(".swiper-slide-active .game-score-numbers");
    await expect
        .poll(
            async () =>
                (await numbers.allTextContents()).map((text) =>
                    text.replace(/\s/g, ""),
                ),
            { timeout: slowed(15000), message },
        )
        .toEqual([`${score.right}/${score.played}`]);
}
