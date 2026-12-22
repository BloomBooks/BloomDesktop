import {
    getTarget,
    kDropAnywhereAttribute,
    kTargetAcceptsAttribute,
    kTargetCountAttribute,
    kTargetHoldsAttribute,
} from "bloom-player";

// Reading and writing the marks that a drag page's targets and pieces can carry (design §2.7 item
// 3), which bloom-player's drag code carries out: a target that holds several pieces, a target whose
// answer is how many of its own pieces it holds, a target that takes only its own pieces, and a
// piece that stays where it is dropped. The Game tool's mark controls write them only through these
// functions.

// What the mark controls show for a piece and its target.
export type GameMarks = {
    // The piece stays where it is dropped when no target takes it.
    pieceStaysWhereDropped: boolean;
    // The target holds several pieces: "any" number, or at most this many. Undefined: one, as
    // ordinary targets do.
    targetHolds: "any" | number | undefined;
    // The number of its own pieces that the target must hold for the answer to be right. Only for a
    // target that holds several.
    targetCount: number | undefined;
    // The target takes only its own pieces (those whose data-draggable-id is its data-target-of).
    targetTakesOnlyItsOwnPieces: boolean;
};

// The marks of a piece and of its target, as the controls show them.
export function readGameMarks(
    piece: HTMLElement,
    target: HTMLElement | undefined,
): GameMarks {
    const count = parseInt(
        target?.getAttribute(kTargetCountAttribute) ?? "",
        10,
    );
    return {
        pieceStaysWhereDropped: piece.hasAttribute(kDropAnywhereAttribute),
        targetHolds: readTargetHolds(target),
        targetCount: isNaN(count) ? undefined : count,
        targetTakesOnlyItsOwnPieces:
            !!target &&
            target.getAttribute(kTargetAcceptsAttribute) ===
                target.getAttribute("data-target-of"),
    };
}

// bloom-player's drag code takes any value that is not a whole number as "any".
function readTargetHolds(
    target: HTMLElement | undefined,
): "any" | number | undefined {
    const holds = target?.getAttribute(kTargetHoldsAttribute);
    if (holds === null || holds === undefined) {
        return undefined;
    }
    return parseInt(holds, 10) || "any";
}

// Takes away the marks that only a piece has, as when an element stops being a piece.
export function clearPieceMarks(element: HTMLElement): void {
    element.removeAttribute(kDropAnywhereAttribute);
}

// Makes the piece stay where it is dropped when no target takes it, or go back to its start as
// pieces do.
export function setPieceStaysWhereDropped(
    piece: HTMLElement,
    stays: boolean,
): void {
    setOrRemove(piece, kDropAnywhereAttribute, stays ? "" : undefined);
}

// Makes the target hold several pieces ("any", or at most a number of them), or only one again,
// which also takes away a count, since only a target that holds several can count.
//
// The target is sized to hold them (sizeTargetToHold), since an author cannot resize a target and the
// Game tool otherwise keeps it the size of one piece. Holding one again, it is the size of one piece.
// A count above the new number comes down to it.
export function setTargetHolds(
    target: HTMLElement | undefined,
    holds: "any" | number | undefined,
    piece: HTMLElement,
): void {
    if (!target) return;
    setOrRemove(
        target,
        kTargetHoldsAttribute,
        holds === undefined ? undefined : String(holds),
    );
    if (holds === undefined) {
        target.removeAttribute(kTargetCountAttribute);
    }
    sizeTargetToHold(target, piece);
}

// Gives the target room for as many pieces of `piece`'s size as it holds, in rows of up to four; a
// target that holds one is the size of one piece. A target that holds any number has room for the
// pieces that it has now, and for two at least, in a shape that covers nothing else on the page (see
// findShapeForAnyNumber).
export function sizeTargetToHold(
    target: HTMLElement,
    piece: HTMLElement,
): void {
    const {
        count,
        width: pieceWidth,
        height: pieceHeight,
    } = measurePiecesLike(piece);
    const holds = readTargetHolds(target);
    const { columns, rows } =
        holds === "any"
            ? findShapeForAnyNumber(
                  target,
                  Math.max(count, 2),
                  pieceWidth,
                  pieceHeight,
              )
            : shapeWithColumns(holds ?? 1, Math.min(holds ?? 1, 4));
    target.style.width = `${columns * pieceWidth}px`;
    target.style.height = `${rows * pieceHeight}px`;
    sizesForScaling.delete(target);
}

// How many pieces share the id of this one, itself included, and the largest width and height among
// them, so that the size of their target does not depend on which is selected.
function measurePiecesLike(piece: HTMLElement): {
    count: number;
    width: number;
    height: number;
} {
    const id = piece.getAttribute("data-draggable-id");
    const page = piece.closest(".bloom-page");
    const pieces =
        id && page
            ? Array.from(
                  page.querySelectorAll<HTMLElement>(
                      `[data-draggable-id="${id}"]`,
                  ),
              )
            : [piece];
    return {
        count: pieces.length,
        width: Math.max(
            ...pieces.map((p) => parseFloat(p.style.width) || p.offsetWidth),
        ),
        height: Math.max(
            ...pieces.map((p) => parseFloat(p.style.height) || p.offsetHeight),
        ),
    };
}

// The size of a target that holds any number, and of its largest piece, when scaleTargetWithPieces
// first saw it at its present number of places.
const sizesForScaling = new WeakMap<
    HTMLElement,
    {
        targetWidth: number;
        targetHeight: number;
        pieceWidth: number;
        pieceHeight: number;
    }
>();

// Brings the target to the size of its pieces after the author has selected, moved or resized one, or
// moved the target (adjustTarget). A target that holds any number keeps its places, and grows and
// shrinks with its pieces. It is not sized afresh, since it may have been made large on purpose, such
// as a table to put money on, and since this is called at every step of a drag, where the best shape
// for each place it passes over would change its size.
export function scaleTargetWithPieces(
    target: HTMLElement,
    piece: HTMLElement,
): void {
    if (readTargetHolds(target) !== "any") {
        sizeTargetToHold(target, piece);
        return;
    }
    const { width, height } = measurePiecesLike(piece);
    const before = sizesForScaling.get(target);
    if (!before) {
        sizesForScaling.set(target, {
            targetWidth: parseFloat(target.style.width),
            targetHeight: parseFloat(target.style.height),
            pieceWidth: width,
            pieceHeight: height,
        });
        return;
    }
    target.style.width = `${(before.targetWidth * width) / before.pieceWidth}px`;
    target.style.height = `${(before.targetHeight * height) / before.pieceHeight}px`;
}

// Gives a target that holds any number room for a piece that has just been added, if it has not got it
// already and there is room on the page. It never loses places.
export function makeRoomForAddedPiece(
    target: HTMLElement,
    piece: HTMLElement,
): void {
    if (readTargetHolds(target) !== "any") {
        return;
    }
    const { count, width, height } = measurePiecesLike(piece);
    const countPlaces = () =>
        Math.floor(parseFloat(target.style.width) / width) *
        Math.floor(parseFloat(target.style.height) / height);
    const placesBefore = countPlaces();
    if (placesBefore >= count) {
        return;
    }
    const { width: widthBefore, height: heightBefore } = target.style;
    sizeTargetToHold(target, piece);
    if (countPlaces() <= placesBefore) {
        target.style.width = widthBefore;
        target.style.height = heightBefore;
    }
}

type TargetShape = { columns: number; rows: number };

function shapeWithColumns(places: number, columns: number): TargetShape {
    return { columns, rows: Math.ceil(places / columns) };
}

// The widest shape of up to four columns with this many places that stays on the page and covers no
// other target or canvas element, except those that one piece on the target would cover too, such as a
// picture that the target lies on. The target's own pieces are not in the way, since the player moves
// them, and nor is what shows only on the Correct or Wrong screen.
// When none fits, the same with fewer places, down to the size of one
// piece: the pieces that have no place then go below the others.
function findShapeForAnyNumber(
    target: HTMLElement,
    places: number,
    pieceWidth: number,
    pieceHeight: number,
): TargetShape {
    const canvas = target.parentElement;
    const left = parseFloat(target.style.left) || 0;
    const top = parseFloat(target.style.top) || 0;
    const others = Array.from(
        canvas?.querySelectorAll<HTMLElement>(
            ":scope > .bloom-canvas-element, :scope > [data-target-of]",
        ) ?? [],
    ).filter(
        (other) =>
            other !== target &&
            other.getAttribute("data-draggable-id") !==
                target.getAttribute("data-target-of") &&
            !other.classList.contains("drag-item-correct") &&
            !other.classList.contains("drag-item-wrong"),
    );
    const covers = (shape: TargetShape, other: HTMLElement) => {
        const otherLeft = parseFloat(other.style.left) || 0;
        const otherTop = parseFloat(other.style.top) || 0;
        return (
            left < otherLeft + (parseFloat(other.style.width) || 0) &&
            otherLeft < left + shape.columns * pieceWidth &&
            top < otherTop + (parseFloat(other.style.height) || 0) &&
            otherTop < top + shape.rows * pieceHeight
        );
    };
    const onePiece = { columns: 1, rows: 1 };
    const inTheWay = others.filter((other) => !covers(onePiece, other));
    const isOnPage = (shape: TargetShape) =>
        // (A canvas that is not laid out has no size.)
        !canvas?.clientWidth ||
        (left + shape.columns * pieceWidth <= canvas.clientWidth &&
            top + shape.rows * pieceHeight <= canvas.clientHeight);
    for (let count = places; count > 1; count--) {
        for (let columns = Math.min(count, 4); columns >= 1; columns--) {
            const shape = shapeWithColumns(count, columns);
            if (
                isOnPage(shape) &&
                !inTheWay.some((other) => covers(shape, other))
            ) {
                return shape;
            }
        }
    }
    return onePiece;
}

// Brings the target's count down to no more than the number it holds. Called when the author has
// finished typing that number, so that its first digit (the 1 of 12) does not cut the count.
export function keepTargetCountWithinHolds(
    target: HTMLElement | undefined,
): void {
    if (!target) return;
    const holds = readTargetHolds(target);
    if (typeof holds === "number") {
        lowerTargetCountTo(target, holds);
    }
}

// Brings the target's count down to no more than the pieces of its own that there are. Called when
// a piece stops sharing the target; while the author is still adding pieces, a count above them is
// left alone.
export function keepTargetCountWithinPieces(
    target: HTMLElement | undefined,
): void {
    if (!target) return;
    const ownId = target.getAttribute("data-target-of");
    const page = target.closest(".bloom-page");
    if (page) {
        lowerTargetCountTo(
            target,
            page.querySelectorAll(`[data-draggable-id="${ownId}"]`).length,
        );
    }
}

function lowerTargetCountTo(target: HTMLElement, most: number): void {
    const count = parseInt(
        target.getAttribute(kTargetCountAttribute) ?? "",
        10,
    );
    if (!isNaN(count) && count > most) {
        target.setAttribute(kTargetCountAttribute, String(most));
    }
}

// A target that is gone (undefined) gets nothing written, in this and the other target setters.
// Sets how many of its own pieces the target must hold for the answer to be right, at most the
// number that it holds.
export function setTargetCount(
    target: HTMLElement | undefined,
    count: number | undefined,
): void {
    if (!target) return;
    const holds = parseInt(
        target.getAttribute(kTargetHoldsAttribute) ?? "",
        10,
    );
    const allowed =
        count !== undefined && !isNaN(holds) ? Math.min(count, holds) : count;
    setOrRemove(
        target,
        kTargetCountAttribute,
        allowed === undefined ? undefined : String(allowed),
    );
}

// The other pieces of the page that have the same id as this one: those that share its target (made
// by "Add another piece for this target"), or that are interchangeable with it (made by "Add another
// piece and target").
function getOtherPiecesWithSameId(piece: HTMLElement): HTMLElement[] {
    const id = piece.getAttribute("data-draggable-id");
    const page = piece.closest(".bloom-page");
    if (!id || !page) {
        return [];
    }
    return Array.from(
        page.querySelectorAll<HTMLElement>(`[data-draggable-id="${id}"]`),
    ).filter((other) => other !== piece);
}

export function doesAnotherPieceHaveSameId(piece: HTMLElement): boolean {
    return getOtherPiecesWithSameId(piece).length > 0;
}

// Whether a piece other than this one shares its target (made by "Add another piece for this
// target"), so that the target must stay when this piece stops being part of the answer. False for
// interchangeable pieces, which each have a target of their own.
export function doesAnotherPieceShareTarget(piece: HTMLElement): boolean {
    const others = getOtherPiecesWithSameId(piece);
    if (others.length === 0) {
        return false;
    }
    const target = getTarget(piece);
    return !!target && others.some((other) => getTarget(other) === target);
}

// Whether the page has other targets with the same id as this one, so that the pieces of that id are
// right in any of them.
export function isTargetInterchangeable(target: HTMLElement): boolean {
    const id = target.getAttribute("data-target-of");
    const page = target.closest(".bloom-page");
    return (
        !!page && page.querySelectorAll(`[data-target-of="${id}"]`).length > 1
    );
}

// Runs `action`, which may change the order of the page's canvas elements, and keeps each
// interchangeable piece with the target it had. The nth piece of an id goes with its nth target, so
// the targets are put in the pieces' new order; otherwise a target would be left with the picture and
// the size of another piece. Targets that hold several pieces are left as they are.
export function keepTargetsWithTheirPieces<T>(
    piece: HTMLElement,
    action: () => T,
): T {
    const id = piece.getAttribute("data-draggable-id");
    const page = piece.closest(".bloom-page");
    const find = (selector: string) =>
        id && page
            ? Array.from(page.querySelectorAll<HTMLElement>(selector))
            : [];
    const targets = find(`[data-target-of="${id}"]`);
    if (
        targets.length < 2 ||
        targets.some((target) => target.hasAttribute(kTargetHoldsAttribute))
    ) {
        return action();
    }
    const targetOfPiece = new Map(
        find(`[data-draggable-id="${id}"]`).map((p) => [p, getTarget(p)]),
    );
    const result = action();
    const inNewOrder = find(`[data-draggable-id="${id}"]`)
        .map((p) => targetOfPiece.get(p))
        .filter((target): target is HTMLElement => !!target);
    // Any that no piece has stay last.
    inNewOrder.push(...targets.filter((t) => !inNewOrder.includes(t)));
    if (inNewOrder.some((target, i) => target !== targets[i])) {
        const places = targets.map((target) => {
            const place = target.ownerDocument.createComment("");
            target.replaceWith(place);
            return place;
        });
        places.forEach((place, i) => place.replaceWith(inNewOrder[i]));
    }
    return result;
}

// Makes the target take only its own pieces (those that share its id), or any piece.
export function setTargetTakesOnlyItsOwnPieces(
    target: HTMLElement | undefined,
    onlyItsOwn: boolean,
): void {
    if (!target) return;
    setOrRemove(
        target,
        kTargetAcceptsAttribute,
        onlyItsOwn ? (target.getAttribute("data-target-of") ?? "") : undefined,
    );
}

function setOrRemove(
    element: HTMLElement,
    name: string,
    value: string | undefined,
): void {
    if (value === undefined) {
        element.removeAttribute(name);
    } else {
        element.setAttribute(name, value);
    }
}
