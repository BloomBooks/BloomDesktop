import { describe, expect, test } from "vitest";
import {
    copyChoiceToDuplicate,
    getChoiceMode,
    getShowChoiceMarkers,
    isCorrectGameChoice,
    isGameChoice,
    paletteItemStartsAsChoice,
    setChoiceMode,
    setShowChoiceMarkers,
    toggleGameChoice,
    toggleGameChoiceCorrect,
} from "./multipleChoiceAuthoring";

// The author's side of a multiple-choice page: making canvas elements answer choices, marking the
// right ones, and the page's options.

function makePage(
    elementCount: number,
    choiceMode?: string,
): { page: HTMLElement; elements: HTMLElement[] } {
    const page = document.createElement("div");
    page.className = "bloom-page";
    page.setAttribute("data-activity", "multiple-choice");
    if (choiceMode) {
        page.setAttribute("data-choice-mode", choiceMode);
    }
    const elements: HTMLElement[] = [];
    for (let i = 0; i < elementCount; i++) {
        const element = document.createElement("div");
        element.className = "bloom-canvas-element";
        page.appendChild(element);
        elements.push(element);
    }
    document.body.appendChild(page);
    return { page, elements };
}

function makeChoices(page: HTMLElement, elements: HTMLElement[]) {
    elements.forEach((e) => toggleGameChoice(e));
    expect(
        elements.every((e) => isGameChoice(e)),
        "setup: every element is a choice",
    ).toBe(true);
    expect(page.querySelectorAll(".game-choice").length).toBe(elements.length);
}

describe("toggleGameChoice", () => {
    test("makes plain content an answer choice, and back", () => {
        const { elements } = makePage(1);
        const element = elements[0];
        expect(isGameChoice(element)).toBe(false);

        toggleGameChoice(element);
        expect(element.classList.contains("game-choice")).toBe(true);

        toggleGameChoice(element);
        expect(element.classList.contains("game-choice")).toBe(false);
    });

    test("a choice that stops being a choice stops being a right answer", () => {
        const { page, elements } = makePage(1);
        makeChoices(page, elements);
        toggleGameChoiceCorrect(elements[0]);
        expect(isCorrectGameChoice(elements[0])).toBe(true);

        toggleGameChoice(elements[0]);

        expect(elements[0].classList.contains("game-choice")).toBe(false);
        expect(elements[0].classList.contains("game-choice-correct")).toBe(
            false,
        );
    });
});

describe("toggleGameChoiceCorrect", () => {
    test("refuses an element that is not a choice", () => {
        const { elements } = makePage(1);
        expect(() => toggleGameChoiceCorrect(elements[0])).toThrow();
        expect(elements[0].classList.contains("game-choice-correct")).toBe(
            false,
        );
    });

    test("on a single-choice page, marking one right unmarks the others", () => {
        const { page, elements } = makePage(3);
        expect(getChoiceMode(page), "no attribute means single").toBe("single");
        makeChoices(page, elements);

        toggleGameChoiceCorrect(elements[0]);
        expect(isCorrectGameChoice(elements[0])).toBe(true);

        toggleGameChoiceCorrect(elements[2]);
        expect(isCorrectGameChoice(elements[0])).toBe(false);
        expect(isCorrectGameChoice(elements[1])).toBe(false);
        expect(isCorrectGameChoice(elements[2])).toBe(true);
    });

    test("on a multiple-choice page, several choices can be right", () => {
        const { page, elements } = makePage(3, "multiple");
        makeChoices(page, elements);

        toggleGameChoiceCorrect(elements[0]);
        toggleGameChoiceCorrect(elements[2]);

        expect(isCorrectGameChoice(elements[0])).toBe(true);
        expect(isCorrectGameChoice(elements[1])).toBe(false);
        expect(isCorrectGameChoice(elements[2])).toBe(true);
    });

    test("toggling a right answer again makes it wrong", () => {
        const { page, elements } = makePage(1, "multiple");
        makeChoices(page, elements);
        toggleGameChoiceCorrect(elements[0]);
        expect(isCorrectGameChoice(elements[0])).toBe(true);

        toggleGameChoiceCorrect(elements[0]);
        expect(isCorrectGameChoice(elements[0])).toBe(false);
    });
});

describe("setChoiceMode", () => {
    test("switching to single keeps only the first right answer", () => {
        const { page, elements } = makePage(3, "multiple");
        makeChoices(page, elements);
        toggleGameChoiceCorrect(elements[1]);
        toggleGameChoiceCorrect(elements[2]);
        expect(page.querySelectorAll(".game-choice-correct").length).toBe(2);

        setChoiceMode(page, "single");

        expect(page.getAttribute("data-choice-mode")).toBe("single");
        expect(isCorrectGameChoice(elements[0])).toBe(false);
        expect(isCorrectGameChoice(elements[1])).toBe(true);
        expect(isCorrectGameChoice(elements[2])).toBe(false);
    });

    test("switching to multiple keeps the right answers", () => {
        const { page, elements } = makePage(2);
        makeChoices(page, elements);
        toggleGameChoiceCorrect(elements[1]);

        setChoiceMode(page, "multiple");

        expect(getChoiceMode(page)).toBe("multiple");
        expect(isCorrectGameChoice(elements[1])).toBe(true);
    });
});

describe("setShowChoiceMarkers", () => {
    test("markers show unless the page says false", () => {
        const { page } = makePage(0);
        expect(getShowChoiceMarkers(page)).toBe(true);

        setShowChoiceMarkers(page, false);
        expect(page.getAttribute("data-show-choice-markers")).toBe("false");
        expect(getShowChoiceMarkers(page)).toBe(false);

        setShowChoiceMarkers(page, true);
        expect(getShowChoiceMarkers(page)).toBe(true);
    });
});

describe("copyChoiceToDuplicate", () => {
    function duplicateOf(page: HTMLElement): HTMLElement {
        // Like duplicateCanvasElement, the duplicate starts without the choice classes.
        const duplicate = document.createElement("div");
        duplicate.className = "bloom-canvas-element";
        page.appendChild(duplicate);
        return duplicate;
    }

    test("the duplicate of a wrong choice is a wrong choice", () => {
        const { page, elements } = makePage(1);
        makeChoices(page, elements);
        const duplicate = duplicateOf(page);

        copyChoiceToDuplicate(elements[0], duplicate);

        expect(isGameChoice(duplicate)).toBe(true);
        expect(isCorrectGameChoice(duplicate)).toBe(false);
    });

    test("on a single-choice page, the duplicate of the right answer is a wrong choice", () => {
        const { page, elements } = makePage(1);
        makeChoices(page, elements);
        toggleGameChoiceCorrect(elements[0]);
        const duplicate = duplicateOf(page);

        copyChoiceToDuplicate(elements[0], duplicate);

        expect(isGameChoice(duplicate)).toBe(true);
        expect(isCorrectGameChoice(duplicate)).toBe(false);
        expect(isCorrectGameChoice(elements[0])).toBe(true);
    });

    test("on a multiple-choice page, the duplicate of a right answer is right", () => {
        const { page, elements } = makePage(1, "multiple");
        makeChoices(page, elements);
        toggleGameChoiceCorrect(elements[0]);
        const duplicate = duplicateOf(page);

        copyChoiceToDuplicate(elements[0], duplicate);

        expect(isCorrectGameChoice(duplicate)).toBe(true);
    });

    test("the duplicate of plain content stays plain content", () => {
        const { page, elements } = makePage(1);
        const duplicate = duplicateOf(page);

        copyChoiceToDuplicate(elements[0], duplicate);

        expect(isGameChoice(duplicate)).toBe(false);
    });
});

// A canvas element holding one text box in the given style, as the Game tool's palette makes it.
function addTextElement(page: HTMLElement, styleClass: string): HTMLElement {
    const element = document.createElement("div");
    element.className = "bloom-canvas-element";
    const group = document.createElement("div");
    group.className = "bloom-translationGroup";
    const editable = document.createElement("div");
    editable.className = `bloom-editable ${styleClass} bloom-visibility-code-on`;
    group.appendChild(editable);
    element.appendChild(group);
    page.appendChild(element);
    return element;
}

function styleClassesOf(element: HTMLElement): string[] {
    const editable = element.querySelector(".bloom-editable");
    if (!editable) {
        throw new Error("setup: the element has no text box");
    }
    return Array.from(editable.classList).filter((c) => c.endsWith("-style"));
}

describe("the style of the text of an answer choice", () => {
    test("making a plain game text a choice gives it the answer style", () => {
        const { page } = makePage(0);
        const element = addTextElement(page, "GameTextMediumCenter-style");
        expect(styleClassesOf(element)).toEqual(["GameTextMediumCenter-style"]);

        toggleGameChoice(element);

        expect(isGameChoice(element)).toBe(true);
        expect(styleClassesOf(element)).toEqual(["GameAnswer-style"]);
    });

    test("a text in any other style also gets the answer style when it becomes a choice", () => {
        const { page } = makePage(0);
        const element = addTextElement(page, "Bubble-style");

        toggleGameChoice(element);

        expect(styleClassesOf(element)).toEqual(["GameAnswer-style"]);
    });

    test("a choice that stops being a choice gets the plain game text style", () => {
        const { page } = makePage(0);
        const element = addTextElement(page, "GameTextMediumCenter-style");
        toggleGameChoice(element);
        expect(styleClassesOf(element), "setup").toEqual(["GameAnswer-style"]);

        toggleGameChoice(element);

        expect(isGameChoice(element)).toBe(false);
        expect(styleClassesOf(element)).toEqual(["GameTextMediumCenter-style"]);
    });

    test("a choice whose author gave it another style keeps that style when it stops being a choice", () => {
        const { page } = makePage(0);
        const element = addTextElement(page, "MyOwn-style");
        element.classList.add("game-choice");

        toggleGameChoice(element);

        expect(isGameChoice(element)).toBe(false);
        expect(styleClassesOf(element)).toEqual(["MyOwn-style"]);
    });

    test("every language's text box gets the answer style", () => {
        const { page } = makePage(0);
        const element = addTextElement(page, "GameTextMediumCenter-style");
        const second = element
            .querySelector(".bloom-editable")!
            .cloneNode(true) as HTMLElement;
        element.querySelector(".bloom-translationGroup")!.appendChild(second);
        expect(element.querySelectorAll(".bloom-editable").length).toBe(2);

        toggleGameChoice(element);

        element
            .querySelectorAll(".bloom-editable")
            .forEach((editable) =>
                expect(editable.classList.contains("GameAnswer-style")).toBe(
                    true,
                ),
            );
    });

    test("a picture choice gets no text style", () => {
        const { page, elements } = makePage(1);
        const image = document.createElement("div");
        image.className = "bloom-imageContainer";
        elements[0].appendChild(image);

        toggleGameChoice(elements[0]);

        expect(isGameChoice(elements[0])).toBe(true);
        expect(page.querySelector(".GameAnswer-style")).toBeNull();
    });

    test("the duplicate of a text choice is in the answer style", () => {
        const { page } = makePage(0);
        const original = addTextElement(page, "GameTextMediumCenter-style");
        toggleGameChoice(original);
        // The duplicate's text box is a copy of the original's, but make sure the style is set even
        // if the copy came out in some other style.
        const duplicate = addTextElement(page, "Bubble-style");

        copyChoiceToDuplicate(original, duplicate);

        expect(isGameChoice(duplicate)).toBe(true);
        expect(styleClassesOf(duplicate)).toEqual(["GameAnswer-style"]);
    });

    test("the duplicate of plain text keeps its style", () => {
        const { page } = makePage(0);
        const original = addTextElement(page, "GameTextMediumCenter-style");
        const duplicate = addTextElement(page, "GameTextMediumCenter-style");

        copyChoiceToDuplicate(original, duplicate);

        expect(isGameChoice(duplicate)).toBe(false);
        expect(styleClassesOf(duplicate)).toEqual([
            "GameTextMediumCenter-style",
        ]);
    });
});

describe("paletteItemStartsAsChoice", () => {
    test.each([
        ["text", true],
        ["image", true],
        ["video", true],
        ["gif", false],
        ["rectangle", false],
    ] as const)("%s starts as a choice: %s", (item, expected) => {
        expect(paletteItemStartsAsChoice(item)).toBe(expected);
    });
});
