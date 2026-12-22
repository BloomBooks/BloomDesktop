import { afterEach, describe, expect, test } from "vitest";

import { buildCanvasElementControlRegistryContext } from "./buildCanvasElementControlRegistryContext";
import { canvasElementControlRegistry } from "./canvasElementControlRegistry";
import { getMenuSections } from "./canvasControlResolution";
import {
    ControlId,
    ICommandControlDefinition,
    IControlRuntime,
} from "./canvasControlTypes";
import { controlRegistry } from "./canvasControlRegistry";

// Which game commands the canvas element menu offers on a multiple-choice page and on a drag game
// page: "Answer choice" and "Correct answer" belong only to multiple choice, and the drag commands
// ("Draggable", "Part of the right answer") only to the drag games.

type Kind =
    | "text"
    | "image"
    | "gif"
    | "video"
    | "rectangle"
    | "backgroundImage";

// Every kind of item the Game tool's palette can add to a multiple-choice page.
const kPaletteKinds: Kind[] = ["text", "image", "gif", "video", "rectangle"];

function makeCanvasElement(
    kind: Kind,
    activity: string,
    classes: string[] = [],
): HTMLElement {
    const page = document.createElement("div");
    page.className = "bloom-page";
    page.setAttribute("data-activity", activity);
    page.setAttribute("data-tool-id", "game");

    const canvasElement = document.createElement("div");
    canvasElement.className = "bloom-canvas-element";
    canvasElement.classList.add(...classes);
    if (kind === "text") {
        const editable = document.createElement("div");
        editable.className = "bloom-editable normal-style";
        canvasElement.appendChild(editable);
    } else if (kind === "video") {
        const container = document.createElement("div");
        container.className = "bloom-videoContainer";
        canvasElement.appendChild(container);
    } else if (kind === "rectangle") {
        const rectangle = document.createElement("div");
        rectangle.className = "bloom-rectangle";
        canvasElement.appendChild(rectangle);
    } else {
        if (kind === "gif") {
            canvasElement.classList.add("bloom-gif");
        }
        const container = document.createElement("div");
        container.className = "bloom-imageContainer";
        container.appendChild(document.createElement("img"));
        canvasElement.appendChild(container);
        if (kind === "backgroundImage") {
            canvasElement.classList.add("bloom-backgroundImage");
        }
    }
    page.appendChild(canvasElement);
    document.body.appendChild(page);
    return canvasElement;
}

// The ids of the commands in the element's menu, resolved as CanvasElementContextControls does.
function menuIdsFor(canvasElement: HTMLElement): ControlId[] {
    const ctx = buildCanvasElementControlRegistryContext(canvasElement);
    const configuration = canvasElementControlRegistry[ctx.elementType];
    return getMenuSections(configuration, ctx)
        .flat()
        .map((resolved) => resolved.control.id);
}

describe("multiple-choice commands in the canvas element menu", () => {
    test("setup: the helper builds the element types we mean to test", () => {
        const typeOf = (kind: Kind) =>
            buildCanvasElementControlRegistryContext(
                makeCanvasElement(kind, "multiple-choice"),
            ).elementType;
        expect(typeOf("text")).toBe("speech");
        expect(typeOf("image")).toBe("image");
        expect(typeOf("gif")).toBe("image");
        expect(typeOf("video")).toBe("video");
        expect(typeOf("rectangle")).toBe("rectangle");
    });

    test.each<Kind>(kPaletteKinds)(
        "a %s item on a multiple-choice page offers Answer choice but not Correct answer",
        (kind) => {
            const ids = menuIdsFor(makeCanvasElement(kind, "multiple-choice"));
            expect(ids).toContain("toggleGameChoice");
            expect(ids).not.toContain("toggleGameChoiceCorrect");
        },
    );

    test.each<Kind>(kPaletteKinds)(
        "an answer choice (%s) also offers Correct answer",
        (kind) => {
            const ids = menuIdsFor(
                makeCanvasElement(kind, "multiple-choice", ["game-choice"]),
            );
            expect(ids).toContain("toggleGameChoice");
            expect(ids).toContain("toggleGameChoiceCorrect");
        },
    );

    test.each<Kind>(kPaletteKinds)(
        "a %s item on a multiple-choice page offers none of the drag commands",
        (kind) => {
            const ids = menuIdsFor(makeCanvasElement(kind, "multiple-choice"));
            expect(ids).not.toContain("toggleDraggable");
            expect(ids).not.toContain("togglePartOfRightAnswer");
        },
    );

    test("the background image cannot be an answer choice", () => {
        const ids = menuIdsFor(
            makeCanvasElement("backgroundImage", "multiple-choice"),
        );
        expect(ids).not.toContain("toggleGameChoice");
    });

    test("an item that shows only on the Correct screen cannot be an answer choice", () => {
        const ids = menuIdsFor(
            makeCanvasElement("image", "multiple-choice", [
                "drag-item-correct",
            ]),
        );
        expect(ids).not.toContain("toggleGameChoice");
    });

    test.each<Kind>(kPaletteKinds)(
        "a %s item on a drag game page offers none of the multiple-choice commands",
        (kind) => {
            const ids = menuIdsFor(
                makeCanvasElement(kind, "drag-image-to-target"),
            );
            expect(ids).not.toContain("toggleGameChoice");
            expect(ids).not.toContain("toggleGameChoiceCorrect");
        },
    );

    test.each<Kind>(["text", "image"])(
        "a %s item on a drag game page offers the drag commands but not the multiple-choice ones",
        (kind) => {
            const ids = menuIdsFor(
                makeCanvasElement(kind, "drag-image-to-target"),
            );
            expect(ids).toContain("toggleDraggable");
            expect(ids).not.toContain("toggleGameChoice");
            expect(ids).not.toContain("toggleGameChoiceCorrect");
        },
    );

    test("an item on an ordinary page offers no game commands", () => {
        const ids = menuIdsFor(makeCanvasElement("image", ""));
        expect(ids).not.toContain("toggleGameChoice");
        expect(ids).not.toContain("toggleDraggable");
    });

    test("the context marks a multiple-choice page as a canvas game that is not a drag game", () => {
        const ctx = buildCanvasElementControlRegistryContext(
            makeCanvasElement("text", "multiple-choice"),
        );
        expect(ctx.isInCanvasGame).toBe(true);
        expect(ctx.isInDraggableGame).toBe(false);
        expect(ctx.canToggleDraggability).toBe(false);
    });
});

// The rule for GameAnswer-style in the document's userModifiedStyles, where a book keeps the styles
// the author can change in the Format dialog.
function answerStyleRule(): CSSStyleRule | undefined {
    const sheet = Array.from(document.styleSheets).find(
        (candidate) =>
            (candidate.ownerNode as HTMLElement).title === "userModifiedStyles",
    );
    return Array.from(sheet?.cssRules ?? []).find(
        (rule) =>
            rule instanceof CSSStyleRule &&
            rule.selectorText === ".GameAnswer-style",
    ) as CSSStyleRule | undefined;
}

describe("the Answer choice command", () => {
    afterEach(() => {
        document
            .querySelectorAll("style[title='userModifiedStyles']")
            .forEach((style) => style.remove());
    });

    function runAnswerChoiceCommand(canvasElement: HTMLElement) {
        const ctx = buildCanvasElementControlRegistryContext(canvasElement);
        const command =
            controlRegistry.toggleGameChoice as ICommandControlDefinition;
        void command.action(ctx, {} as IControlRuntime);
    }

    test("on a text item, it gives the text the answer style, and the book a rule for that style", () => {
        const element = makeCanvasElement("text", "multiple-choice");
        const editable = element.querySelector(".bloom-editable")!;
        expect(editable.classList.contains("normal-style"), "setup").toBe(true);
        expect(answerStyleRule(), "setup: no rule yet").toBeUndefined();

        runAnswerChoiceCommand(element);

        expect(element.classList.contains("game-choice")).toBe(true);
        expect(editable.classList.contains("GameAnswer-style")).toBe(true);
        expect(editable.classList.contains("normal-style")).toBe(false);
        expect(answerStyleRule()?.style.getPropertyValue("font-size")).toBe(
            "30pt",
        );
    });

    test("it leaves alone a rule for the answer style that the book already has", () => {
        const style = document.createElement("style");
        style.title = "userModifiedStyles";
        style.textContent = ".GameAnswer-style { font-size: 12pt !important; }";
        document.head.appendChild(style);
        expect(answerStyleRule()?.style.getPropertyValue("font-size")).toBe(
            "12pt",
        );

        runAnswerChoiceCommand(makeCanvasElement("text", "multiple-choice"));

        expect(answerStyleRule()?.style.getPropertyValue("font-size")).toBe(
            "12pt",
        );
    });

    test("unchecking it on a text answer gives the text the plain game text style", () => {
        const element = makeCanvasElement("text", "multiple-choice");
        runAnswerChoiceCommand(element);
        expect(element.classList.contains("game-choice"), "setup").toBe(true);

        runAnswerChoiceCommand(element);

        const editable = element.querySelector(".bloom-editable")!;
        expect(element.classList.contains("game-choice")).toBe(false);
        expect(editable.classList.contains("GameTextMediumCenter-style")).toBe(
            true,
        );
        expect(editable.classList.contains("GameAnswer-style")).toBe(false);
    });

    test.each<Kind>(["image", "gif", "video", "rectangle"])(
        "on a %s item, it needs no text style",
        (kind) => {
            const element = makeCanvasElement(kind, "multiple-choice");

            runAnswerChoiceCommand(element);

            expect(element.classList.contains("game-choice")).toBe(true);
            expect(answerStyleRule()).toBeUndefined();
        },
    );
});

describe("the Draggable command", () => {
    test("turned off, it also takes away the mark that only a piece has", () => {
        const element = makeCanvasElement("image", "drag-image-to-target");
        element.setAttribute("data-draggable-id", "bean");
        element.setAttribute("data-drop-anywhere", "");
        const ctx = buildCanvasElementControlRegistryContext(element);
        const command =
            controlRegistry.toggleDraggable as ICommandControlDefinition;

        void command.action(ctx, {} as IControlRuntime);

        expect(element.hasAttribute("data-draggable-id")).toBe(false);
        expect(element.hasAttribute("data-drop-anywhere")).toBe(false);
    });
});

describe("a target that several pieces share", () => {
    function makeTwoPiecesForOneTarget() {
        const piece = makeCanvasElement("image", "drag-image-to-target");
        piece.setAttribute("data-draggable-id", "bean");
        const other = piece.cloneNode(true) as HTMLElement;
        piece.parentElement!.appendChild(other);
        const target = document.createElement("div");
        target.setAttribute("data-target-of", "bean");
        piece.parentElement!.appendChild(target);
        return { piece, other, target };
    }
    const run = (id: string, element: HTMLElement) => {
        const command = controlRegistry[id] as ICommandControlDefinition;
        void command.action(
            buildCanvasElementControlRegistryContext(element),
            {} as IControlRuntime,
        );
    };

    test("stays when one piece stops being Draggable", () => {
        const { piece, other, target } = makeTwoPiecesForOneTarget();

        run("toggleDraggable", piece);

        expect(piece.hasAttribute("data-draggable-id")).toBe(false);
        expect(target.isConnected).toBe(true);
        expect(other.getAttribute("data-draggable-id")).toBe("bean");
    });

    test("stays when one piece stops being part of the right answer, which gets an id of its own", () => {
        const { piece, other, target } = makeTwoPiecesForOneTarget();

        run("togglePartOfRightAnswer", piece);

        expect(target.isConnected).toBe(true);
        expect(other.getAttribute("data-draggable-id")).toBe("bean");
        expect(piece.getAttribute("data-draggable-id")).not.toBe("bean");
        expect(piece.getAttribute("data-draggable-id")).toBeTruthy();
    });

    test("has its count lowered to the pieces that are left", () => {
        const { piece, target } = makeTwoPiecesForOneTarget();
        target.setAttribute("data-target-holds", "any");
        target.setAttribute("data-target-count", "2");

        run("toggleDraggable", piece);

        expect(target.getAttribute("data-target-count")).toBe("1");
    });

    // With a target for each of the two pieces, the pieces are interchangeable.
    function makeInterchangeablePieces() {
        const { piece, other, target } = makeTwoPiecesForOneTarget();
        const otherTarget = target.cloneNode(true) as HTMLElement;
        target.after(otherTarget);
        return { piece, other, target, otherTarget };
    }

    test("goes with its piece, when each interchangeable piece has its own", () => {
        const { piece, other, target, otherTarget } =
            makeInterchangeablePieces();

        run("toggleDraggable", other);

        expect(otherTarget.isConnected).toBe(false);
        expect(target.isConnected).toBe(true);
        expect(piece.getAttribute("data-draggable-id")).toBe("bean");
    });

    test("goes with an interchangeable piece that stops being part of the right answer, which is then wrong in the others", () => {
        const { piece, other, target, otherTarget } =
            makeInterchangeablePieces();

        run("togglePartOfRightAnswer", piece);

        expect(target.isConnected).toBe(false);
        expect(otherTarget.isConnected).toBe(true);
        expect(other.getAttribute("data-draggable-id")).toBe("bean");
        expect(piece.getAttribute("data-draggable-id")).toBeTruthy();
        expect(piece.getAttribute("data-draggable-id")).not.toBe("bean");
    });
});

describe("The player can move this", () => {
    const run = (element: HTMLElement) => {
        const command =
            controlRegistry.togglePlayerCanMove as ICommandControlDefinition;
        void command.action(
            buildCanvasElementControlRegistryContext(element),
            {} as IControlRuntime,
        );
    };

    test.each<[Kind, string, boolean]>([
        ["image", "multiple-choice", true],
        ["text", "multiple-choice", true],
        ["video", "multiple-choice", true],
        ["gif", "multiple-choice", false],
        ["rectangle", "multiple-choice", false],
        ["backgroundImage", "multiple-choice", false],
        ["image", "drag-image-to-target", false],
        ["image", "", false],
    ])("for a %s on a page of activity '%s': %s", (kind, activity, offered) => {
        expect(
            menuIdsFor(makeCanvasElement(kind, activity)).includes(
                "togglePlayerCanMove",
            ),
        ).toBe(offered);
    });

    test("makes an answer choice a piece that stays where it is dropped, and no longer an answer", () => {
        const element = makeCanvasElement("image", "multiple-choice", [
            "game-choice",
            "game-choice-correct",
        ]);

        run(element);

        expect(element.getAttribute("data-draggable-id")).toBeTruthy();
        expect(element.hasAttribute("data-drop-anywhere")).toBe(true);
        expect(element.classList.contains("game-choice")).toBe(false);
        expect(element.classList.contains("game-choice-correct")).toBe(false);
        expect(
            element.parentElement!.querySelector("[data-target-of]"),
        ).toBeNull();
        const ids = menuIdsFor(element);
        expect(ids).toContain("togglePlayerCanMove");
        expect(ids).not.toContain("toggleGameChoice");
        expect(ids).not.toContain("togglePartOfRightAnswer");
    });

    test("puts it back as it was when unchecked", () => {
        const element = makeCanvasElement("image", "multiple-choice");
        run(element);
        run(element);
        expect(element.hasAttribute("data-draggable-id")).toBe(false);
        expect(element.hasAttribute("data-drop-anywhere")).toBe(false);
        expect(menuIdsFor(element)).toContain("toggleGameChoice");
    });
});
