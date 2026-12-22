import { act } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";
import { GameMarkControls } from "./GameMarkControls";
import {
    makeRoomForAddedPiece,
    scaleTargetWithPieces,
    sizeTargetToHold,
} from "./gameMarks";

// The Game tool's controls for the marks on the selected piece of a drag page and on its target:
// each sets and clears its attribute, which bloom-player's drag code carries out.

let container: HTMLDivElement | undefined;

afterEach(() => {
    if (container) {
        unmountRoot(container);
        container.remove();
        container = undefined;
    }
    document.body.innerHTML = "";
});

// A page with a piece and its target, as the Game tool makes them.
function makePieceAndTarget() {
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    const piece = document.createElement("div");
    piece.setAttribute("data-draggable-id", "bean");
    const target = document.createElement("div");
    target.setAttribute("data-target-of", "bean");
    page.append(piece, target);
    document.body.appendChild(page);
    return { piece, target };
}

function render(
    piece: HTMLElement,
    onAddAnotherPiece = () => {},
    onAddInterchangeablePieceAndTarget = () => {},
) {
    container = document.createElement("div");
    document.body.appendChild(container);
    const c = container;
    act(() => {
        renderRoot(
            <GameMarkControls
                piece={piece}
                onAddAnotherPiece={onAddAnotherPiece}
                onAddInterchangeablePieceAndTarget={
                    onAddInterchangeablePieceAndTarget
                }
            />,
            c,
        );
    });
    return c;
}

function byTestId(root: HTMLElement, testId: string): HTMLElement {
    const element = root.querySelector<HTMLElement>(
        `[data-testid="${testId}"]`,
    );
    if (!element) {
        throw new Error(`no element with data-testid ${testId}`);
    }
    return element;
}

function clickCheckbox(root: HTMLElement, mark: string) {
    const checkbox = byTestId(
        root,
        `game-mark-${mark}`,
    ).querySelector<HTMLInputElement>("input[type=checkbox]")!;
    act(() => {
        checkbox.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

// Moves the focus out of an input, as the author does by leaving it.
function leave(input: HTMLElement) {
    act(() => {
        input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
}

// Types into a controlled input the way React notices.
function typeInto(input: HTMLElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
    )!.set!;
    act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("the mark controls", () => {
    test("'stays where it is dropped' sets and clears the piece's mark", () => {
        const { piece } = makePieceAndTarget();
        const c = render(piece);

        clickCheckbox(c, "pieceStaysWhereDropped");
        expect(piece.getAttribute("data-drop-anywhere")).toBe("");

        clickCheckbox(c, "pieceStaysWhereDropped");
        expect(piece.hasAttribute("data-drop-anywhere")).toBe(false);
    });

    test("'holds several' sets any number, then a number, and clearing it takes the count too", () => {
        const { piece, target } = makePieceAndTarget();
        const c = render(piece);

        clickCheckbox(c, "targetHoldsSeveral");
        expect(target.getAttribute("data-target-holds")).toBe("any");

        typeInto(byTestId(c, "game-mark-targetHolds"), "6");
        expect(target.getAttribute("data-target-holds")).toBe("6");
        typeInto(byTestId(c, "game-mark-targetHolds"), "");
        expect(target.getAttribute("data-target-holds")).toBe("any");

        clickCheckbox(c, "targetCountIsAnswer");
        typeInto(byTestId(c, "game-mark-targetCount"), "6");
        expect(target.getAttribute("data-target-count")).toBe("6");

        clickCheckbox(c, "targetHoldsSeveral");
        expect(target.hasAttribute("data-target-holds")).toBe(false);
        expect(target.hasAttribute("data-target-count")).toBe(false);
        expect(
            c.querySelector('[data-testid="game-mark-targetCountIsAnswer"]'),
            "a target that holds one piece offers no count",
        ).toBeNull();
    });

    test("'the answer is how many' sets and clears the count, and its box can be emptied to type a new one", () => {
        const { piece, target } = makePieceAndTarget();
        target.setAttribute("data-target-holds", "any");
        const c = render(piece);

        clickCheckbox(c, "targetCountIsAnswer");
        expect(target.getAttribute("data-target-count")).toBe("1");

        const countBox = byTestId(
            c,
            "game-mark-targetCount",
        ) as HTMLInputElement;
        typeInto(countBox, "");
        expect(countBox.value, "the box stays empty while typing").toBe("");
        expect(target.getAttribute("data-target-count")).toBe("1");
        typeInto(countBox, "6");
        expect(target.getAttribute("data-target-count")).toBe("6");

        clickCheckbox(c, "targetCountIsAnswer");
        expect(target.hasAttribute("data-target-count")).toBe(false);
    });

    test("'takes only its own pieces' names the target's own id, and clears it", () => {
        const { piece, target } = makePieceAndTarget();
        const c = render(piece);

        clickCheckbox(c, "targetTakesOnlyItsOwnPieces");
        expect(target.getAttribute("data-target-accepts")).toBe("bean");

        clickCheckbox(c, "targetTakesOnlyItsOwnPieces");
        expect(target.hasAttribute("data-target-accepts")).toBe(false);
    });

    test("'Add another piece for this target' asks for one", () => {
        const { piece, target } = makePieceAndTarget();
        target.setAttribute("data-target-holds", "any");
        const addAnotherPiece = vi.fn();
        const c = render(piece, addAnotherPiece);

        act(() => {
            byTestId(c, "game-mark-addAnotherPiece").dispatchEvent(
                new MouseEvent("click", { bubbles: true }),
            );
        });

        expect(addAnotherPiece).toHaveBeenCalledTimes(1);
    });

    test("show the marks that the piece and its target have", () => {
        const { piece, target } = makePieceAndTarget();
        piece.setAttribute("data-drop-anywhere", "");
        target.setAttribute("data-target-holds", "4");
        target.setAttribute("data-target-count", "3");
        const c = render(piece);

        const checked = (mark: string) =>
            byTestId(c, `game-mark-${mark}`).querySelector<HTMLInputElement>(
                "input[type=checkbox]",
            )!.checked;
        expect(checked("pieceStaysWhereDropped")).toBe(true);
        expect(checked("targetHoldsSeveral")).toBe(true);
        expect(checked("targetCountIsAnswer")).toBe(true);
        expect(checked("targetTakesOnlyItsOwnPieces")).toBe(false);
        expect(
            (byTestId(c, "game-mark-targetHolds") as HTMLInputElement).value,
        ).toBe("4");
        expect(
            (byTestId(c, "game-mark-targetCount") as HTMLInputElement).value,
        ).toBe("3");
    });

    test("write to the piece's target as it is now, after the old one was replaced", () => {
        const { piece, target } = makePieceAndTarget();
        const c = render(piece);
        // The canvas element menu takes the piece's target away and makes a new one.
        target.remove();
        const newTarget = document.createElement("div");
        newTarget.setAttribute("data-target-of", "bean");
        piece.parentElement!.appendChild(newTarget);

        clickCheckbox(c, "targetTakesOnlyItsOwnPieces");

        expect(newTarget.getAttribute("data-target-accepts")).toBe("bean");
    });

    test("a piece with no target offers only the piece's mark", () => {
        const { piece, target } = makePieceAndTarget();
        target.remove();
        const c = render(piece);

        expect(
            c.querySelector('[data-testid="game-mark-targetHoldsSeveral"]'),
        ).toBeNull();
        byTestId(c, "game-mark-pieceStaysWhereDropped");
    });
});

describe("a target that holds several pieces", () => {
    test("grows to hold them, and is the size of one piece again when it holds one", () => {
        const { piece, target } = makePieceAndTarget();
        piece.style.width = "20px";
        piece.style.height = "30px";
        target.style.width = "20px";
        target.style.height = "30px";
        const c = render(piece);

        // With no number, there is room for two to begin with.
        clickCheckbox(c, "targetHoldsSeveral");
        expect([target.style.width, target.style.height]).toEqual([
            "40px",
            "30px",
        ]);
        typeInto(byTestId(c, "game-mark-targetHolds"), "6");
        expect([target.style.width, target.style.height]).toEqual([
            "80px",
            "60px",
        ]);

        clickCheckbox(c, "targetHoldsSeveral");
        expect([target.style.width, target.style.height]).toEqual([
            "20px",
            "30px",
        ]);
    });

    test("keeps its count within the number that it holds", () => {
        const { piece, target } = makePieceAndTarget();
        target.setAttribute("data-target-holds", "any");
        target.setAttribute("data-target-count", "6");
        const c = render(piece);

        const holdsBox = byTestId(c, "game-mark-targetHolds");
        // Typing 12 passes through 1, which must not cut the count.
        typeInto(holdsBox, "1");
        typeInto(holdsBox, "12");
        leave(holdsBox);
        expect(target.getAttribute("data-target-count")).toBe("6");

        typeInto(holdsBox, "4");
        leave(holdsBox);
        expect(target.getAttribute("data-target-count")).toBe("4");

        typeInto(byTestId(c, "game-mark-targetCount"), "5");
        expect(target.getAttribute("data-target-count")).toBe("4");
    });

    test("cannot be made to hold one while another piece shares it", () => {
        const { piece, target } = makePieceAndTarget();
        target.setAttribute("data-target-holds", "any");
        const other = piece.cloneNode() as HTMLElement;
        piece.parentElement!.appendChild(other);
        const c = render(piece);

        const checkbox = byTestId(
            c,
            "game-mark-targetHoldsSeveral",
        ).querySelector<HTMLInputElement>("input[type=checkbox]")!;
        expect(checkbox.disabled).toBe(true);
        clickCheckbox(c, "targetHoldsSeveral");
        expect(target.getAttribute("data-target-holds")).toBe("any");
    });
});

describe("the mark controls after the target was removed", () => {
    test("write nothing, and then show that the piece has no target", () => {
        const { piece, target } = makePieceAndTarget();
        const c = render(piece);
        // The canvas element menu takes the target away; the controls have not been told.
        target.remove();

        clickCheckbox(c, "targetTakesOnlyItsOwnPieces");

        expect(
            c.querySelector('[data-testid="game-mark-targetHoldsSeveral"]'),
        ).toBeNull();
    });
});

describe("the number boxes", () => {
    test("have names for a screen reader", () => {
        const { piece, target } = makePieceAndTarget();
        target.setAttribute("data-target-holds", "any");
        target.setAttribute("data-target-count", "2");
        const c = render(piece);

        const holds = byTestId(c, "game-mark-targetHolds");
        const count = byTestId(c, "game-mark-targetCount");
        expect(holds.getAttribute("aria-label")).toBeTruthy();
        expect(count.getAttribute("aria-label")).toBeTruthy();
        expect(holds.getAttribute("aria-label")).not.toBe(
            count.getAttribute("aria-label"),
        );
    });
});

describe("sizeTargetToHold", () => {
    test("gives room for the pieces that the target holds, in rows of up to four", () => {
        const { piece, target } = makePieceAndTarget();
        piece.style.width = "40px";
        piece.style.height = "30px";
        target.setAttribute("data-target-holds", "6");

        sizeTargetToHold(target, piece);

        expect([target.style.width, target.style.height]).toEqual([
            "160px",
            "60px",
        ]);
    });
});

describe("a target that holds any number of pieces", () => {
    // A page with a target at the top left, `count` pieces of 40 by 30 for it at the bottom, and
    // something else at each of the places given.
    function makePage(count: number, ...otherPlaces: string[]) {
        const others = otherPlaces.map(
            (place) =>
                `<div class="bloom-canvas-element" style="${place}"></div>`,
        );
        const pieces = Array.from(
            { length: count },
            (_, i) => `<div class="bloom-canvas-element"
            data-draggable-id="bean" style="left: ${i * 50}px; top: 500px; width: 40px; height: 30px"></div>`,
        );
        document.body.innerHTML = `<div class="bloom-page"><div class="bloom-canvas">${pieces.join("")}
            ${others.join("")}
            <div id="target" data-target-of="bean" data-target-holds="any"
                style="left: 10px; top: 10px; width: 40px; height: 30px"></div></div></div>`;
        const target = document.getElementById("target")!;
        return {
            target,
            piece: document.querySelector<HTMLElement>("[data-draggable-id]")!,
            size: () => [target.style.width, target.style.height],
        };
    }
    const outOfTheWay = "left: 400px; top: 400px; width: 50px; height: 50px";
    const toTheRight = "left: 100px; top: 0px; width: 50px; height: 50px";
    const rightUnder = "left: 0px; top: 45px; width: 80px; height: 20px";
    const below = "left: 60px; top: 50px; width: 50px; height: 50px";

    test.each([
        ["one row, when there is room", 3, outOfTheWay, ["120px", "30px"]],
        ["rows of four at most", 5, outOfTheWay, ["160px", "60px"]],
        ["at least two places", 1, outOfTheWay, ["80px", "30px"]],
        ["narrower, beside something", 3, toTheRight, ["80px", "60px"]],
        ["one row, above something", 3, below, ["120px", "30px"]],
        [
            "one column, close beside something",
            3,
            "left: 55px; top: 0px; width: 50px; height: 50px",
            ["40px", "90px"],
        ],
    ])(
        "is sized for the pieces it has: %s",
        (_name, count, place, expected) => {
            const { target, piece, size } = makePage(count, place);
            sizeTargetToHold(target, piece);
            expect(size()).toEqual(expected);
        },
    );

    test("has as many places as fit when there is no room for all of its pieces", () => {
        // Five pieces need more than one row.
        const { target, piece, size } = makePage(5, rightUnder);

        sizeTargetToHold(target, piece);

        expect(size()).toEqual(["160px", "30px"]);
    });

    test("has the size of one piece when any other shape would cover something", () => {
        const { target, piece, size } = makePage(
            2,
            rightUnder,
            "left: 55px; top: 0px; width: 10px; height: 20px",
        );

        sizeTargetToHold(target, piece);

        expect(size()).toEqual(["40px", "30px"]);
    });

    test("covers a picture that it lies on, and nothing else", () => {
        const { target, piece, size } = makePage(
            2,
            "left: 0px; top: 0px; width: 300px; height: 200px",
        );
        sizeTargetToHold(target, piece);
        expect(size()).toEqual(["80px", "30px"]);
    });

    test("does not avoid its own pieces", () => {
        const { target, piece, size } = makePage(3, outOfTheWay);
        piece.style.left = "60px";
        piece.style.top = "10px";

        sizeTargetToHold(target, piece);

        expect(size()).toEqual(["120px", "30px"]);
    });

    test("does not avoid what shows only on the Correct or Wrong screen", () => {
        const { target, piece, size } = makePage(3, toTheRight);
        target.previousElementSibling!.classList.add("drag-item-correct");

        sizeTargetToHold(target, piece);

        expect(size()).toEqual(["120px", "30px"]);
    });

    test("grows for an added piece only when it has no place for it", () => {
        const { target, piece, size } = makePage(3, outOfTheWay);
        target.style.width = "440px";
        target.style.height = "192px";
        makeRoomForAddedPiece(target, piece);
        expect(size()).toEqual(["440px", "192px"]);

        target.style.width = "80px";
        target.style.height = "30px";
        makeRoomForAddedPiece(target, piece);
        expect(size()).toEqual(["120px", "30px"]);
    });

    test("does not lose places for an added piece that it has no place for", () => {
        // Six places in one row, which is more than a shape of up to four columns can have here.
        const { target, piece, size } = makePage(7, rightUnder);
        target.style.width = "240px";

        makeRoomForAddedPiece(target, piece);

        expect(size()).toEqual(["240px", "30px"]);
    });

    test("grows and shrinks with its pieces, and keeps its places", () => {
        const { target, piece, size } = makePage(1, outOfTheWay);
        target.style.width = "440px";
        target.style.height = "192px";
        // The author selects the piece, then drags its corner out and back.
        scaleTargetWithPieces(target, piece);
        expect(size()).toEqual(["440px", "192px"]);

        piece.style.width = "80px";
        piece.style.height = "45px";
        scaleTargetWithPieces(target, piece);
        expect(size()).toEqual(["880px", "288px"]);

        piece.style.width = "40px";
        piece.style.height = "30px";
        scaleTargetWithPieces(target, piece);
        expect(size()).toEqual(["440px", "192px"]);
    });

    test("keeps its size while it is moved away from what was in its way", () => {
        const { target, piece, size } = makePage(3, toTheRight, rightUnder);
        sizeTargetToHold(target, piece);
        expect(size(), "Sanity check: there is room for two").toEqual([
            "80px",
            "30px",
        ]);
        scaleTargetWithPieces(target, piece);

        target.style.top = "200px";
        scaleTargetWithPieces(target, piece);

        expect(size()).toEqual(["80px", "30px"]);
    });
});

describe("sizeTargetToHold with pieces of different sizes", () => {
    test("sizes the target from the largest piece, whichever piece is selected", () => {
        const { piece, target } = makePieceAndTarget();
        piece.style.width = "80px";
        piece.style.height = "20px";
        const small = piece.cloneNode() as HTMLElement;
        small.style.width = "40px";
        piece.parentElement!.appendChild(small);
        target.setAttribute("data-target-holds", "2");

        sizeTargetToHold(target, piece);
        const sizeFromLarge = [target.style.width, target.style.height];
        sizeTargetToHold(target, small);

        expect(sizeFromLarge).toEqual(["160px", "20px"]);
        expect([target.style.width, target.style.height]).toEqual(
            sizeFromLarge,
        );
    });
});

describe("interchangeable targets", () => {
    const addButton = (c: HTMLElement) =>
        c.querySelector<HTMLElement>(
            '[data-testid="game-mark-addInterchangeable"]',
        );
    const holdsSeveral = (c: HTMLElement) =>
        c.querySelector<HTMLInputElement>(
            '[data-testid="game-mark-targetHoldsSeveral"] input',
        )!;

    test("'Add another piece and target' asks for them, for a target that holds one piece", () => {
        const { piece, target } = makePieceAndTarget();
        const onAdd = vi.fn();
        const c = render(piece, () => {}, onAdd);
        act(() => addButton(c)!.click());
        expect(onAdd).toHaveBeenCalledTimes(1);

        unmountRoot(c);
        target.setAttribute("data-target-holds", "any");
        expect(addButton(render(piece))).toBeNull();
    });

    test("are not offered in the spelling game, whose word decides its pieces", () => {
        const { piece } = makePieceAndTarget();
        expect(addButton(render(piece)), "test setup").not.toBeNull();

        piece.parentElement!.setAttribute(
            "data-activity",
            "drag-letter-to-target",
        );
        expect(addButton(render(piece))).toBeNull();
    });

    test("one of several cannot be made to hold several pieces", () => {
        const { piece, target } = makePieceAndTarget();
        expect(holdsSeveral(render(piece)).disabled).toBe(false);

        target.after(target.cloneNode(true));
        expect(holdsSeveral(render(piece)).disabled).toBe(true);
    });
});
