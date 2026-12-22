// What the author does to a multiple-choice game page: which canvas elements are answer choices,
// which choices are right, whether the reader may choose one answer or several, and whether the
// choices show a radio button or checkbox. Everything here only changes classes and attributes in
// the page's DOM, so it can be tested without the UI. (multipleChoiceRuntime.ts in bloom-player is
// the play side.)
//
// The markup:
// - The page's data-choice-mode is "single" or "multiple"; absent means single.
// - The page's data-show-choice-markers is "false" when the choices show no radio button or
//   checkbox; "true" or absent means they show one.
// - A canvas element with the class game-choice is an answer choice; a right answer also has
//   game-choice-correct. Canvas elements without game-choice are plain page content.
// - The text of every text answer choice has the one style GameAnswer-style, so that changing it in
//   the Format dialog changes all the answers. A text item that is not a choice has the style that
//   the Game tool gives plain text (GameTextMediumCenter-style).

import type { StyleDefnProps } from "../../StyleEditor/StyleEditor";

export const kGameChoiceClass = "game-choice";
export const kGameChoiceCorrectClass = "game-choice-correct";
export const kChoiceModeAttribute = "data-choice-mode";
export const kShowChoiceMarkersAttribute = "data-show-choice-markers";

// The style of the text of an answer choice, without the "-style" suffix.
export const kGameAnswerStyleName = "GameAnswer";
// The style the Game tool gives a plain text item on a game page, without the "-style" suffix.
export const kPlainGameTextStyleName = "GameTextMediumCenter";
// The look GameAnswer-style starts with in a book that has no rule for it yet. Games.html defines the
// same rule, which a book gets when a game page is added to it.
export const kGameAnswerStyleDefaults: StyleDefnProps = {
    fontSize: "30pt",
    lineHeight: "1",
    textAlign: "start",
};

export type ChoiceMode = "single" | "multiple";

// The kinds of item in the Game tool's palette on a multiple-choice page.
export type MultipleChoicePaletteItem =
    | "image"
    | "text"
    | "video"
    | "gif"
    | "rectangle";

// Whether an item dropped from the palette of a multiple-choice page starts as an answer choice. The
// page already has its question, so what an author adds most is answers: a text, picture or video
// starts as one, and the author unchecks "Answer choice" in its menu when it is only content. A GIF
// or a rectangle is more often decoration, so it starts as plain content.
export function paletteItemStartsAsChoice(
    item: MultipleChoicePaletteItem,
): boolean {
    return item === "image" || item === "text" || item === "video";
}

// Whether the reader of this page may choose one answer ("single") or several ("multiple").
export function getChoiceMode(page: HTMLElement): ChoiceMode {
    return page.getAttribute(kChoiceModeAttribute) === "multiple"
        ? "multiple"
        : "single";
}

// Sets whether the reader may choose one answer or several. Switching to single while more than one
// choice is marked right keeps only the first of them (in page order) right, since a single-choice
// game can have only one right answer.
export function setChoiceMode(page: HTMLElement, mode: ChoiceMode): void {
    page.setAttribute(kChoiceModeAttribute, mode);
    if (mode === "single") {
        getCorrectChoices(page)
            .slice(1)
            .forEach((choice) =>
                choice.classList.remove(kGameChoiceCorrectClass),
            );
    }
}

// Whether the choices on this page show a radio button or checkbox (drawn by CSS).
export function getShowChoiceMarkers(page: HTMLElement): boolean {
    return page.getAttribute(kShowChoiceMarkersAttribute) !== "false";
}

// Sets whether the choices on this page show a radio button or checkbox.
export function setShowChoiceMarkers(page: HTMLElement, show: boolean): void {
    page.setAttribute(kShowChoiceMarkersAttribute, show ? "true" : "false");
}

// True if the canvas element is an answer choice.
export function isGameChoice(canvasElement: HTMLElement): boolean {
    return canvasElement.classList.contains(kGameChoiceClass);
}

// True if the canvas element is an answer choice that is marked as a right answer.
export function isCorrectGameChoice(canvasElement: HTMLElement): boolean {
    return (
        isGameChoice(canvasElement) &&
        canvasElement.classList.contains(kGameChoiceCorrectClass)
    );
}

// Makes the canvas element an answer choice, or, if it is one, plain page content again. A canvas
// element that stops being a choice also stops being a right answer. Its text, if it has any, gets
// the answer style when it becomes a choice, and the plain game text style when it stops being one.
export function toggleGameChoice(canvasElement: HTMLElement): void {
    if (isGameChoice(canvasElement)) {
        canvasElement.classList.remove(
            kGameChoiceClass,
            kGameChoiceCorrectClass,
        );
        setPlainTextStyle(canvasElement);
    } else {
        canvasElement.classList.add(kGameChoiceClass);
        setAnswerTextStyle(canvasElement);
    }
}

// Gives every text box in the canvas element GameAnswer-style in place of the style it has.
export function setAnswerTextStyle(canvasElement: HTMLElement): void {
    getEditables(canvasElement).forEach((editable) => {
        Array.from(editable.classList)
            .filter((className) => className.endsWith("-style"))
            .forEach((className) => editable.classList.remove(className));
        editable.classList.add(kGameAnswerStyleName + "-style");
    });
}

// Gives every text box in the canvas element that has GameAnswer-style the plain game text style
// instead. A text box with some other style keeps it: the author chose that one.
function setPlainTextStyle(canvasElement: HTMLElement): void {
    getEditables(canvasElement).forEach((editable) => {
        if (editable.classList.contains(kGameAnswerStyleName + "-style")) {
            editable.classList.replace(
                kGameAnswerStyleName + "-style",
                kPlainGameTextStyleName + "-style",
            );
        }
    });
}

// True if some text box in the canvas element has GameAnswer-style.
export function hasAnswerTextStyle(canvasElement: HTMLElement): boolean {
    return getEditables(canvasElement).some((editable) =>
        editable.classList.contains(kGameAnswerStyleName + "-style"),
    );
}

function getEditables(canvasElement: HTMLElement): HTMLElement[] {
    return Array.from(
        canvasElement.querySelectorAll<HTMLElement>(".bloom-editable"),
    );
}

// Marks the answer choice as a right answer, or, if it is one, as a wrong one. On a single-choice
// page, marking one choice right marks every other choice wrong.
export function toggleGameChoiceCorrect(choice: HTMLElement): void {
    if (!isGameChoice(choice)) {
        throw new Error(
            "toggleGameChoiceCorrect was called on a canvas element that is not an answer choice",
        );
    }
    if (choice.classList.contains(kGameChoiceCorrectClass)) {
        choice.classList.remove(kGameChoiceCorrectClass);
        return;
    }
    const page = getPage(choice);
    if (getChoiceMode(page) === "single") {
        getCorrectChoices(page).forEach((other) =>
            other.classList.remove(kGameChoiceCorrectClass),
        );
    }
    choice.classList.add(kGameChoiceCorrectClass);
}

// Duplicating a canvas element does not copy these classes, so the duplicate of an answer choice is
// made a choice here too, with its text in the answer style. It is a right answer if the original
// is, except on a single-choice page, where that would make a second right answer.
export function copyChoiceToDuplicate(
    original: HTMLElement,
    duplicate: HTMLElement,
): void {
    if (!isGameChoice(original)) {
        return;
    }
    duplicate.classList.add(kGameChoiceClass);
    setAnswerTextStyle(duplicate);
    if (
        isCorrectGameChoice(original) &&
        getChoiceMode(getPage(original)) === "multiple"
    ) {
        duplicate.classList.add(kGameChoiceCorrectClass);
    } else {
        duplicate.classList.remove(kGameChoiceCorrectClass);
    }
}

// The answer choices on the page that are marked right, in page order.
function getCorrectChoices(page: HTMLElement): HTMLElement[] {
    return Array.from(
        page.querySelectorAll<HTMLElement>(
            `.bloom-canvas-element.${kGameChoiceClass}.${kGameChoiceCorrectClass}`,
        ),
    );
}

function getPage(canvasElement: HTMLElement): HTMLElement {
    // Not instanceof HTMLElement: the page may be in a different iframe from this code.
    const page = canvasElement.closest(".bloom-page") as HTMLElement | null;
    if (!page) {
        throw new Error("The canvas element is not on a page");
    }
    return page;
}
