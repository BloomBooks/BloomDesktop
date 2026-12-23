// The marks that an author can put on the targets and pieces of a drag game (BL-17588), made with
// the Advanced controls of the Game tool while a piece is selected, and played in the Play tab: a
// target that takes only its own pieces, one that holds several, one whose answer is a number of
// pieces, and a piece that stays where it is dropped.
//
// The template's "Drag Images to Targets" has three pieces, each with a target of its own.

import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    addPiecesForTarget,
    markPieceStaysWhereDropped,
    markTargetOfPiece,
    type IGameTargetMarks,
} from "../helpers/gameAdvancedControls";
import {
    dragInPlay,
    expectGameState,
    expectPiecesOnTarget,
    gamePieces,
    gameTarget,
    getPieceIds,
    pressGameButton,
} from "../helpers/gamePlay";
import { clickGameTab, makeBookWithGamePage } from "../helpers/games";

test.use({
    collectionSpec: {
        name: "game-drag-marks",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test("A target that takes only its own pieces sends another piece back, and an ordinary target takes it", async ({
    page,
}) => {
    await makeBookWithGamePage(page, "Drag Images to Targets", "portrait");
    const [first, second, third] = await getPieceIds(page);
    await markTargetOfPiece(page, first, { takesOnlyItsOwnPieces: true });

    await clickGameTab(page, "Play");
    await dragInPlay(page, gamePieces(page, second), gameTarget(page, third));
    await expectPiecesOnTarget(
        page,
        second,
        third,
        1,
        "An ordinary target should take another target's piece",
    );
    await dragInPlay(page, gamePieces(page, second), gameTarget(page, first));
    await expectPiecesOnTarget(
        page,
        second,
        first,
        0,
        "The marked target should refuse another target's piece",
    );
    for (const id of [first, second, third]) {
        await dragInPlay(page, gamePieces(page, id), gameTarget(page, id));
        await expectPiecesOnTarget(
            page,
            id,
            id,
            1,
            `The piece ${id} should lie on its own target`,
        );
    }
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "right", buttons: [] },
        "With every piece on its own target the answer should be right",
    );
});

/** A target that holds several pieces, and what Play makes of different numbers of them. */
interface ISeveralPiecesCase {
    title: string;
    /** How many pieces the author gives the target. */
    pieces: number;
    marks: IGameTargetMarks;
    /** For each number of pieces dropped on it, how many it then holds, and the outcome. */
    rounds: Array<{ drop: number; holds: number; outcome: "right" | "wrong" }>;
}

const severalPiecesCases: ISeveralPiecesCase[] = [
    {
        title: "A target that holds several pieces wants every piece made for it",
        pieces: 2,
        marks: { holds: 2 },
        rounds: [
            { drop: 1, holds: 1, outcome: "wrong" },
            { drop: 2, holds: 2, outcome: "right" },
        ],
    },
    {
        title: "A target whose answer is a count wants exactly that many of its pieces",
        pieces: 3,
        marks: { holds: 3, count: 2 },
        rounds: [
            { drop: 1, holds: 1, outcome: "wrong" },
            { drop: 3, holds: 3, outcome: "wrong" },
            { drop: 2, holds: 2, outcome: "right" },
        ],
    },
    {
        title: "A target that holds at most two sends its last piece back when a third comes",
        pieces: 3,
        marks: { holds: 2, count: 2 },
        rounds: [{ drop: 3, holds: 2, outcome: "right" }],
    },
];

for (const target of severalPiecesCases) {
    test(target.title, async ({ page }) => {
        await makeBookWithGamePage(page, "Drag Images to Targets", "portrait");
        const [first, ...others] = await getPieceIds(page);
        await markTargetOfPiece(page, first, target.marks);
        await addPiecesForTarget(page, first, target.pieces);

        await clickGameTab(page, "Play");
        for (const round of target.rounds) {
            for (const id of others)
                await dragInPlay(
                    page,
                    gamePieces(page, id),
                    gameTarget(page, id),
                );
            // Later pieces lie on top of earlier ones, so take them from the last.
            for (let n = 1; n <= round.drop; n++) {
                await dragInPlay(
                    page,
                    gamePieces(page, first).nth(target.pieces - n),
                    gameTarget(page, first),
                );
            }
            await expectPiecesOnTarget(
                page,
                first,
                first,
                round.holds,
                `After ${round.drop} of its pieces are dropped on it, the target should hold ${round.holds}`,
            );
            await pressGameButton(page, "Check");
            await expectGameState(
                page,
                {
                    outcome: round.outcome,
                    buttons:
                        round.outcome === "right"
                            ? []
                            : ["Try Again", "Show Answer"],
                },
                `With ${round.holds} of its pieces on the target the answer should be ${round.outcome}`,
            );
            // Try Again sends every piece back to its start.
            if (round.outcome === "wrong")
                await pressGameButton(page, "Try Again");
        }
    });
}

test("A target that holds any number of pieces covers no other target, so every piece can be placed", async ({
    page,
}) => {
    await makeBookWithGamePage(page, "Drag Images to Targets", "portrait");
    const ids = await getPieceIds(page);
    await markTargetOfPiece(page, ids[0], { holds: "any" });
    await addPiecesForTarget(page, ids[0], 2);

    await clickGameTab(page, "Play");
    // The second piece lies on top of the first, so take it first.
    for (const n of [1, 0])
        await dragInPlay(
            page,
            gamePieces(page, ids[0]).nth(n),
            gameTarget(page, ids[0]),
        );
    for (const id of ids.slice(1))
        await dragInPlay(page, gamePieces(page, id), gameTarget(page, id));
    for (const id of ids)
        await expectPiecesOnTarget(
            page,
            id,
            id,
            id === ids[0] ? 2 : 1,
            `Every piece ${id} should lie on its own target`,
        );
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "right", buttons: [] },
        "With every piece on its own target the answer should be right",
    );
});

test("A piece that stays where it is dropped is still there on the Wrong screen, and an unplaced ordinary piece is not", async ({
    page,
}) => {
    await makeBookWithGamePage(page, "Drag Images to Targets", "portrait");
    const [marked, ordinary] = await getPieceIds(page);
    await markPieceStaysWhereDropped(page, marked);

    await clickGameTab(page, "Play");
    const piece = gamePieces(page, marked);
    // Where the piece is on its canvas, not in the window: in a window that is shorter than the
    // page, pressGameButton scrolls to the Check button before pressing it.
    const placeOnCanvas = () =>
        piece.evaluate((e: HTMLElement) => ({
            left: e.offsetLeft,
            top: e.offsetTop,
        }));
    const start = await placeOnCanvas();
    // The bottom left of the page, where there is no target.
    await dragInPlay(
        page,
        piece,
        editablePageFrame(page).locator(".bloom-page .bloom-canvas").first(),
        { xFraction: 0.2, yFraction: 0.9 },
    );
    const dropped = await placeOnCanvas();
    expect(
        dropped,
        "The marked piece should stay where it was dropped",
    ).not.toEqual(start);

    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "wrong", buttons: ["Try Again", "Show Answer"] },
        "With no piece on its target the answer should be wrong",
    );
    await expect(
        gamePieces(page, ordinary),
        "An ordinary piece that was not placed should be hidden",
    ).toBeHidden();
    await expect(
        piece,
        "The marked piece should still show on the Wrong screen",
    ).toBeVisible();
    expect(
        await placeOnCanvas(),
        "The marked piece should still be where it was dropped",
    ).toEqual(dropped);
});
