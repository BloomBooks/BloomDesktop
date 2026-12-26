import { beforeEach, describe, expect, test } from "vitest";
import {
    deleteCanvasElementUndoably,
    ICanvasElementDeletionHost,
} from "./CanvasElementDeleteUndo";
import { UndoStack } from "../../undo/UndoStack";

// What a canvas element's data-bubble holds, as far as these tests care.
interface ITestSpec {
    level: number;
    order?: number;
    tails?: { tipX: number }[];
    style?: string;
}

function readSpec(element: HTMLElement): ITestSpec {
    return JSON.parse(
        element.getAttribute("data-bubble")!.replace(/`/g, '"'),
    ) as ITestSpec;
}

function writeSpec(element: HTMLElement, spec: ITestSpec): void {
    element.setAttribute(
        "data-bubble",
        JSON.stringify(spec).replace(/"/g, "`"),
    );
}

let canvas: HTMLElement;

// Make a canvas holding one canvas element per spec, bottom of the stack first, each with the id
// given, so failures can name them.
function setUpCanvas(specs: [string, ITestSpec][]): void {
    document.body.innerHTML = `<div class="bloom-page"><div class="bloom-canvas"></div></div>`;
    canvas = document.querySelector(".bloom-canvas") as HTMLElement;
    specs.forEach(([id, spec]) => addElement(id, spec));
}

function addElement(id: string, spec: ITestSpec): HTMLElement {
    const element = document.createElement("div");
    element.className = "bloom-canvas-element";
    element.id = id;
    writeSpec(element, { tails: [], style: "speech", ...spec });
    canvas.appendChild(element);
    return element;
}

function el(id: string): HTMLElement {
    const element = document.getElementById(id);
    if (!element) {
        throw new Error(`Test setup: no element ${id} on the page`);
    }
    return element;
}

// Change part of what the element's bubble data says, as an edit made after the delete does.
function changeSpec(id: string, changes: Partial<ITestSpec>): void {
    writeSpec(el(id), { ...readSpec(el(id)), ...changes });
}

// The ids of the canvas elements on the canvas, bottom of the stack first.
function stackingOrder(): string[] {
    return Array.from(canvas.children)
        .filter((child) => child.classList.contains("bloom-canvas-element"))
        .map((child) => child.id);
}

// A stand-in for CanvasElementManager. Its removal does what the real one does to the data this
// module looks at: Comical.deleteBubbleFromFamily (shift the family's orders down; when the head
// goes, its spec moves to the next member), then removeDetachedTargets.
const host: ICanvasElementDeletionHost & { restoredCount: number } = {
    restoredCount: 0,
    removeCanvasElement: (element) => {
        const goner: ITestSpec = element.hasAttribute("data-bubble")
            ? readSpec(element)
            : { level: 0 };
        if (goner.order) {
            Array.from(canvas.children)
                .filter((other) => other !== element)
                .map((other) => other as HTMLElement)
                .filter((other) => other.hasAttribute("data-bubble"))
                .filter((other) => {
                    const spec = readSpec(other);
                    return spec.level === goner.level && !!spec.order;
                })
                .sort((a, b) => readSpec(a).order! - readSpec(b).order!)
                .forEach((relative, index) => {
                    let spec = readSpec(relative);
                    if (index === 0 && goner.order === 1) {
                        spec = { ...goner };
                    }
                    if (spec.order! > goner.order!) {
                        spec.order!--;
                    }
                    writeSpec(relative, spec);
                });
        }
        element.remove();
        const draggableId = element.getAttribute("data-draggable-id");
        if (draggableId) {
            canvas.querySelector(`[data-target-of="${draggableId}"]`)?.remove();
        }
    },
    finishRestoringCanvasElement: () => {
        host.restoredCount++;
    },
};

// Three canvas elements that are in no family: c at the bottom, then a, then d.
function setUpThree(): void {
    setUpCanvas([
        ["c", { level: 1 }],
        ["a", { level: 2 }],
        ["d", { level: 3 }],
    ]);
}

let stack: UndoStack;

function deleteElement(id: string): void {
    stack.push(deleteCanvasElementUndoably(el(id), host));
}

function undo(): void {
    stack.undo();
}

beforeEach(() => {
    stack = new UndoStack();
    host.restoredCount = 0;
});

describe("undoing a canvas element deletion: the stacking order", () => {
    test("puts the element back between its neighbours, as the same object", () => {
        setUpThree();
        const a = el("a");
        deleteElement("a");
        expect(stackingOrder()).toEqual(["c", "d"]);

        undo();

        expect(stackingOrder()).toEqual(["c", "a", "d"]);
        expect(document.getElementById("a")).toBe(a);
        expect(host.restoredCount).toBe(1);
    });

    test("undoes two adjacent deletes in turn", () => {
        setUpCanvas([
            ["c", { level: 1 }],
            ["a", { level: 2 }],
            ["b", { level: 3 }],
            ["d", { level: 4 }],
        ]);
        deleteElement("a");
        deleteElement("b");
        expect(stackingOrder()).toEqual(["c", "d"]);

        undo();
        expect(stackingOrder()).toEqual(["c", "b", "d"]);
        undo();

        expect(stackingOrder()).toEqual(["c", "a", "b", "d"]);
    });

    test("goes above its lower neighbour when its upper one is gone", () => {
        setUpThree();
        deleteElement("a");
        el("d").remove(); // something we don't record took d away
        addElement("e", { level: 4 });

        undo();

        expect(stackingOrder()).toEqual(["c", "a", "e"]);
    });

    test("goes on top when both neighbours are gone", () => {
        setUpCanvas([
            ["c", { level: 1 }],
            ["a", { level: 2 }],
            ["d", { level: 3 }],
            ["e", { level: 4 }],
        ]);
        deleteElement("a");
        el("c").remove();
        el("d").remove();

        undo();

        expect(stackingOrder()).toEqual(["e", "a"]);
    });

    test("an element created in between does not disturb the restore", () => {
        setUpThree();
        deleteElement("a");
        addElement("new", { level: 4 });

        undo();

        expect(stackingOrder()).toEqual(["c", "a", "d", "new"]);
    });

    test("comes back at a level that no other element has, for the host to number", () => {
        setUpThree();
        deleteElement("a");
        // Something that renumbers the levels in between, as putBubbleBefore does when an element
        // is added at the bottom: c now has the level that a had.
        changeSpec("c", { level: 2 });
        changeSpec("d", { level: 6 });

        undo();

        expect(readSpec(el("c")).level).toBe(2);
        expect(readSpec(el("d")).level).toBe(6);
        expect([2, 6]).not.toContain(readSpec(el("a")).level);
    });
});

describe("undoing a canvas element deletion: comic families", () => {
    // A family of three at level 2, over a picture at level 1.
    function setUpFamily(): void {
        setUpCanvas([
            ["pic", { level: 1, style: "none" }],
            ["head", { level: 2, order: 1, tails: [{ tipX: 10 }] }],
            ["mid", { level: 2, order: 2, tails: [{ tipX: 20 }] }],
            ["last", { level: 2, order: 3, tails: [{ tipX: 30 }] }],
        ]);
    }

    test("a member rejoins its family at its old place", () => {
        setUpFamily();
        deleteElement("mid");
        expect(readSpec(el("last")).order).toBe(2);

        undo();

        expect(readSpec(el("mid"))).toMatchObject({ level: 2, order: 2 });
        expect(readSpec(el("last")).order).toBe(3);
        expect(readSpec(el("head")).order).toBe(1);
    });

    test("the head takes back its place, and the member that took over gets its own tails back", () => {
        setUpFamily();
        deleteElement("head");
        // Sanity check: the delete made mid the head, with head's tails.
        expect(readSpec(el("mid"))).toMatchObject({
            order: 1,
            tails: [{ tipX: 10 }],
        });

        undo();

        expect(readSpec(el("head"))).toMatchObject({
            level: 2,
            order: 1,
            tails: [{ tipX: 10 }],
        });
        expect(readSpec(el("mid"))).toMatchObject({
            order: 2,
            tails: [{ tipX: 20 }],
        });
        expect(readSpec(el("last")).order).toBe(3);
    });

    test("the head takes the family's tail as it is now, keeping an edit made since", () => {
        setUpFamily();
        deleteElement("head");
        changeSpec("mid", { tails: [{ tipX: 99 }] });

        undo();

        expect(readSpec(el("head")).tails).toEqual([{ tipX: 99 }]);
        expect(readSpec(el("mid")).tails).toEqual([{ tipX: 20 }]);
    });

    test("the head takes the family-wide settings as they are now", () => {
        setUpFamily();
        deleteElement("head");
        changeSpec("mid", { style: "shout" });

        undo();

        expect(readSpec(el("head")).style).toBe("shout");
    });

    test("deleting a member and then the head, then undoing both, gives the original family", () => {
        setUpFamily();
        const before = ["head", "mid", "last"].map((id) => readSpec(el(id)));
        deleteElement("mid");
        deleteElement("head");

        undo();
        undo();

        expect(["head", "mid", "last"].map((id) => readSpec(el(id)))).toEqual(
            before,
        );
    });

    test("follows the family to a new level", () => {
        setUpFamily();
        deleteElement("mid");
        ["head", "last"].forEach((id) => changeSpec(id, { level: 7 }));

        undo();

        expect(readSpec(el("mid"))).toMatchObject({ level: 7, order: 2 });
    });

    test("comes back as a family of one when none of its family is left", () => {
        setUpCanvas([
            ["pic", { level: 1 }],
            ["head", { level: 2, order: 1 }],
            ["child", { level: 2, order: 2 }],
            ["other", { level: 3 }],
        ]);
        deleteElement("child");
        el("head").remove();
        // Another family now has the level that the child's family had.
        writeSpec(el("other"), { level: 2, order: 1 });

        undo();

        const spec = readSpec(el("child"));
        expect(spec.order).toBe(1);
        expect(stackingOrder()).toEqual(["pic", "child", "other"]);
        // sanity check: nothing changed the others' levels
        expect(readSpec(el("pic")).level).toBe(1);
        expect(readSpec(el("other")).level).toBe(2);
        expect([1, 2]).not.toContain(spec.level);
    });

    // A family of two at level 2, over a picture at level 1.
    function setUpPair(): void {
        setUpCanvas([
            ["pic", { level: 1, style: "none" }],
            ["head", { level: 2, order: 1, tails: [{ tipX: 10 }] }],
            ["child", { level: 2, order: 2, tails: [{ tipX: 20 }] }],
        ]);
    }

    test.each([
        { first: "child", second: "head" },
        { first: "head", second: "child" },
    ])(
        "deleting the $first and then the $second of a family of two, then undoing both, gives the original family",
        (testCase) => {
            setUpPair();
            // Which level the family has is the host's to settle; the rest must be as it was.
            const familyApartFromLevel = () =>
                ["head", "child"].map((id) => ({
                    ...readSpec(el(id)),
                    level: undefined,
                }));
            const before = familyApartFromLevel();
            deleteElement(testCase.first);
            deleteElement(testCase.second);
            // sanity check: the whole family is gone
            expect(stackingOrder()).toEqual(["pic"]);

            undo();
            undo();

            expect(stackingOrder()).toEqual(["pic", "head", "child"]);
            expect(familyApartFromLevel()).toEqual(before);
            expect(readSpec(el("child")).level).toBe(
                readSpec(el("head")).level,
            );
            expect(readSpec(el("head")).level).not.toBe(
                readSpec(el("pic")).level,
            );
        },
    );

    test("goes back beside its family when the family has moved past its old neighbour", () => {
        setUpCanvas([
            ["pic", { level: 1, style: "none" }],
            ["head", { level: 2, order: 1 }],
            ["child", { level: 2, order: 2 }],
            ["other", { level: 3 }],
        ]);
        deleteElement("child");
        // Bring to Front on the head: it moves above "other", and the levels follow.
        canvas.appendChild(el("head"));
        changeSpec("other", { level: 2 });
        changeSpec("head", { level: 3 });

        undo();

        expect(stackingOrder()).toEqual(["pic", "other", "head", "child"]);
        expect(readSpec(el("child"))).toMatchObject({ level: 3, order: 2 });
    });

    test("goes back above the family member it was above when that member has moved past its old neighbours", () => {
        // A child bubble is appended to the canvas when it is made, so "x" is between the two.
        setUpCanvas([
            ["head", { level: 1, order: 1 }],
            ["x", { level: 2 }],
            ["child", { level: 1, order: 2 }],
        ]);
        deleteElement("child");
        // Bring to Front on the head: it moves above "x", and the levels follow.
        canvas.appendChild(el("head"));
        changeSpec("x", { level: 1 });
        changeSpec("head", { level: 2 });

        undo();

        // Its old neighbour "x" would put the child below the head, which it was above.
        expect(stackingOrder()).toEqual(["x", "head", "child"]);
        expect(readSpec(el("child"))).toMatchObject({ level: 2, order: 2 });
    });

    test("stays beside the family member it was next to when the element above it has moved", () => {
        setUpCanvas([
            ["head", { level: 1, order: 1 }],
            ["child", { level: 1, order: 2 }],
            ["b", { level: 2 }],
            ["c", { level: 3 }],
        ]);
        deleteElement("child");
        // Bring to Front on b: it moves above c, and the levels follow.
        canvas.appendChild(el("b"));
        changeSpec("c", { level: 2 });
        changeSpec("b", { level: 3 });

        undo();

        expect(stackingOrder()).toEqual(["head", "child", "c", "b"]);
        expect(readSpec(el("child"))).toMatchObject({ level: 1, order: 2 });
    });

    test("goes back beside its family when the family has moved to the front without passing its old place", () => {
        // A child bubble is appended to the canvas when it is made, so the family straddles
        // "other", and the head's old place is below everything the child can move past.
        setUpCanvas([
            ["head", { level: 1, order: 1 }],
            ["other", { level: 2 }],
            ["child", { level: 1, order: 2 }],
            ["front", { level: 3 }],
        ]);
        deleteElement("head");
        // sanity check: the child is the whole family now, at the family's level
        expect(readSpec(el("child"))).toMatchObject({ level: 1, order: 1 });
        // Bring to Front on the child: it moves above "front", and the levels follow.
        canvas.appendChild(el("child"));
        changeSpec("other", { level: 1 });
        changeSpec("front", { level: 2 });
        changeSpec("child", { level: 3 });

        undo();

        // Below "other", the head would take the family back behind both other elements: the
        // host numbers a family's level from its lowest member.
        expect(stackingOrder()).toEqual(["other", "front", "head", "child"]);
        expect(readSpec(el("head"))).toMatchObject({ level: 3, order: 1 });
        expect(readSpec(el("child"))).toMatchObject({ level: 3, order: 2 });
    });

    test("stays where it was among its neighbours when its family has not moved", () => {
        // A child bubble is appended to the canvas when it is made, so a family can straddle
        // another element.
        setUpCanvas([
            ["head", { level: 1, order: 1 }],
            ["other", { level: 2 }],
            ["child", { level: 1, order: 2 }],
        ]);
        deleteElement("child");

        undo();

        expect(stackingOrder()).toEqual(["head", "other", "child"]);
        expect(readSpec(el("child"))).toMatchObject({ level: 1, order: 2 });
    });

    test("a head whose family has not moved goes back below the element the family straddles", () => {
        setUpCanvas([
            ["head", { level: 1, order: 1 }],
            ["other", { level: 2 }],
            ["child", { level: 1, order: 2 }],
            ["front", { level: 3 }],
        ]);
        deleteElement("head");

        undo();

        expect(stackingOrder()).toEqual(["head", "other", "child", "front"]);
        expect(readSpec(el("head"))).toMatchObject({ level: 1, order: 1 });
        expect(readSpec(el("child"))).toMatchObject({ level: 1, order: 2 });
    });
});

describe("undoing a canvas element deletion: the rest", () => {
    test("ignores a canvas element that has no bubble data", () => {
        setUpThree();
        el("d").removeAttribute("data-bubble");
        deleteElement("a");

        undo();

        expect(stackingOrder()).toEqual(["c", "a", "d"]);
        expect(el("d").hasAttribute("data-bubble")).toBe(false);
    });

    test("deletes and restores an element that has no bubble data itself, and gives it none", () => {
        setUpThree();
        el("a").removeAttribute("data-bubble");

        deleteElement("a");
        expect(stackingOrder()).toEqual(["c", "d"]);

        undo();

        expect(stackingOrder()).toEqual(["c", "a", "d"]);
        expect(el("a").hasAttribute("data-bubble")).toBe(false);
        expect(readSpec(el("c")).level).toBe(1);
        expect(readSpec(el("d")).level).toBe(3);
    });

    test("puts back a draggable's target", () => {
        setUpCanvas([["drag", { level: 1 }]]);
        el("drag").setAttribute("data-draggable-id", "d1");
        const target = document.createElement("div");
        target.setAttribute("data-target-of", "d1");
        canvas.appendChild(target);
        deleteElement("drag");
        expect(target.isConnected).toBe(false);

        undo();

        expect(target.parentElement).toBe(canvas);
    });

    test("redo deletes it again, and the next undo still restores it", () => {
        setUpThree();
        deleteElement("a");
        undo();
        expect(stackingOrder()).toEqual(["c", "a", "d"]);

        stack.redo();
        expect(stackingOrder()).toEqual(["c", "d"]);
        expect(stack.getEntryCount()).toBe(1);

        undo();
        expect(stackingOrder()).toEqual(["c", "a", "d"]);
    });

    test("waits while the page is in Change Layout mode, where canvas elements cannot be edited", () => {
        setUpThree();
        deleteElement("a");
        // sanity check: outside the mode, the delete can be undone
        expect(stack.canUndo()).toBe(true);
        const marginBox = document.createElement("div");
        marginBox.className = "marginBox origami-layout-mode";
        document.body.appendChild(marginBox);

        expect(stack.canUndo()).toBe(false);
        undo();
        expect(stackingOrder()).toEqual(["c", "d"]);

        marginBox.classList.remove("origami-layout-mode");
        undo();
        expect(stackingOrder()).toEqual(["c", "a", "d"]);

        marginBox.classList.add("origami-layout-mode");
        expect(stack.canRedo()).toBe(false);
        marginBox.classList.remove("origami-layout-mode");
        expect(stack.canRedo()).toBe(true);
    });

    test("refuses, discarding the stack, when the canvas is gone", () => {
        setUpCanvas([
            ["c", { level: 1 }],
            ["a", { level: 2 }],
        ]);
        deleteElement("a");
        canvas.remove();

        expect(() => undo()).toThrow(/its canvas is no longer on the page/);
        expect(stack.getEntryCount()).toBe(0);
        expect(host.restoredCount).toBe(0);
    });
});
