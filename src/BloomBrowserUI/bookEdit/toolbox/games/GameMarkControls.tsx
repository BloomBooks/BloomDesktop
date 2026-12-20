import { css } from "@emotion/react";
import * as React from "react";
import { useState } from "react";
import { getTarget } from "bloom-player";
import { Div } from "../../../react_components/l10nComponents";
import { BloomCheckbox } from "../../../react_components/BloomCheckBox";
import {
    doesAnotherPieceShareTarget,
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
}> = (props) => {
    // Each change bumps this, so that the controls show the marks as they now are.
    const [, setVersion] = useState(0);
    // What the author is typing in the count box, which may be empty for a moment.
    const [countText, setCountText] = useState<string | undefined>();
    const target = getTarget(props.piece);
    // Each change writes to the target that the piece has at that moment.
    const currentTarget = () => getTarget(props.piece)!;
    const marks = readGameMarks(props.piece, target);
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
                            disabled={
                                marks.targetHolds !== undefined &&
                                doesAnotherPieceShareTarget(props.piece)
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
                    {marks.targetHolds !== undefined && (
                        <div css={indentCss}>
                            <Div l10nKey="EditTab.Toolbox.DragActivity.TargetHoldsAtMost">
                                At most (empty for any number)
                            </Div>
                            <input
                                css={inputCss}
                                type="number"
                                min={1}
                                step={1}
                                data-testid="game-mark-targetHolds"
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
                                    css={inputCss}
                                    type="number"
                                    min={0}
                                    max={
                                        marks.targetHolds === "any"
                                            ? undefined
                                            : marks.targetHolds
                                    }
                                    step={1}
                                    data-testid="game-mark-targetCount"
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

const indentCss = css`
    margin-left: 1.5em;
`;
const inputCss = css`
    width: 100%;
    box-sizing: border-box;
    margin-top: 2px;
`;
