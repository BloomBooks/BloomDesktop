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
    target: HTMLElement,
    holds: "any" | number | undefined,
    piece: HTMLElement,
): void {
    setOrRemove(
        target,
        kTargetHoldsAttribute,
        holds === undefined ? undefined : String(holds),
    );
    const pieceWidth = parseFloat(piece.style.width) || piece.offsetWidth;
    const pieceHeight = parseFloat(piece.style.height) || piece.offsetHeight;
    if (holds === undefined) {
        target.removeAttribute(kTargetCountAttribute);
        target.style.width = `${pieceWidth}px`;
        target.style.height = `${pieceHeight}px`;
        return;
    }
    const places = holds === "any" ? 12 : holds;
    const columns = Math.min(places, 4);
    const rows = Math.ceil(places / columns);
    target.style.width = `${columns * pieceWidth}px`;
    target.style.height = `${rows * pieceHeight}px`;
    const count = readGameMarks(piece, target).targetCount;
    if (holds !== "any" && count !== undefined && count > holds) {
        setTargetCount(target, holds);
    }
}

// Sets how many of its own pieces the target must hold for the answer to be right, at most the
// number that it holds.
export function setTargetCount(
    target: HTMLElement,
    count: number | undefined,
): void {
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

export function setTargetTakesOnlyItsOwnPieces(
    target: HTMLElement,
    onlyItsOwn: boolean,
): void {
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
