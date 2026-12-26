// Undo and redo for deleting a canvas element (BL-17003; docs/retire-ckeditor/PLAN.md Stage 2b).
//
// The entry reverses what the delete did, applied to the canvas as it is when the user undoes, not
// as it was when they deleted. Other operations rewrite the other elements' bubble data (adding an
// element at the bottom renumbers every level, for instance), so restoring a saved copy of it would
// put back values those operations set.
//
// This module does the parts that are plain DOM and data-bubble work: where the element goes back
// in the stacking order, and its place in its comic family. It reads and writes the data-bubble
// attribute itself rather than through comicaljs's Bubble, so it can be unit-tested without
// paper.js. Everything that needs Comical or the editing machinery is the host's job,
// CanvasElementManager: numbering the bubble levels to match the stacking order, refreshing the
// canvas, source bubbles, the tidy-up of the ordering rules.

import { BubbleSpec, TailSpec } from "comicaljs";
import { kCanvasElementClass } from "../../toolbox/canvas/canvasElementConstants";
import { kDraggableIdAttribute } from "../../toolbox/canvas/canvasElementDraggables";
import { isInChangeLayoutMode } from "../../undo/undoKeys";
import { IUndoEntry } from "../../undo/undoTypes";

/** What the entry needs from CanvasElementManager. */
export interface ICanvasElementDeletionHost {
    /**
     * Take the element off the page, doing everything a delete does: the comic family, the
     * editing UI, any drag-activity target, the cover image designation.
     */
    removeCanvasElement(element: HTMLElement): void;

    /**
     * Finish putting back an element this module has re-inserted in the stacking order and in its
     * family: enforce the ordering rules, number the bubble levels to match the stacking order,
     * rebuild its source bubbles, refresh Comical and the editing UI, settle the cover image
     * designation.
     */
    finishRestoringCanvasElement(element: HTMLElement): void;
}

/** A member of the element's comic family that is next to it in family order. */
interface IFamilyNeighbour {
    member: HTMLElement;
    /** Whether the member was below the element in the stacking order. */
    wasBelow: boolean;
}

/**
 * What a deletion changed, captured just before it happens.
 *
 * It holds elements rather than data that would survive a reload, which PLAN.md 4.1 prefers:
 * canvas elements carry no ids to find them by, and holding the very objects is what lets a chain
 * of undos work. Undoing a later delete re-inserts the same element that an earlier delete's
 * record names as a neighbour.
 */
interface ICanvasElementDeletion {
    /** The .bloom-canvas the element was in. */
    canvas: HTMLElement;
    /** The canvas element directly below it in the stacking order, if any. */
    below?: HTMLElement;
    /** The canvas element directly above it in the stacking order, if any. */
    above?: HTMLElement;
    /** The member of its comic family just before it in family order, if any. */
    familyBefore?: IFamilyNeighbour;
    /** The member of its comic family just after it in family order, if any. */
    familyAfter?: IFamilyNeighbour;
    /**
     * When the element heads its family, the tails of the member that will take over as head.
     * deleteBubbleFromFamily overwrites them with the old head's, so an undo needs them to give
     * that member back its own.
     */
    successorTails?: TailSpec[];
    /** The drag-activity target that goes with a draggable element, if any. */
    target?: HTMLElement;
}

/** The label of the undo entry. Not localized: it is for logging and tests. */
export const kDeleteCanvasElementLabel = "Delete canvas element";

/**
 * Make the undo entry for deleting `element`, then delete it through the host. The caller pushes
 * the entry (inside a runUndoable scope).
 */
export function deleteCanvasElementUndoably(
    element: HTMLElement,
    host: ICanvasElementDeletionHost,
): IUndoEntry {
    let deletion = captureCanvasElementDeletion(element);
    host.removeCanvasElement(element);
    return {
        label: kDeleteCanvasElementLabel,
        kind: "custom",
        // Change Layout mode turns canvas element editing off, and Undo there belongs to the
        // layout.
        isAvailable: () => !isInChangeLayoutMode(document),
        undo: () => {
            restoreDeletedCanvasElement(element, deletion);
            host.finishRestoringCanvasElement(element);
        },
        redo: () => {
            // The neighbours and the family may differ from the first time; whatever the next
            // undo needs is what they are now.
            deletion = captureCanvasElementDeletion(element);
            host.removeCanvasElement(element);
        },
    };
}

/** Record what deleting `element` will change. Call it before the element is removed. */
function captureCanvasElementDeletion(
    element: HTMLElement,
): ICanvasElementDeletion {
    const canvas = element.parentElement as HTMLElement;
    const siblings = canvasElementsIn(canvas);
    const index = siblings.indexOf(element);
    const deletion: ICanvasElementDeletion = {
        canvas,
        below: siblings[index - 1],
        above: siblings[index + 1],
    };

    // An element in a hidden language block has no bubble data (see elementsWithBubbleData).
    const spec = element.hasAttribute("data-bubble")
        ? readBubbleSpec(element)
        : undefined;
    if (spec?.order) {
        const family = familyAt(canvas, spec.level);
        const place = family.findIndex((member) => member.element === element);
        const neighbour = (
            member: IFamilyMember | undefined,
        ): IFamilyNeighbour | undefined =>
            member && {
                member: member.element,
                wasBelow: siblings.indexOf(member.element) < index,
            };
        deletion.familyBefore = neighbour(family[place - 1]);
        deletion.familyAfter = neighbour(family[place + 1]);
        if (spec.order === 1) {
            deletion.successorTails = family[place + 1]?.spec.tails;
        }
    }

    const draggableId = element.getAttribute(kDraggableIdAttribute);
    if (draggableId) {
        deletion.target =
            (canvas.querySelector(
                `[data-target-of="${draggableId}"]`,
            ) as HTMLElement) ?? undefined;
    }
    return deletion;
}

/**
 * Put a deleted element back on its canvas, in the stacking order and in its comic family as they
 * are now. The host still has to finish the job (see ICanvasElementDeletionHost).
 *
 * Throws, so that the undo stack discards itself, only when the restore cannot work at all.
 * Anything else that has changed since the delete, it works around.
 */
function restoreDeletedCanvasElement(
    element: HTMLElement,
    deletion: ICanvasElementDeletion,
): void {
    const canvas = deletion.canvas;
    if (!canvas.isConnected) {
        throw new Error(
            "Cannot undo deleting a canvas element: its canvas is no longer on the page.",
        );
    }
    if (element.isConnected) {
        throw new Error(
            "Cannot undo deleting a canvas element: it is already on the page.",
        );
    }

    insertAtOldPlace(element, deletion);

    // An element without bubble data comes back without any: it was in no family.
    if (element.hasAttribute("data-bubble")) {
        const spec = readBubbleSpec(element);
        const place = findPlaceInFamily(deletion);
        if (place) {
            stayWithFamily(element, place);
            rejoinFamily(element, spec, place, deletion.successorTails);
        } else {
            // None of its family is on the canvas. If it had one, it comes back as a family of
            // one, which is how Comical leaves the last member when the others are deleted. That
            // lets a member whose delete is undone after this one find it and rejoin it.
            if (spec.order) {
                spec.order = 1;
            }
            // Its old level may now be another family's, and the host's numbering takes elements
            // that share a level for one family. A level that nothing has keeps it apart.
            spec.level = unusedLevel(canvas);
            writeBubbleSpec(element, spec);
        }
    }

    // removeDetachedTargets takes a draggable's target away with it; it goes back at the end of
    // the canvas, where makeTargetForDraggable puts a new one.
    if (deletion.target && !deletion.target.isConnected) {
        canvas.appendChild(deletion.target);
    }
}

/**
 * Re-insert `element` where it was in the stacking order: just above the member of its family
 * that was directly below it, or failing that just below its old upper neighbour, or just above
 * its old lower one, or failing all of them on top of everything. The family member comes first
 * because the layer commands move a family as one unit, so an old upper neighbour from outside
 * the family may since have moved away from it.
 */
function insertAtOldPlace(
    element: HTMLElement,
    deletion: ICanvasElementDeletion,
): void {
    const canvas = deletion.canvas;
    const { below, above } = deletion;
    const belowIsHere = below?.parentElement === canvas;
    if (below && belowIsHere && below === deletion.familyBefore?.member) {
        below.after(element);
        return;
    }
    if (above?.parentElement === canvas) {
        canvas.insertBefore(element, above);
        return;
    }
    if (below && belowIsHere) {
        below.after(element);
        return;
    }
    const top = canvasElementsIn(canvas).pop();
    if (top) {
        top.after(element);
    } else {
        canvas.appendChild(element);
    }
}

/** Where in its comic family a restored element goes back. */
interface IPlaceInFamily {
    /** The family's level as it is now. */
    level: number | undefined;
    /** The order in the family that the element takes. */
    order: number;
    /** The member that the place was worked out from. */
    neighbour: HTMLElement;
    /** Whether `neighbour` comes before the element in family order. */
    neighbourIsBefore: boolean;
    /** Whether `neighbour` was below the element in the stacking order when it was deleted. */
    neighbourWasBelow: boolean;
}

/**
 * Where in its comic family the element goes back: just after the member that was before it, or
 * failing that just before the one that was after it. Undefined when neither is still in a family
 * on the canvas, and the element comes back on its own.
 */
function findPlaceInFamily(
    deletion: ICanvasElementDeletion,
): IPlaceInFamily | undefined {
    for (const neighbourIsBefore of [true, false]) {
        const recorded = neighbourIsBefore
            ? deletion.familyBefore
            : deletion.familyAfter;
        if (!recorded || recorded.member.parentElement !== deletion.canvas) {
            continue;
        }
        const spec = readBubbleSpec(recorded.member);
        if (!spec.order) {
            continue;
        }
        return {
            level: spec.level,
            order: spec.order + (neighbourIsBefore ? 1 : 0),
            neighbour: recorded.member,
            neighbourIsBefore,
            neighbourWasBelow: recorded.wasBelow,
        };
    }
    return undefined;
}

/**
 * Keep a re-inserted element with its family when the family itself has moved since the delete
 * (insertAtOldPlace deals with a neighbour from outside the family that has moved). The layer
 * commands move a family as one unit, so a family that has moved is no longer where the element's
 * old neighbours are. Either of two things shows that: the element is on the other side of the
 * family member that its place in the family was worked out from, or it would move the family in
 * the drawing order (see wouldMoveFamily). The element then goes right beside that family member,
 * in family order.
 */
function stayWithFamily(element: HTMLElement, place: IPlaceInFamily): void {
    const siblings = canvasElementsIn(element.parentElement as HTMLElement);
    const neighbourIsBelow =
        siblings.indexOf(place.neighbour) < siblings.indexOf(element);
    if (
        neighbourIsBelow === place.neighbourWasBelow &&
        !wouldMoveFamily(element, place)
    ) {
        return;
    }
    if (place.neighbourIsBefore) {
        place.neighbour.after(element);
    } else {
        place.neighbour.before(element);
    }
}

/**
 * Whether `element`, where it is in the stacking order, would change which elements its family is
 * drawn above. Comical draws by bubble level, and the host numbers the levels from the stacking
 * order, taking a family's place from its lowest member (syncBubbleLevelsToDomOrder). So the
 * element moves the family when it is the lowest member and some other element is below it in the
 * stack without having a lower level than the family, or the reverse.
 */
function wouldMoveFamily(element: HTMLElement, place: IPlaceInFamily): boolean {
    const all = elementsWithBubbleData(element.parentElement as HTMLElement);
    const familyLevel = place.level ?? 0;
    const levelsBelowInStack = new Set(
        all.slice(0, all.indexOf(element)).map(levelOf),
    );
    if (levelsBelowInStack.has(familyLevel)) {
        // A member of the family is lower, and the family keeps its place from that one.
        return false;
    }
    return all.some(
        (other) =>
            other !== element &&
            levelsBelowInStack.has(levelOf(other)) !==
                levelOf(other) < familyLevel,
    );
}

/**
 * The inverse of Comical.deleteBubbleFromFamily, applied to the family as it is now: every member
 * from `place.order` on moves up one, and the element takes that order at the family's level. When
 * it becomes the head again, it takes the current head's whole spec: the family-wide settings and
 * the head's tails, which deleteBubbleFromFamily moved there and which are effectively the family's
 * tail, as they are now (someone may have edited them since). The member it displaces gets back
 * `successorTails`, the tails it had of its own before the delete.
 */
function rejoinFamily(
    element: HTMLElement,
    spec: BubbleSpec,
    place: IPlaceInFamily,
    successorTails: TailSpec[] | undefined,
): void {
    // The element takes order 1 only from the member that was after it and now has that order:
    // the current head.
    const head = place.order === 1 ? place.neighbour : undefined;
    const restoredSpec: BubbleSpec = head
        ? readBubbleSpec(head)
        : { ...spec, level: place.level };
    restoredSpec.order = place.order;

    familyAt(element.parentElement as HTMLElement, place.level)
        .filter((member) => member.element !== element)
        .forEach((member) => {
            if (member.spec.order! < place.order) {
                return;
            }
            member.spec.order = member.spec.order! + 1;
            if (member.element === head && successorTails) {
                member.spec.tails = successorTails;
            }
            writeBubbleSpec(member.element, member.spec);
        });
    writeBubbleSpec(element, restoredSpec);
}

/** The canvas elements that are direct children of `canvas`, bottom of the stack first. */
function canvasElementsIn(canvas: HTMLElement): HTMLElement[] {
    return Array.from(canvas.children).filter((child) =>
        child.classList.contains(kCanvasElementClass),
    ) as HTMLElement[];
}

/**
 * The canvas elements on `canvas` that have bubble data. Bloom gives every canvas element some as
 * the page loads (migrateOldCanvasElements), except ones in a hidden language block; Comical
 * ignores those for levels and families, and so do we.
 */
function elementsWithBubbleData(canvas: HTMLElement): HTMLElement[] {
    return canvasElementsIn(canvas).filter((element) =>
        element.hasAttribute("data-bubble"),
    );
}

/** The bubble level of a canvas element that has bubble data. */
function levelOf(element: HTMLElement): number {
    return readBubbleSpec(element).level ?? 0;
}

/** A bubble level that no canvas element on `canvas` has. */
function unusedLevel(canvas: HTMLElement): number {
    const levels = elementsWithBubbleData(canvas).map(levelOf);
    return Math.max(0, ...levels) + 1;
}

/** A member of a comic family, with its bubble spec as read from the page. */
interface IFamilyMember {
    element: HTMLElement;
    spec: BubbleSpec;
}

/** The members of the comic family at `level` on `canvas`, in family order. */
function familyAt(
    canvas: HTMLElement,
    level: number | undefined,
): IFamilyMember[] {
    return elementsWithBubbleData(canvas)
        .map((element) => ({ element, spec: readBubbleSpec(element) }))
        .filter(({ spec }) => spec.level === level && !!spec.order)
        .sort((a, b) => a.spec.order! - b.spec.order!);
}

/**
 * The element's bubble spec, parsed from its data-bubble attribute the way comicaljs's
 * Bubble.getBubbleSpec does (it stores JSON with backquotes for double quotes).
 */
function readBubbleSpec(element: HTMLElement): BubbleSpec {
    const escapedJson = element.getAttribute("data-bubble");
    if (!escapedJson) {
        throw new Error(
            "A canvas element has no data-bubble; Bloom gives every one a bubble spec.",
        );
    }
    return JSON.parse(escapedJson.replace(/`/g, '"')) as BubbleSpec;
}

/** Store `spec` in the element's data-bubble the way Bubble.persistBubbleSpec does. */
function writeBubbleSpec(element: HTMLElement, spec: BubbleSpec): void {
    element.setAttribute(
        "data-bubble",
        JSON.stringify(spec).replace(/"/g, "`"),
    );
}
