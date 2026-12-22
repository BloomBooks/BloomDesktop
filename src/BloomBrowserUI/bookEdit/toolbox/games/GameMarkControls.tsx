import { css } from "@emotion/react";
import * as React from "react";
import { useState } from "react";
import { getTarget } from "bloom-player";
import { Div } from "../../../react_components/l10nComponents";
import { BloomCheckbox } from "../../../react_components/BloomCheckBox";
import { useL10n } from "../../../react_components/l10nHooks";
import {
    doesAnotherPieceShareTarget,
    isTargetInterchangeable,
    keepTargetCountWithinHolds,
    readGameMarks,
    setPieceStaysWhereDropped,
    setTargetCount,
    setTargetHolds,
    setTargetTakesOnlyItsOwnPieces,
} from "./gameMarks";

// The controls, in the Game tool's Advanced part, for the marks on the selected piece of a drag page
// and on its target (design §2.7 item 3): the piece stays where it is dropped; the target holds
// several pieces, perhaps up to a number; the answer is how many of its own pieces the target holds;
// the target takes only its own pieces. A target's own pieces are those that share its id, made with
// "Add another piece for this target". Whether authors will see these controls at all is still open
// (§2.7 item 3), so they live in this one component, which the Game tool can leave out.
//
// The piece's target is found again on every render and every change, since the canvas element menu
// can remove a target or make a new one while the piece stays selected.
export const GameMarkControls: React.FunctionComponent<{
    piece: HTMLElement;
    // Makes another piece like this one, for the same target.
    onAddAnotherPiece: () => void;
    // Makes another piece like this one and a target like its target, each right with either.
    onAddInterchangeablePieceAndTarget: () => void;
}> = (props) => {
    // Each change bumps this, so that the controls show the marks as they now are.
    const [, setVersion] = useState(0);
    // What the author is typing in the count box, which may be empty for a moment.
    const [countText, setCountText] = useState<string | undefined>();
    const target = getTarget(props.piece);
    // Each change writes to the target that the piece has at that moment, or to none when the
    // canvas element menu has removed it since the last render; the controls then show that the
    // piece has no target.
    const currentTarget = () => getTarget(props.piece);
    const marks = readGameMarks(props.piece, target);
    // Its pieces come from the word typed in the prompt dialog, which gives them their letters.
    const isSpellingGame =
        props.piece.closest(".bloom-page")?.getAttribute("data-activity") ===
        "drag-letter-to-target";
    // The names that a screen reader gives the two number boxes; the same words show beside them.
    const holdsLabel = useL10n(
        "At most (empty for any number)",
        "EditTab.Toolbox.DragActivity.TargetHoldsAtMost",
    );
    const countLabel = useL10n(
        "The answer is how many of its pieces it holds",
        "EditTab.Toolbox.DragActivity.TargetCountIsAnswer",
    );
    const update = (write: () => void) => {
        write();
        setVersion((v) => v + 1);
    };
    return (
        <div data-testid="game-mark-controls">
            <div data-testid="game-mark-pieceStaysWhereDropped">
                <BloomCheckbox
                    label="This piece stays where it is dropped"
                    l10nKey="EditTab.Toolbox.DragActivity.PieceStaysWhereDropped"
                    checked={marks.pieceStaysWhereDropped}
                    onCheckChanged={(checked) =>
                        update(() =>
                            setPieceStaysWhereDropped(props.piece, !!checked),
                        )
                    }
                />
            </div>
            {target && (
                <>
                    <div data-testid="game-mark-targetHoldsSeveral">
                        <BloomCheckbox
                            label="Its target holds several pieces"
                            l10nKey="EditTab.Toolbox.DragActivity.TargetHoldsSeveral"
                            checked={marks.targetHolds !== undefined}
                            // While other pieces share the target, it must go on holding several.
                            // One of several interchangeable targets holds one piece: if it held
                            // several, it would be the target of all their pieces.
                            disabled={
                                marks.targetHolds !== undefined
                                    ? doesAnotherPieceShareTarget(props.piece)
                                    : isTargetInterchangeable(target)
                            }
                            onCheckChanged={(checked) => {
                                if (
                                    !checked &&
                                    doesAnotherPieceShareTarget(props.piece)
                                ) {
                                    return;
                                }
                                update(() =>
                                    setTargetHolds(
                                        currentTarget(),
                                        checked ? "any" : undefined,
                                        props.piece,
                                    ),
                                );
                            }}
                        />
                    </div>
                    {marks.targetHolds === undefined && !isSpellingGame && (
                        <button
                            data-testid="game-mark-addInterchangeable"
                            onClick={() =>
                                props.onAddInterchangeablePieceAndTarget()
                            }
                        >
                            <Div l10nKey="EditTab.Toolbox.DragActivity.AddInterchangeablePieceAndTarget">
                                Add another piece and target (either piece fits
                                either target)
                            </Div>
                        </button>
                    )}
                    {marks.targetHolds !== undefined && (
                        <div
                            css={css`
                                margin-left: 1.5em;
                            `}
                        >
                            <Div l10nKey="EditTab.Toolbox.DragActivity.TargetHoldsAtMost">
                                At most (empty for any number)
                            </Div>
                            <input
                                css={css`
                                    width: 100%;
                                    box-sizing: border-box;
                                    margin-top: 2px;
                                `}
                                type="number"
                                min={1}
                                step={1}
                                data-testid="game-mark-targetHolds"
                                aria-label={holdsLabel}
                                // While the author types a number such as 12, its first digit must
                                // not cut the count down; that happens once they leave the box.
                                onBlur={() =>
                                    update(() =>
                                        keepTargetCountWithinHolds(
                                            currentTarget(),
                                        ),
                                    )
                                }
                                value={
                                    marks.targetHolds === "any"
                                        ? ""
                                        : marks.targetHolds
                                }
                                onChange={(e) => {
                                    const most = parseInt(e.target.value, 10);
                                    update(() =>
                                        setTargetHolds(
                                            currentTarget(),
                                            most >= 1 ? most : "any",
                                            props.piece,
                                        ),
                                    );
                                }}
                            />
                            <button
                                data-testid="game-mark-addAnotherPiece"
                                onClick={() => props.onAddAnotherPiece()}
                            >
                                <Div l10nKey="EditTab.Toolbox.DragActivity.AddAnotherPiece">
                                    Add another piece for this target
                                </Div>
                            </button>
                            <div data-testid="game-mark-targetCountIsAnswer">
                                <BloomCheckbox
                                    label="The answer is how many of its pieces it holds"
                                    l10nKey="EditTab.Toolbox.DragActivity.TargetCountIsAnswer"
                                    checked={marks.targetCount !== undefined}
                                    onCheckChanged={(checked) => {
                                        setCountText(undefined);
                                        update(() =>
                                            setTargetCount(
                                                currentTarget(),
                                                checked ? 1 : undefined,
                                            ),
                                        );
                                    }}
                                />
                            </div>
                            {marks.targetCount !== undefined && (
                                <input
                                    css={css`
                                        width: 100%;
                                        box-sizing: border-box;
                                        margin-top: 2px;
                                    `}
                                    type="number"
                                    min={0}
                                    max={
                                        marks.targetHolds === "any"
                                            ? undefined
                                            : marks.targetHolds
                                    }
                                    step={1}
                                    data-testid="game-mark-targetCount"
                                    aria-label={countLabel}
                                    value={countText ?? marks.targetCount}
                                    onChange={(e) => {
                                        // The box may be empty while the author types; the target
                                        // keeps its last whole number until then.
                                        setCountText(e.target.value);
                                        const count = parseInt(
                                            e.target.value,
                                            10,
                                        );
                                        if (count >= 0) {
                                            update(() =>
                                                setTargetCount(
                                                    currentTarget(),
                                                    count,
                                                ),
                                            );
                                        }
                                    }}
                                    onBlur={() => setCountText(undefined)}
                                />
                            )}
                        </div>
                    )}
                    <div data-testid="game-mark-targetTakesOnlyItsOwnPieces">
                        <BloomCheckbox
                            label="Its target takes only its own pieces"
                            l10nKey="EditTab.Toolbox.DragActivity.TargetTakesOnlyItsOwnPieces"
                            checked={marks.targetTakesOnlyItsOwnPieces}
                            onCheckChanged={(checked) =>
                                update(() =>
                                    setTargetTakesOnlyItsOwnPieces(
                                        currentTarget(),
                                        !!checked,
                                    ),
                                )
                            }
                        />
                    </div>
                </>
            )}
        </div>
    );
};
