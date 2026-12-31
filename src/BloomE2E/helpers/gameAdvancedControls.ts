// The "Advanced" part of the Game tool, at the bottom of its Start tab. It has two sets of controls:
// - the settings (GamePageAdvancedSettings.tsx), which the page keeps as JSON in data-game-settings, or
//   the record of its game when they belong to the whole game (helpers/gameRecords.ts): how many tries, what Try Again does, whether Show Answer is offered, the
//   score that the page adds to, and where Next goes;
// - on a drag page, while a piece is selected, the marks of that piece and its target
//   (GameMarkControls.tsx), which the target keeps as data-target-holds, data-target-count and
//   data-target-accepts.
// Each control writes to the page as soon as it changes, and leaves out what is at its default.

import { expect, type Locator, type Page } from "@playwright/test";
import * as fs from "fs";
import { apiGetJson } from "./api";
import { bookHtmlPath } from "./bookHtml";
import { editablePageFrame } from "./bookMaking";
import { selectCanvasElementAt } from "./canvasElements";
import { gamePieces, gameTarget } from "./gamePlay";
import { readSavedGameOfPage, type ISavedGame } from "./gameRecords";
import { chooseLinkTarget } from "./linkTargetChooser";
import { toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** The settings of a game page, by the names the page's data-game-settings gives them. */
export interface IGamePageSettings {
    /** After this many wrong answers the page is finished. */
    allowTriesPerTask?: number;
    /** Try Again leaves the player's pieces or choice as they are. */
    tryAgainKeepsPlayersWork?: boolean;
    /** Whether the page has a Check button; without it, each answer is judged at once. */
    showCheckButton?: boolean;
    /** Whether a wrong answer offers Show Answer. */
    offerShowAnswer?: boolean;
    /** The player cannot turn away from the page until it is finished. */
    keepPlayerOnPageUntilFinished?: boolean;
    /** Pages that name the same score add to one score. */
    addScoreTo?: string;
    /** The id of the page that Next goes to. */
    goToPageWhenFinished?: string;
}

/** Open the Game tool's Advanced part, if it is shut. It is shut each time a page is shown. */
async function openAdvancedGameControls(page: Page): Promise<void> {
    const section = toolboxFrame(page).getByTestId("game-advanced-settings");
    await expect(
        section,
        "The Game tool shows no Advanced part for this page.",
    ).toBeVisible({ timeout: slowed(30000) });
    const firstControl = section.getByTestId("game-setting-allowTriesPerTask");
    if (await firstControl.isVisible()) return;
    await section.getByRole("button").first().click();
    await expect(
        firstControl,
        "Clicking Advanced in the Game tool did not open it.",
    ).toBeVisible({ timeout: slowed(15000) });
}

/** Check or uncheck the checkbox that the element with this test id holds. */
async function setCheckbox(
    page: Page,
    testId: string,
    checked: boolean,
): Promise<void> {
    await toolboxFrame(page)
        .getByTestId(testId)
        .locator('input[type="checkbox"]')
        .setChecked(checked);
}

/**
 * On a game page in Start, set the page's settings with the controls of the Game tool's Advanced
 * part, as an author does, and wait until the page or its game records them. A setting that is left out keeps
 * what it had.
 */
export async function setGamePageSettings(
    page: Page,
    settings: IGamePageSettings,
): Promise<void> {
    await openAdvancedGameControls(page);
    const toolbox = toolboxFrame(page);
    if (settings.allowTriesPerTask !== undefined)
        await toolbox
            .getByTestId("game-setting-allowTriesPerTask")
            .fill(String(settings.allowTriesPerTask));
    for (const checkbox of [
        "showCheckButton",
        "tryAgainKeepsPlayersWork",
        "offerShowAnswer",
        "keepPlayerOnPageUntilFinished",
    ] as const) {
        const wanted = settings[checkbox];
        if (wanted !== undefined)
            await setCheckbox(page, `game-setting-${checkbox}`, wanted);
    }
    if (settings.addScoreTo !== undefined)
        await toolbox
            .getByTestId("game-setting-addScoreTo")
            .fill(settings.addScoreTo);
    if (settings.goToPageWhenFinished !== undefined) {
        await toolbox.getByTestId("game-setting-choosePage").click();
        await chooseLinkTarget(page, {
            pageIdInThisBook: settings.goToPageWhenFinished,
        });
    }
    await expect
        .poll(() => readGamePageSettings(page), {
            timeout: slowed(15000),
            message:
                "Neither the page nor its game recorded the settings made in the Game tool.",
        })
        .toMatchObject({ ...settings });
}

/** The settings of the page being edited: its own, and those of its game, which come first. */
async function readGamePageSettings(page: Page): Promise<IGamePageSettings> {
    const pageElement = editablePageFrame(page).locator(".bloom-page").first();
    const own = await pageElement.getAttribute("data-game-settings");
    const gameId = await pageElement.getAttribute("data-game");
    const { games } = await apiGetJson<{ games: Record<string, ISavedGame> }>(
        page,
        "editView/games",
    );
    return { ...JSON.parse(own ?? "{}"), ...games[gameId ?? ""]?.settings };
}

/**
 * The settings of one page of the book, its own and those of its game, as the book's file records them;
 * {} when there are none.
 */
export async function readSavedGamePageSettings(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<IGamePageSettings> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const settings = await editablePageFrame(page).evaluate(
        (saved) => {
            const bookPage = new DOMParser()
                .parseFromString(saved.html, "text/html")
                .getElementById(saved.pageId);
            if (!bookPage)
                throw new Error(
                    `The saved book has no page with id ${saved.pageId}.`,
                );
            return bookPage.getAttribute("data-game-settings");
        },
        { html, pageId },
    );
    return {
        ...JSON.parse(settings ?? "{}"),
        ...readSavedGameOfPage(bookFolder, pageId).settings,
    };
}

/** What a piece's target takes, and what it asks for. */
export interface IGameTargetMarks {
    /** The target holds several pieces: any number, or at most this many. */
    holds?: "any" | number;
    /** The answer is right when the target holds this many of its own pieces. Needs `holds`. */
    count?: number;
    /** The target takes only its own pieces. */
    takesOnlyItsOwnPieces?: boolean;
}

/**
 * On a drag page in Start, select a piece and mark it, with the Game tool's Advanced controls, to
 * stay where the player drops it when no target takes it. Waits until the piece records the mark.
 */
export async function markPieceStaysWhereDropped(
    page: Page,
    draggableId: string,
): Promise<void> {
    const piece = gamePieces(page, draggableId).first();
    await selectCanvasElementAt(piece, `the piece ${draggableId}`);
    await openAdvancedGameControls(page);
    await setCheckbox(page, "game-mark-pieceStaysWhereDropped", true);
    await expect(
        piece,
        "The control in the Game tool did not mark the piece.",
    ).toHaveAttribute("data-drop-anywhere", /.*/, { timeout: slowed(15000) });
}

/** Wait until an attribute of the target of `draggableId` has the value given. */
async function expectTargetMark(
    target: Locator,
    attribute: string,
    value: string,
): Promise<void> {
    await expect(
        target,
        `The control in the Game tool did not write ${attribute} on the target.`,
    ).toHaveAttribute(attribute, value, { timeout: slowed(15000) });
}

/**
 * On a drag page in Start, select a piece and mark its target with the controls of the Game tool's
 * Advanced part, as an author does. Waits until the target records each mark.
 */
export async function markTargetOfPiece(
    page: Page,
    draggableId: string,
    marks: IGameTargetMarks,
): Promise<void> {
    await selectCanvasElementAt(
        gamePieces(page, draggableId).first(),
        `the piece ${draggableId}`,
    );
    await openAdvancedGameControls(page);
    const toolbox = toolboxFrame(page);
    const target = gameTarget(page, draggableId);
    if (marks.holds !== undefined) {
        await setCheckbox(page, "game-mark-targetHoldsSeveral", true);
        if (marks.holds !== "any")
            await toolbox
                .getByTestId("game-mark-targetHolds")
                .fill(String(marks.holds));
        await expectTargetMark(target, "data-target-holds", `${marks.holds}`);
    }
    if (marks.count !== undefined) {
        await setCheckbox(page, "game-mark-targetCountIsAnswer", true);
        await toolbox
            .getByTestId("game-mark-targetCount")
            .fill(String(marks.count));
        await expectTargetMark(target, "data-target-count", `${marks.count}`);
    }
    if (marks.takesOnlyItsOwnPieces) {
        await setCheckbox(page, "game-mark-targetTakesOnlyItsOwnPieces", true);
        await expectTargetMark(target, "data-target-accepts", draggableId);
    }
}

/**
 * On a drag page in Start, press "Add another piece for this target" until the target of
 * `draggableId`, which must hold several pieces (markTargetOfPiece), has `total` pieces of its own.
 * Bloom puts each new piece a little off the last one and in front of it. The piece must still be
 * selected, as markTargetOfPiece leaves it.
 */
export async function addPiecesForTarget(
    page: Page,
    draggableId: string,
    total: number,
): Promise<void> {
    const pieces = gamePieces(page, draggableId);
    for (let n = await pieces.count(); n < total; n++) {
        await toolboxFrame(page)
            .getByTestId("game-mark-addAnotherPiece")
            .click();
        await expect(
            pieces,
            '"Add another piece for this target" did not add a piece.',
        ).toHaveCount(n + 1, { timeout: slowed(15000) });
    }
}
