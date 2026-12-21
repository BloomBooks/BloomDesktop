// Set up and play the Game tool's multiple-choice pages of the Games template: "Multiple Choice
// with Text", "Multiple Choice with Pictures", "Choose Word from Image" and "Choose Image from
// Word". Every one is a canvas page with data-activity="multiple-choice" (multipleChoiceAuthoring.ts
// describes the markup):
// - an answer choice is a canvas element with the class game-choice, and a right answer also has
//   game-choice-correct;
// - the page's data-choice-mode is "single" (the reader picks one answer) or "multiple" (one or
//   more);
// - in Start the author marks a choice right by clicking its radio button or checkbox, or, on a
//   page that shows none (data-show-choice-markers="false"), the check that shows in the choice's
//   upper-left corner while the mouse is over the page. Both are ::before pseudo-elements, so a
//   click on one is found by where it lands (choiceMarkerClicks.ts), and so is made here at that
//   place with the real mouse;
// - in Play, bloom-player's multipleChoiceRuntime.ts plays the page: a tap on a choice selects it
//   (game-choice-selected), and the Check, Try Again and Show Answer buttons work as in the drag
//   games, setting drag-activity-correct, drag-activity-wrong or drag-activity-solution on the
//   page's parent.
//
// A choice is named by its index among the page's choices, in document order, which is the order
// the template lists them in and the order a test fills them in.

import { expect, type Locator, type Page } from "@playwright/test";
import * as fs from "fs";
import { bookHtmlPath } from "./bookHtml";
import { editablePageFrame, typeInGroup } from "./bookMaking";
import { makeBookWithGamePage, type IBookWithGamePage } from "./games";
import {
    expectCanvasElementSelected,
    typeInCanvasElement,
} from "./canvasElements";
import { chooseImageFile } from "./images";
import { realClick, realClickAt } from "./realClick";
import { toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** The labels in the Add Page dialog of the Games template's multiple-choice pages. */
export type MultipleChoicePageLabel =
    | "Multiple Choice with Text"
    | "Multiple Choice with Pictures"
    | "Choose Word from Image"
    | "Choose Image from Word";

/** The language the tests' collections write in. */
const LANG = "en";

const CHOICE = ".bloom-canvas-element.game-choice";

/** The answer choices of the page being edited, in document order. */
function choices(page: Page): Locator {
    return editablePageFrame(page).locator(`.bloom-page ${CHOICE}`);
}

/** One answer choice of the page being edited, by its index among the choices. */
export function choice(page: Page, index: number): Locator {
    return choices(page).nth(index);
}

/**
 * Make a book from Basic Book with one multiple-choice page, the version the Add Page dialog offers
 * in a portrait book, and show it in Start with the Game tool open. Needs a collection whose
 * subscription includes games.
 */
export async function makeBookWithMultipleChoicePage(
    page: Page,
    label: MultipleChoicePageLabel,
): Promise<IBookWithGamePage> {
    const book = await makeBookWithGamePage(page, label, "portrait");
    await expect(
        choices(page).first(),
        `The "${label}" page shows no answer choices.`,
    ).toBeVisible({ timeout: slowed(30000) });
    return book;
}

/** Type the question at the top of the page being edited. */
export async function typeQuestion(page: Page, text: string): Promise<void> {
    await typeInGroup(
        page,
        ".bloom-passive-element .bloom-translationGroup",
        LANG,
        text,
    );
}

/** Type the words of the text choices of the page being edited, one for each, in order. */
export async function typeChoiceTexts(
    page: Page,
    texts: string[],
): Promise<void> {
    for (const [index, text] of texts.entries())
        await typeInTextItem(
            page,
            choice(page, index),
            `choice ${index}`,
            text,
        );
}

/**
 * Select a canvas element that holds text by clicking it, then click into its text and type
 * `text`, as an author does: the first click on a game page's text item selects the item, and
 * only a click on the selected item puts the caret in its text. The first click goes to the item's
 * right end (clickRightEnd says why).
 */
async function typeInTextItem(
    page: Page,
    item: Locator,
    what: string,
    text: string,
): Promise<void> {
    await clickRightEnd(page, item, what);
    await expectCanvasElementSelected(
        item,
        `Clicking ${what} did not select it.`,
    );
    await typeInCanvasElement(page, text);
}

/**
 * Click an item of the page near its right end, halfway down, with the real mouse. A test clicks
 * there rather than in the middle because the toolbar of the item selected before sits below that
 * item, over the middle of the next one down, and an author clicks the part they can see.
 */
async function clickRightEnd(
    page: Page,
    item: Locator,
    what: string,
): Promise<void> {
    await item.waitFor({ state: "visible", timeout: slowed(30000) });
    const box = await item.boundingBox();
    if (!box) throw new Error(`${what} has no box on screen.`);
    await realClickAt(page, box.x + box.width * 0.9, box.y + box.height / 2);
}

/** Put pictures into the picture choices of the page being edited, one file for each, in order. */
export async function chooseChoicePictures(
    page: Page,
    filePaths: string[],
): Promise<void> {
    for (const [index, filePath] of filePaths.entries()) {
        await chooseImageFile(page, filePath, choice(page, index));
        await waitForBoxToSettle(choice(page, index), `choice ${index}`);
    }
}

/**
 * Wait until the box of `item` stops changing: the same in two readings in a row. Once a picture
 * has loaded, Bloom fits the size of the canvas element that holds it to the picture's shape, and a
 * click aimed at the corner of the element before that lands where the corner used to be.
 */
async function waitForBoxToSettle(item: Locator, what: string): Promise<void> {
    let last = "";
    await expect
        .poll(
            async () => {
                const box = JSON.stringify(await item.boundingBox());
                const same = box === last;
                last = box;
                return same;
            },
            {
                timeout: slowed(15000),
                message: `The box of ${what} never stopped changing.`,
            },
        )
        .toBe(true);
}

/**
 * Type the word that the reader of a "Choose Image from Word" page matches a picture to: the text
 * box of the page that is neither the question nor a choice.
 */
export async function typeWordToMatch(page: Page, word: string): Promise<void> {
    await typeInTextItem(
        page,
        editablePageFrame(page).locator(
            ".bloom-canvas-element.bloom-noAutoHeight:not(.game-choice)",
        ),
        "the word to match",
        word,
    );
}

/**
 * Put a picture into the picture that the reader of a "Choose Word from Image" page matches a word
 * to: the picture of the page that is neither its background nor a choice nor feedback.
 */
export async function choosePictureToMatch(
    page: Page,
    filePath: string,
): Promise<void> {
    await chooseImageFile(
        page,
        filePath,
        editablePageFrame(page).locator(
            ".bloom-canvas-element:not(.game-choice, .bloom-backgroundImage, .drag-item-correct, .drag-item-wrong):has(.bloom-imageContainer)",
        ),
    );
}

/** The indexes of the choices of the page being edited that are marked as right answers. */
export async function getRightChoices(page: Page): Promise<number[]> {
    return choices(page).evaluateAll((elements) =>
        elements
            .map((e, i) =>
                e.classList.contains("game-choice-correct") ? i : -1,
            )
            .filter((i) => i >= 0),
    );
}

/**
 * In Start, click the control that marks a choice right or wrong, with the real mouse, as an author
 * does: the choice's radio button or checkbox, or, where the page shows none, the check in its
 * upper-left corner, which shows once the mouse is over the page. Waits until the click has
 * switched whether the choice is a right answer.
 */
export async function clickRightAnswerControl(
    page: Page,
    index: number,
): Promise<void> {
    const target = choice(page, index);
    const wasRight = (await getRightChoices(page)).includes(index);
    // The toolbar of the selected item can lie over another choice's control, and then takes the
    // click. Clicking on a game page always selects something (its background is a picture), so
    // an author gets the toolbar out of the way by selecting this choice first, by its right end:
    // a choice's toolbar sits below it, clear of its own control. That click also puts the mouse
    // over the page, which the corner check needs to show.
    await target.scrollIntoViewIfNeeded({ timeout: slowed(15000) });
    if ((await target.getAttribute("data-bloom-active")) !== "true") {
        await clickRightEnd(page, target, `choice ${index}`);
        await expectCanvasElementSelected(
            target,
            `Clicking choice ${index} did not select it.`,
        );
    } else {
        const box = await target.boundingBox();
        if (!box) throw new Error(`Choice ${index} has no box on screen.`);
        await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, {
            steps: 5,
        });
    }
    const offset = await target.evaluate((choiceElement: HTMLElement) => {
        const hosts = [
            choiceElement,
            ...Array.from(
                choiceElement.querySelectorAll<HTMLElement>(
                    ":scope > .bloom-translationGroup > .bloom-editable.bloom-visibility-code-on > p:first-of-type",
                ),
            ).slice(0, 1),
        ];
        const choiceRect = choiceElement.getBoundingClientRect();
        for (const host of hosts) {
            const style = getComputedStyle(host, "::before");
            if (
                style.display === "none" ||
                style.content === "none" ||
                style.content === "normal" ||
                style.position !== "absolute"
            )
                continue;
            const hostRect = host.getBoundingClientRect();
            const scale = host.offsetWidth
                ? hostRect.width / host.offsetWidth
                : 1;
            const left =
                hostRect.left +
                (host.clientLeft + parseFloat(style.left)) * scale;
            const top =
                hostRect.top + (host.clientTop + parseFloat(style.top)) * scale;
            const clientX = left + (parseFloat(style.width) * scale) / 2;
            const clientY = top + (parseFloat(style.height) * scale) / 2;
            // What a click there reaches, for the failure message.
            const hit = choiceElement.ownerDocument.elementFromPoint(
                clientX,
                clientY,
            );
            return {
                x: clientX - choiceRect.left,
                y: clientY - choiceRect.top,
                hit: hit
                    ? `${hit.tagName.toLowerCase()}.${Array.from(hit.classList).join(".")}`
                    : "nothing",
            };
        }
        return undefined;
    });
    if (!offset)
        throw new Error(
            `Choice ${index} shows no control to mark it right (no radio button, checkbox or corner check).`,
        );
    const box = await target.boundingBox();
    if (!box) throw new Error(`Choice ${index} has no box on screen.`);
    await realClickAt(page, box.x + offset.x, box.y + offset.y);
    await expect
        .poll(async () => (await getRightChoices(page)).includes(index), {
            timeout: slowed(15000),
            message: `Clicking the control of choice ${index} did not mark it ${wasRight ? "wrong" : "right"}. The click went to ${offset.hit}.`,
        })
        .toBe(!wasRight);
}

/** What the reader of the page may choose: one answer, or one or more. */
export type ChoiceMode = "single" | "multiple";

/**
 * In Start, choose in the Game tool whether the reader picks one answer ("single") or one or more
 * ("multiple"), and wait until the page records it.
 */
export async function chooseChoiceMode(
    page: Page,
    mode: ChoiceMode,
): Promise<void> {
    await toolboxFrame(page)
        .getByTestId("multiple-choice-options")
        .locator(`input[type="radio"][value="${mode}"]`)
        .check();
    await expect(
        editablePageFrame(page).locator(".bloom-page").first(),
        `Choosing "${mode}" in the Game tool did not set the page's choice mode.`,
    ).toHaveAttribute("data-choice-mode", mode, { timeout: slowed(15000) });
}

/** In Play, tap a choice with the real mouse, in its middle, as a reader does. */
export async function tapChoice(page: Page, index: number): Promise<void> {
    await realClick(choice(page, index));
}

/** The buttons of a game page in Play. */
export type GameButton = "Check" | "Try Again" | "Show Answer";

const kGameButtonClass: Record<GameButton, string> = {
    Check: "check-button",
    "Try Again": "try-again-button",
    "Show Answer": "show-correct-button",
};

/** In Play, press one of the page's game buttons with the real mouse. */
export async function pressGameButton(
    page: Page,
    button: GameButton,
): Promise<void> {
    await realClick(
        editablePageFrame(page).locator(
            `.bloom-page .${kGameButtonClass[button]}`,
        ),
    );
}

/** What a multiple-choice page in Play shows the reader. */
export interface IChoiceGameState {
    /** The indexes of the choices the reader has selected. */
    selected: number[];
    /**
     * What the page says of the answer: nothing yet ("none"), that it is right or wrong (after
     * Check), or the right answer (after Show Answer).
     */
    outcome: "none" | "right" | "wrong" | "answer shown";
    /**
     * Which feedback the page shows: the items the author made for a right answer (in the Correct
     * tab), for a wrong one (in the Wrong tab), both or neither.
     */
    feedback: Array<"correct" | "wrong">;
}

/** What the multiple-choice page being played shows the reader now. */
export async function getChoiceGameState(
    page: Page,
): Promise<IChoiceGameState> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate((pageElement) => {
            const parentClasses = pageElement.parentElement!.classList;
            let outcome: "none" | "right" | "wrong" | "answer shown" = "none";
            if (parentClasses.contains("drag-activity-solution"))
                outcome = "answer shown";
            else if (parentClasses.contains("drag-activity-correct"))
                outcome = "right";
            else if (parentClasses.contains("drag-activity-wrong"))
                outcome = "wrong";
            const isShown = (selector: string) =>
                Array.from(
                    pageElement.querySelectorAll<HTMLElement>(selector),
                ).some((e) =>
                    e.checkVisibility({
                        checkOpacity: true,
                        checkVisibilityCSS: true,
                    }),
                );
            const feedback: Array<"correct" | "wrong"> = [];
            if (isShown(".drag-item-correct")) feedback.push("correct");
            if (isShown(".drag-item-wrong")) feedback.push("wrong");
            const selected = Array.from(
                pageElement.querySelectorAll(
                    ".bloom-canvas-element.game-choice",
                ),
            )
                .map((e, i) =>
                    e.classList.contains("game-choice-selected") ? i : -1,
                )
                .filter((i) => i >= 0);
            return { selected, outcome, feedback };
        });
}

/**
 * Wait until the multiple-choice page being played shows `expected`, and fail with `message` if it
 * never does.
 */
export async function expectChoiceGameState(
    page: Page,
    expected: IChoiceGameState,
    message: string,
): Promise<void> {
    await expect
        .poll(() => getChoiceGameState(page), {
            timeout: slowed(15000),
            message,
        })
        .toEqual(expected);
}

/** One answer choice of a page as the book's file records it. */
export interface ISavedChoice {
    /** The choice's text, or "" for a picture. */
    text: string;
    /** True when the choice is marked as a right answer. */
    right: boolean;
    /** True when the choice carries Play's selection (game-choice-selected), which is never saved. */
    selected: boolean;
}

/** The answer choices of one page of the book, in order, as the book's file records them. */
export async function readSavedChoices(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<ISavedChoice[]> {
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
            return Array.from(
                bookPage.querySelectorAll(".bloom-canvas-element.game-choice"),
            ).map((e) => ({
                text: (e.textContent ?? "").trim(),
                right: e.classList.contains("game-choice-correct"),
                selected: e.classList.contains("game-choice-selected"),
            }));
        },
        { html, pageId },
    );
}
