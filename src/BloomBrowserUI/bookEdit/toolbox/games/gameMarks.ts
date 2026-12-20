import {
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
// The target is sized to hold that many pieces of `piece`'s size, since an author cannot resize a
// target and the Game tool otherwise keeps it the size of one piece: in rows of up to four, or four
// across and three down for "any". Holding one again, it is the size of one piece. A count above
// the new number comes down to it.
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

// Gives the target room for as many pieces of `piece`'s size as it holds: rows of up to four, or
// four across and three down for "any"; a target that holds one is the size of one piece. An
// author cannot resize a target, so the Game tool calls this again when the piece changes size
// (adjustTarget).
export function sizeTargetToHold(
    target: HTMLElement,
    piece: HTMLElement,
): void {
    // Every piece that shares the target, so that its size does not depend on which is selected;
    // its places are as large as the largest of them.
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
    const pieceWidth = Math.max(
        ...pieces.map((p) => parseFloat(p.style.width) || p.offsetWidth),
    );
    const pieceHeight = Math.max(
        ...pieces.map((p) => parseFloat(p.style.height) || p.offsetHeight),
    );
    const places = countPlacesOf(target);
    const columns = Math.min(places, 4);
    const rows = Math.ceil(places / columns);
    target.style.width = `${columns * pieceWidth}px`;
    target.style.height = `${rows * pieceHeight}px`;
}

// How many pieces the target is sized to hold.
function countPlacesOf(target: HTMLElement): number {
    const holds = readTargetHolds(target);
    if (holds === undefined) {
        return 1;
    }
    return holds === "any" ? 12 : holds;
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

// Whether a piece other than this one shares its target (made by "Add another piece for this
// target"), so that the target must stay when this piece stops being part of the answer.
export function doesAnotherPieceShareTarget(piece: HTMLElement): boolean {
    const id = piece.getAttribute("data-draggable-id");
    const page = piece.closest(".bloom-page");
    if (!id || !page) {
        return false;
    }
    return Array.from(
        page.querySelectorAll(`[data-draggable-id="${id}"]`),
    ).some((other) => other !== piece);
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
