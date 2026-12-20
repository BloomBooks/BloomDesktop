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
export function setTargetHolds(
    target: HTMLElement,
    holds: "any" | number | undefined,
): void {
    setOrRemove(
        target,
        kTargetHoldsAttribute,
        holds === undefined ? undefined : String(holds),
    );
    if (holds === undefined) {
        target.removeAttribute(kTargetCountAttribute);
    }
}

export function setTargetCount(
    target: HTMLElement,
    count: number | undefined,
): void {
    setOrRemove(
        target,
        kTargetCountAttribute,
        count === undefined ? undefined : String(count),
    );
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
