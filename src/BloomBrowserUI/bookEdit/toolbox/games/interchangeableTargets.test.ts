import { afterEach, describe, expect, test, vi } from "vitest";

// Interchangeable pieces: several pieces and several targets share one id, and any of the pieces is
// right in any of the targets. While the author works on the page, the nth piece of the id goes with
// its nth target, as in bloom-player.

const mocks = vi.hoisted(() => ({
    active: undefined as HTMLElement | undefined,
}));

vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => ({
        getActiveElement: () => mocks.active,
        setActiveElement: (element: HTMLElement | undefined) => {
            mocks.active = element;
        },
        // Like the canvas element manager: a copy of the active element, placed beside it.
        duplicateCanvasElement: () => {
            const copy = mocks.active!.cloneNode(true) as HTMLElement;
            copy.removeAttribute("data-draggable-id");
            copy.style.left = "300px";
            mocks.active!.parentElement!.appendChild(copy);
            return copy;
        },
    }),
}));

import { getTarget } from "bloom-player";
import { adjustDraggableTarget } from "../../js/canvasElementManager/CanvasElementDraggableIntegration";
import { getPieceOfTarget } from "../canvas/canvasElementDraggables";
import {
    doesAnotherPieceShareTarget,
    keepTargetsWithTheirPieces,
} from "./gameMarks";
import {
    enableDraggingTargets,
    makeInterchangeablePieceAndTarget,
} from "./GameTool";

afterEach(() => {
    document.body.innerHTML = "";
    mocks.active = undefined;
});

// Two letters r and one letter o, each with a target of its own size.
function makePage() {
    const size = "width: 50px; height: 50px;";
    document.body.innerHTML = `<div class="bloom-page" data-same-size="false"><div class="bloom-canvas">
        <div id="r1" class="bloom-canvas-element" data-draggable-id="r" style="left: 0px; top: 0px; ${size}"></div>
        <div id="r2" class="bloom-canvas-element" data-draggable-id="r" style="left: 100px; top: 0px; ${size}"></div>
        <div id="o" class="bloom-canvas-element" data-draggable-id="o" style="left: 200px; top: 0px; ${size}"></div>
        <div id="t1" data-target-of="r" style="left: 0px; top: 100px; ${size}"></div>
        <div id="tO" data-target-of="o" style="left: 100px; top: 100px; ${size}"></div>
        <div id="t2" data-target-of="r" style="left: 200px; top: 100px; ${size}"></div>
    </div></div>`;
}
const get = (id: string) => document.getElementById(id)!;

describe("pieces and targets that share an id", () => {
    test("each target leads back to the piece whose target it is", () => {
        makePage();
        for (const [piece, target] of [
            ["r1", "t1"],
            ["r2", "t2"],
            ["o", "tO"],
        ]) {
            expect(getTarget(get(piece))?.id, "test setup").toBe(target);
            expect(getPieceOfTarget(get(target))?.id).toBe(piece);
        }
    });

    test("a target that no piece has leads to none", () => {
        makePage();
        get("r2").remove();
        expect(getPieceOfTarget(get("t2"))).toBeUndefined();
    });

    test("a change to the size of the second piece changes the second target only", () => {
        makePage();
        get("r2").style.width = "80px";

        adjustDraggableTarget(get("r2"));

        expect(get("t2").style.width).toBe("80px");
        expect(get("t1").style.width).toBe("50px");
    });

    test("a press on the second target selects the second piece", () => {
        makePage();
        enableDraggingTargets(get("t2"));

        get("t2").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        document
            .querySelector(".bloom-page")!
            .dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

        expect(mocks.active?.id).toBe("r2");
    });

    test("a piece keeps its target when it moves to the front", () => {
        makePage();
        const canvas = document.querySelector(".bloom-canvas")!;

        const result = keepTargetsWithTheirPieces(get("r1"), () => {
            canvas.appendChild(get("r1"));
            return "moved";
        });

        expect(result).toBe("moved");
        expect(getTarget(get("r1"))?.id).toBe("t1");
        expect(getTarget(get("r2"))?.id).toBe("t2");
        expect(getTarget(get("o"))?.id).toBe("tO");
        expect(document.querySelectorAll("[data-target-of]").length).toBe(3);
    });

    test("they do not count as sharing a target, as the pieces of one target do", () => {
        makePage();
        expect(doesAnotherPieceShareTarget(get("r1"))).toBe(false);

        get("t2").remove();
        expect(doesAnotherPieceShareTarget(get("r1"))).toBe(true);
        expect(doesAnotherPieceShareTarget(get("o"))).toBe(false);
    });
});

describe("makeInterchangeablePieceAndTarget", () => {
    test("adds a piece and a target with the same id, each the other's", () => {
        makePage();
        get("tO").setAttribute("data-target-accepts", "o");
        mocks.active = get("o");

        makeInterchangeablePieceAndTarget();

        const pieces = document.querySelectorAll<HTMLElement>(
            "[data-draggable-id='o']",
        );
        const targets = document.querySelectorAll<HTMLElement>(
            "[data-target-of='o']",
        );
        expect(pieces.length).toBe(2);
        expect(targets.length).toBe(2);
        expect(getTarget(pieces[0])).toBe(get("tO"));
        expect(getTarget(pieces[1])).toBe(targets[1]);
        expect(targets[1].getAttribute("data-target-accepts")).toBe("o");
    });

    test("does nothing for a piece with no target", () => {
        makePage();
        get("tO").remove();
        mocks.active = get("o");

        makeInterchangeablePieceAndTarget();

        expect(
            document.querySelectorAll("[data-draggable-id='o']").length,
        ).toBe(1);
        expect(document.querySelectorAll("[data-target-of='o']").length).toBe(
            0,
        );
    });
});
