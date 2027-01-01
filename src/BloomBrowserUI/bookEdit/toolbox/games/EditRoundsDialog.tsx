import {
    closestCenter,
    DndContext,
    DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    UniqueIdentifier,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { css } from "@emotion/react";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";
import RemoveIcon from "@mui/icons-material/Remove";
import { Checkbox, IconButton, MenuItem } from "@mui/material";
import $ from "jquery";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import {
    BloomDialog,
    DialogBottomButtons,
    DialogMiddle,
    DialogTitle,
} from "../../../react_components/BloomDialog/BloomDialog";
import {
    IBloomDialogEnvironmentParams,
    useSetupBloomDialog,
} from "../../../react_components/BloomDialog/BloomDialogPlumbing";
import { DialogCancelButton } from "../../../react_components/BloomDialog/commonDialogComponents";
import BloomButton from "../../../react_components/bloomButton";
import BloomSelect from "../../../react_components/bloomSelect";
import { Div, Span } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import { postBoolean, wrapAxios } from "../../../utils/bloomApi";
import { useMountEffect } from "../../../utils/useMountEffect";
import { renderRoot } from "../../../utils/reactRender";
import {
    getToolboxBundleExports,
    getWorkspaceBundleExports,
} from "../../js/workspaceFrames";
import {
    Choice,
    copyRound,
    DraftRound,
    DraftValue,
    isItemValid,
    isRoundValid,
    loadRoundsColumns,
    readDraftRounds,
    RoundsColumn,
    TextByLanguage,
    makeRows,
} from "./gameRounds";
import {
    changeGame,
    getGameOfPage,
    kGameAttribute,
    LevelOfGame,
    loadGamesOfBook,
} from "./gamesOfBook";
import { GameMediaSet, loadGameMediaSets } from "./gameMediaSets";
import { RoundMediaChooser } from "./RoundMediaChooser";
import { useLevelLabel } from "./useLevelLabel";

const kErrorColor = "#d32f2f";
// In the menu of sets, which needs a value for it.
const kNoSet = "none";

// Everything on the first line of a round is centered in this height, whatever stands under it.
const kLineHeight = "32px";
const onFirstLine = css`
    height: ${kLineHeight};
    display: flex;
    align-items: center;
`;

const fieldCss = css`
    height: ${kLineHeight};
    box-sizing: border-box;
    padding: 0 6px;
    border: 1px solid #b0b0b0;
    border-radius: 4px;
    background: white;
    // The page's own rules for its text reach this field, and make it huge.
    font-family: inherit;
    font-size: 14px !important;
    line-height: normal !important;
    &[aria-invalid="true"] {
        border-color: ${kErrorColor};
        outline: 1px solid ${kErrorColor};
    }
`;

// How many of the rounds of a level a game has, and in which order.
type WayToPlay = "inOrder" | "shuffled" | "random";

// A level as the author edits it.
type DraftLevel = {
    id: string;
    rounds: DraftRound[];
    play: WayToPlay;
    // For "random": how many rounds, as it stands in the field.
    limit: string;
    // The set from which the rounds take their images. Undefined: the image of the page.
    mediaPage?: string;
};

const kId = "EditTab.Toolbox.GameTool.EditRounds.";

const countPlayed = (draft: DraftLevel) =>
    draft.rounds.filter((round) => round.isPlayed).length;
const isLimitValid = (draft: DraftLevel) =>
    draft.play !== "random" || /^[1-9]\d*$/.test(draft.limit);

function getWayToPlay(level: LevelOfGame): WayToPlay {
    if (level.stopAfterRounds !== undefined) return "random";
    return level.shuffleRounds ? "shuffled" : "inOrder";
}

// What shows only for the row that the mouse is in, or the button that has the focus.
const kDeleteClass = "delete-in-row";
const showDeleteOnHover = css`
    .${kDeleteClass} {
        opacity: 0;
    }
    &:hover .${kDeleteClass}, .${kDeleteClass}:focus-visible {
        opacity: 1;
    }
`;

// The levels of a scripted game, one below the other, each with its rounds: which are played, and the values of each. The
// columns, their names and what their values may be come from the game's script (gameRounds.ts). Nothing is saved until OK.
export const EditRoundsDialog: React.FunctionComponent<{
    levels: LevelOfGame[];
    // The ids of the levels that a page or a button starts.
    usedLevels: string[];
    columns: RoundsColumn[];
    mediaSets: GameMediaSet[];
    // The dialog stays until this is done. When it fails, the author sees the error and the dialog stays open.
    onSave: (levels: LevelOfGame[]) => Promise<void>;
    dialogEnvironment?: IBloomDialogEnvironmentParams;
}> = (props) => {
    const { closeDialog, propsForBloomDialog } = useSetupBloomDialog(
        props.dialogEnvironment,
    );
    // Locks the rest of the workspace while the dialog is open, because the page must still be there at OK.
    // It is an effect because Bloom must also hear when the dialog closes in some other way than by its buttons.
    useEffect(() => {
        postBoolean("editView/setModalState", propsForBloomDialog.open);
        const workspace = getWorkspaceBundleExports();
        workspace?.coverAllButPage(propsForBloomDialog.open);
        return () => workspace?.coverAllButPage(false);
    }, [propsForBloomDialog.open]);

    const [drafts, setDrafts] = useState<DraftLevel[]>(() =>
        props.levels.map((level) => ({
            id: level.id,
            rounds: readDraftRounds(level.rounds, props.columns),
            play: getWayToPlay(level),
            limit: String(level.stopAfterRounds ?? ""),
            // The page of the set can be gone.
            mediaPage: props.mediaSets.find(
                (set) => set.pageId === level.mediaPage,
            )?.pageId,
        })),
    );
    const changeLevel = (id: string, change: Partial<DraftLevel>) =>
        setDrafts((old) =>
            old.map((draft) =>
                draft.id === id ? { ...draft, ...change } : draft,
            ),
        );
    // The round just added, whose first field takes the focus.
    const addedKey = useRef<number | undefined>(undefined);
    const addRound = (draft: DraftLevel) => {
        const added = copyRound(
            draft.rounds[draft.rounds.length - 1],
            props.columns,
        );
        addedKey.current = added.key;
        changeLevel(draft.id, { rounds: [...draft.rounds, added] });
    };
    const addLevel = () => {
        const { rounds, mediaPage } = drafts[drafts.length - 1];
        const added = copyRound(rounds[rounds.length - 1], props.columns);
        addedKey.current = added.key;
        setDrafts([
            ...drafts,
            {
                id: crypto.randomUUID(),
                rounds: [added],
                play: "inOrder",
                limit: "",
                mediaPage,
            },
        ]);
    };

    const title = useL10n(
        "Levels and Rounds",
        "EditTab.Toolbox.GameTool.LevelsAndRounds",
    );
    const canSave = drafts.every(
        (draft) =>
            countPlayed(draft) > 0 &&
            isLimitValid(draft) &&
            draft.rounds.every((round) => isRoundValid(round, props.columns)),
    );
    const isUsedLevelDeleted = props.levels.some(
        ({ id }) =>
            props.usedLevels.includes(id) &&
            !drafts.some((draft) => draft.id === id),
    );

    const [isMoving, setIsMoving] = useState(false);
    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        }),
    );
    const move = (e: DragEndEvent) => {
        setIsMoving(false);
        const { active, over } = e;
        if (over) {
            setDrafts((old) =>
                isLevel(active.id)
                    ? arrayMove(
                          old,
                          old.findIndex((draft) => draft.id === active.id),
                          old.findIndex((draft) => draft.id === over.id),
                      )
                    : moveRound(old, active.id as number, over.id as number),
            );
        }
    };

    const [isSaving, setIsSaving] = useState(false);
    const cancel = () => {
        if (!isSaving) closeDialog();
    };
    const save = () => {
        setIsSaving(true);
        const saving = props.onSave(
            drafts.map((draft) => ({
                id: draft.id,
                rounds: makeRows(
                    forgetMediaOfOtherSets(draft, props.mediaSets),
                    props.columns,
                ),
                ...(draft.play !== "inOrder" && { shuffleRounds: true }),
                ...(draft.play === "random" && {
                    stopAfterRounds: Number(draft.limit),
                }),
                ...(draft.mediaPage && { mediaPage: draft.mediaPage }),
            })),
        );
        void wrapAxios(
            saving.then(closeDialog, (error) => {
                setIsSaving(false);
                // wrapAxios shows it.
                throw error;
            }),
            true,
            "editView/games",
        );
    };

    return (
        <BloomDialog
            {...propsForBloomDialog}
            onCancel={cancel}
            // Escape while something is being moved puts it back, and must not close the dialog.
            disableEscapeKeyDown={isMoving}
            maxWidth={false}
            // The size goes on the frame of the dialog: a css or className here would also reach the layer behind it.
            // The top left corner stays put while the author drags the bottom right one.
            PaperProps={{
                style: {
                    position: "absolute",
                    top: "4vh",
                    left: "max(8px, calc(50% - 340px))",
                    width: "min(680px, calc(100vw - 16px))",
                    height: "min(640px, 90vh)",
                    minWidth: 360,
                    minHeight: 320,
                    overflow: "hidden",
                    resize: "both",
                },
            }}
        >
            <DialogTitle title={title} preventCloseButton={isSaving} />
            <DialogMiddle
                css={css`
                    // Only the list scrolls.
                    overflow: hidden;
                    min-height: 0;
                `}
            >
                <div
                    css={css`
                        flex: 1 1 0;
                        min-height: 80px;
                        overflow: auto;
                        font-size: 14px;
                    `}
                >
                    <DndContext
                        sensors={sensors}
                        // A level goes among levels, and a round among rounds, also those of another level.
                        collisionDetection={(args) =>
                            closestCenter({
                                ...args,
                                droppableContainers:
                                    args.droppableContainers.filter(
                                        ({ id }) =>
                                            isLevel(id) ===
                                            isLevel(args.active.id),
                                    ),
                            })
                        }
                        onDragStart={() => setIsMoving(true)}
                        onDragEnd={move}
                        onDragCancel={() => setIsMoving(false)}
                    >
                        <SortableContext
                            items={drafts.map((draft) => draft.id)}
                            strategy={verticalListSortingStrategy}
                        >
                            {drafts.map((draft, i) => (
                                <LevelBlock
                                    key={draft.id}
                                    draft={draft}
                                    number={i + 1}
                                    isOnlyLevel={drafts.length === 1}
                                    columns={props.columns}
                                    mediaSets={props.mediaSets}
                                    addedKey={addedKey.current}
                                    onChange={(change) =>
                                        changeLevel(draft.id, change)
                                    }
                                    onAddRound={() => addRound(draft)}
                                    onDelete={() =>
                                        setDrafts(
                                            drafts.filter(
                                                (other) => other !== draft,
                                            ),
                                        )
                                    }
                                />
                            ))}
                        </SortableContext>
                    </DndContext>
                    <AddButton
                        l10nKey={kId + "NewLevel"}
                        english="Level"
                        testId="add-level"
                        onClick={addLevel}
                    />
                </div>
                {isUsedLevelDeleted && (
                    <div
                        css={css`
                            margin-top: 8px;
                            color: ${kErrorColor};
                        `}
                        data-testid="used-level-deleted"
                    >
                        <Div l10nKey={kId + "UsedLevelDeleted"}>
                            A page or a button starts a level that you deleted.
                            It will start Level 1.
                        </Div>
                    </div>
                )}
            </DialogMiddle>
            <DialogBottomButtons>
                <BloomButton
                    l10nKey="Common.OK"
                    hasText={true}
                    data-testid="dialog-ok"
                    enabled={canSave && !isSaving}
                    variant="contained"
                    onClick={save}
                >
                    OK
                </BloomButton>
                <DialogCancelButton enabled={!isSaving} />
            </DialogBottomButtons>
        </BloomDialog>
    );
};

// A dropdown as Bloom's other dialogs have them, as high as the fields beside it.
const Dropdown: React.FunctionComponent<{
    // For screen readers.
    label: string;
    testId: string;
    value: string;
    choices: Choice[];
    isInvalid?: boolean;
    takesFocus?: boolean;
    onChange: (value: string) => void;
}> = (props) => (
    <BloomSelect<string>
        size="small"
        error={props.isInvalid}
        autoFocus={props.takesFocus}
        value={props.value}
        inputProps={{
            "aria-label": props.label,
            "data-testid": props.testId,
        }}
        css={css`
            height: ${kLineHeight};
            background: white;
            font-size: 14px !important;
        `}
        onChange={(e) => props.onChange(e.target.value)}
    >
        {props.choices.map((choice) => (
            <MenuItem key={choice.value} value={choice.value} dense={true}>
                {choice.label}
            </MenuItem>
        ))}
    </BloomSelect>
);

// Levels have texts for ids, and rounds have numbers (DraftRound.key).
const isLevel = (id: UniqueIdentifier): boolean => typeof id === "string";

// The rounds of a level, which name only rows of the set that it uses now. It can have used another, and a round can have come
// from another level.
const forgetMediaOfOtherSets = (
    level: DraftLevel,
    mediaSets: GameMediaSet[],
): DraftRound[] => {
    const set = mediaSets.find((one) => one.pageId === level.mediaPage);
    return level.rounds.map((round) =>
        set?.items.some((item) => item.id === round.media)
            ? round
            : { ...round, media: undefined },
    );
};

/** The levels after a round has gone to the place of another. A level keeps its last round. */
export function moveRound<T extends { rounds: { key: number }[] }>(
    levels: T[],
    key: number,
    overKey: number,
): T[] {
    const has = (level: T, k: number) =>
        level.rounds.some((round) => round.key === k);
    const source = levels.find((level) => has(level, key))!;
    const target = levels.find((level) => has(level, overKey))!;
    if (source !== target && source.rounds.length === 1) return levels;
    const round = source.rounds.find((r) => r.key === key)!;
    const from = source.rounds.indexOf(round);
    const to = target.rounds.findIndex((r) => r.key === overKey);
    return levels.map((level) => {
        if (level !== source && level !== target) return level;
        if (source === target) {
            return { ...level, rounds: arrayMove(level.rounds, from, to) };
        }
        return {
            ...level,
            rounds:
                level === source
                    ? level.rounds.filter((r) => r !== round)
                    : [
                          ...level.rounds.slice(0, to),
                          round,
                          ...level.rounds.slice(to),
                      ],
        };
    });
}

const AddButton: React.FunctionComponent<{
    l10nKey: string;
    english: string;
    testId: string;
    onClick: () => void;
}> = (props) => (
    <BloomButton
        l10nKey={props.l10nKey}
        enabled={true}
        hasText={true}
        variant="text"
        iconBeforeText={<AddIcon />}
        data-testid={props.testId}
        onClick={props.onClick}
    >
        {props.english}
    </BloomButton>
);

// One level: the line with its number and how it is played, and then its rounds. The only level of a game has no number.
const LevelBlock: React.FunctionComponent<{
    draft: DraftLevel;
    number: number;
    isOnlyLevel: boolean;
    columns: RoundsColumn[];
    mediaSets: GameMediaSet[];
    addedKey?: number;
    onChange: (change: Partial<DraftLevel>) => void;
    onAddRound: () => void;
    onDelete: () => void;
}> = (props) => {
    const { rounds, play } = props.draft;
    const mediaSet = props.mediaSets.find(
        (set) => set.pageId === props.draft.mediaPage,
    );
    const {
        attributes,
        listeners,
        setNodeRef,
        setActivatorNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: props.draft.id, disabled: props.isOnlyLevel });
    const levelLabel = useLevelLabel()(props.number);
    const moveLabel = useL10n("Drag to change the order", kId + "MoveRound");
    const deleteLabel = useL10n("Delete this level", kId + "DeleteLevel");
    const playLabel = useL10n("Play", kId + "Play");
    const mediaLabel = useL10n("Game Media", kId + "GameMedia");
    const noMediaLabel = useL10n("None", kId + "GameMedia.None");
    const playLabels: Record<WayToPlay, string> = {
        inOrder: useL10n("All, in this order", kId + "Play.InOrder"),
        shuffled: useL10n("All, shuffled", kId + "Play.Shuffled"),
        random: useL10n("Some, at random", kId + "Play.Random"),
    };
    return (
        <div
            ref={setNodeRef}
            data-testid="level"
            style={{
                transform: transform
                    ? `translateY(${transform.y}px)`
                    : undefined,
                transition,
            }}
            css={css`
                margin-bottom: 12px;
                ${isDragging &&
                `position: relative; z-index: 3; background: white; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);`}
            `}
        >
            <div
                css={[
                    showDeleteOnHover,
                    css`
                        display: flex;
                        align-items: center;
                        flex-wrap: wrap;
                        gap: 6px 8px;
                        min-height: 44px;
                        box-sizing: border-box;
                        padding: 6px 8px;
                        background: #eef4f5;
                    `,
                ]}
            >
                {!props.isOnlyLevel && (
                    <>
                        <span
                            ref={setActivatorNodeRef}
                            {...attributes}
                            {...listeners}
                            data-testid="move-level"
                            title={moveLabel}
                            aria-label={moveLabel}
                            css={css`
                                display: flex;
                                color: #808080;
                                cursor: ${isDragging ? "grabbing" : "grab"};
                                touch-action: none;
                            `}
                        >
                            <DragIndicatorIcon fontSize="small" />
                        </span>
                        <span
                            css={css`
                                font-weight: 600;
                            `}
                        >
                            {levelLabel}
                        </span>
                    </>
                )}
                {props.mediaSets.length > 0 && (
                    <label
                        css={css`
                            display: flex;
                            align-items: center;
                            gap: 8px;
                            margin-inline-start: ${props.isOnlyLevel
                                ? 0
                                : "12px"};
                        `}
                    >
                        <span>{mediaLabel}</span>
                        <Dropdown
                            label={mediaLabel}
                            testId="media-set"
                            value={props.draft.mediaPage ?? kNoSet}
                            choices={[
                                { value: kNoSet, label: noMediaLabel },
                                ...props.mediaSets.map((set) => ({
                                    value: set.pageId,
                                    label: set.name,
                                })),
                            ]}
                            onChange={(value) =>
                                props.onChange({
                                    mediaPage:
                                        value === kNoSet ? undefined : value,
                                })
                            }
                        />
                    </label>
                )}
                <label
                    css={css`
                        display: flex;
                        align-items: center;
                        gap: 8px;
                        margin-inline-start: ${props.isOnlyLevel ? 0 : "auto"};
                    `}
                >
                    <span>{playLabel}</span>
                    <Dropdown
                        label={playLabel}
                        testId="play"
                        value={play}
                        choices={(Object.keys(playLabels) as WayToPlay[]).map(
                            (way) => ({ value: way, label: playLabels[way] }),
                        )}
                        onChange={(way) =>
                            props.onChange({
                                play: way as WayToPlay,
                                limit:
                                    props.draft.limit ||
                                    String(
                                        Math.max(
                                            1,
                                            Math.floor(
                                                countPlayed(props.draft) / 2,
                                            ),
                                        ),
                                    ),
                            })
                        }
                    />
                </label>
                {play === "random" && (
                    <label
                        css={css`
                            display: flex;
                            align-items: center;
                            gap: 8px;
                            margin-inline-start: 8px;
                        `}
                    >
                        <Span l10nKey={kId + "Rounds"}>Rounds</Span>
                        <input
                            css={[
                                fieldCss,
                                css`
                                    width: 60px;
                                `,
                            ]}
                            type="number"
                            min={1}
                            data-testid="play-only"
                            aria-invalid={!isLimitValid(props.draft)}
                            value={props.draft.limit}
                            onChange={(e) =>
                                props.onChange({
                                    limit: readNumberField(e.target),
                                })
                            }
                        />
                    </label>
                )}
                {!props.isOnlyLevel && (
                    <IconButton
                        className={kDeleteClass}
                        size="small"
                        aria-label={deleteLabel}
                        title={deleteLabel}
                        data-testid="delete-level"
                        onClick={props.onDelete}
                    >
                        <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                )}
            </div>
            <div
                css={css`
                    padding: 8px 0 0 26px;
                `}
            >
                <table
                    css={css`
                        border-collapse: collapse;
                        // The page's own rules for tables reach this one.
                        && {
                            // As wide as what is in it, so that the columns stay side by side.
                            width: max-content !important;
                        }
                        font-size: 14px;
                        th {
                            text-align: start;
                            font-weight: normal;
                            color: #555;
                            padding: 0 12px 4px 0;
                        }
                        td {
                            padding: 3px 12px 3px 0;
                            vertical-align: top;
                        }
                    `}
                >
                    <thead>
                        <tr>
                            <th />
                            <th />
                            {props.columns.map((column) => (
                                <th key={column.name}>{column.label}</th>
                            ))}
                            {mediaSet && <th>{mediaSet.name}</th>}
                            <th />
                        </tr>
                    </thead>
                    <tbody>
                        <SortableContext
                            items={rounds.map((round) => round.key)}
                            strategy={verticalListSortingStrategy}
                        >
                            {rounds.map((round) => (
                                <RoundRow
                                    key={round.key}
                                    round={round}
                                    columns={props.columns}
                                    mediaSet={mediaSet}
                                    // Into another level, or to another place in one whose order matters.
                                    canMove={
                                        rounds.length > 1 &&
                                        (play === "inOrder" ||
                                            !props.isOnlyLevel)
                                    }
                                    canDelete={rounds.length > 1}
                                    takesFocus={round.key === props.addedKey}
                                    onChange={(change) =>
                                        props.onChange({
                                            rounds: rounds.map((other) =>
                                                other === round
                                                    ? { ...round, ...change }
                                                    : other,
                                            ),
                                        })
                                    }
                                    onDelete={() =>
                                        props.onChange({
                                            rounds: rounds.filter(
                                                (other) => other !== round,
                                            ),
                                        })
                                    }
                                />
                            ))}
                        </SortableContext>
                    </tbody>
                </table>
                {countPlayed(props.draft) === 0 && (
                    <Div
                        css={css`
                            color: ${kErrorColor};
                        `}
                        l10nKey={kId + "NoneChecked"}
                    >
                        Check at least one round to play.
                    </Div>
                )}
                <div
                    css={css`
                        margin-inline-start: 20px;
                    `}
                >
                    <AddButton
                        l10nKey={kId + "NewRound"}
                        english="Round"
                        testId="add-round"
                        onClick={props.onAddRound}
                    />
                </div>
            </div>
        </div>
    );
};

// One round: its handle to drag it by, its check box, its values and its delete button.
const RoundRow: React.FunctionComponent<{
    round: DraftRound;
    columns: RoundsColumn[];
    mediaSet?: GameMediaSet;
    // Whether there is another place where it would mean something else.
    canMove: boolean;
    canDelete: boolean;
    takesFocus: boolean;
    onChange: (change: Partial<DraftRound>) => void;
    onDelete: () => void;
}> = (props) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        setActivatorNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: props.round.key, disabled: !props.canMove });
    const playLabel = useL10n(
        "Play this round",
        "EditTab.Toolbox.GameTool.EditRounds.PlayRound",
    );
    const deleteLabel = useL10n(
        "Delete this round",
        "EditTab.Toolbox.GameTool.EditRounds.DeleteRound",
    );
    const moveLabel = useL10n(
        "Drag to change the order",
        "EditTab.Toolbox.GameTool.EditRounds.MoveRound",
    );
    return (
        <tr
            ref={setNodeRef}
            data-testid="round"
            style={{
                // Rounds move only up and down.
                transform: transform
                    ? `translateY(${transform.y}px)`
                    : undefined,
                transition,
            }}
            css={[
                showDeleteOnHover,
                isDragging &&
                    css`
                        position: relative;
                        z-index: 1;
                        background: white;
                        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
                    `,
            ]}
        >
            <td
                css={css`
                    // Kept while there is no handle, so that the table does not jump when the author
                    // chooses to shuffle.
                    width: 24px;
                    && {
                        padding-inline-end: 2px;
                    }
                `}
            >
                {props.canMove && (
                    <span
                        ref={setActivatorNodeRef}
                        {...attributes}
                        {...listeners}
                        data-testid="move-round"
                        title={moveLabel}
                        aria-label={moveLabel}
                        css={css`
                            ${onFirstLine}
                            color: #808080;
                            cursor: ${isDragging ? "grabbing" : "grab"};
                            touch-action: none;
                        `}
                    >
                        <DragIndicatorIcon fontSize="small" />
                    </span>
                )}
            </td>
            <td
                css={css`
                    width: 28px;
                `}
            >
                <div css={onFirstLine}>
                    <RoundCheckbox
                        label={playLabel}
                        checked={props.round.isPlayed}
                        onChange={(isPlayed) => props.onChange({ isPlayed })}
                    />
                </div>
            </td>
            {props.columns.map((column, i) => (
                <td key={column.name}>
                    <ValueEditor
                        column={column}
                        value={props.round.values[column.name]}
                        takesFocus={i === 0 && props.takesFocus}
                        onChange={(value) =>
                            props.onChange({
                                values: {
                                    ...props.round.values,
                                    [column.name]: value,
                                },
                            })
                        }
                    />
                </td>
            ))}
            {props.mediaSet && (
                <td>
                    <RoundMediaChooser
                        set={props.mediaSet}
                        value={props.round.media}
                        onChange={(media) => props.onChange({ media })}
                    />
                </td>
            )}
            <td>
                <div css={onFirstLine}>
                    <IconButton
                        className={kDeleteClass}
                        size="small"
                        title={deleteLabel}
                        aria-label={deleteLabel}
                        data-testid="delete-round"
                        disabled={!props.canDelete}
                        onClick={props.onDelete}
                    >
                        <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                </div>
            </td>
        </tr>
    );
};

// What the author typed. A number field gives "" for text that is no number, which must not pass for a
// field left empty.
function readNumberField(input: HTMLInputElement): string {
    return input.validity?.badInput ? "?" : input.value;
}

// A check box with no label to see.
const RoundCheckbox: React.FunctionComponent<{
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}> = (props) => (
    <Checkbox
        size="small"
        css={css`
            padding: 4px;
        `}
        checked={props.checked}
        title={props.label}
        inputProps={{ "aria-label": props.label }}
        onChange={(e) => props.onChange(e.target.checked)}
    />
);

// The field, check box or menu for one value of a round, or a row of them for a value that is a list.
const ValueEditor: React.FunctionComponent<{
    column: RoundsColumn;
    value: DraftValue;
    takesFocus: boolean;
    onChange: (value: DraftValue) => void;
}> = (props) => {
    const shorterLabel = useL10n(
        "Remove the last one",
        "EditTab.Toolbox.GameTool.EditRounds.RemoveLast",
    );
    const longerLabel = useL10n(
        "Add another",
        "EditTab.Toolbox.GameTool.EditRounds.AddAnother",
    );
    if (props.column.type === "text") {
        return (
            <TextEditor
                column={props.column}
                value={props.value as TextByLanguage}
                takesFocus={props.takesFocus}
                onChange={props.onChange}
            />
        );
    }
    if (typeof props.value === "boolean") {
        return (
            <div css={onFirstLine}>
                <RoundCheckbox
                    label={props.column.label}
                    checked={props.value}
                    onChange={props.onChange}
                />
            </div>
        );
    }
    if (!Array.isArray(props.value)) {
        return (
            <ItemEditor
                column={props.column}
                item={props.value as string}
                takesFocus={props.takesFocus}
                onChange={props.onChange}
            />
        );
    }
    const items = props.value;
    return (
        <div
            css={css`
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px;
            `}
        >
            {items.map((item, i) => (
                <ItemEditor
                    key={i}
                    column={props.column}
                    item={item}
                    takesFocus={props.takesFocus && i === 0}
                    onChange={(changed) =>
                        props.onChange(
                            items.map((old, j) => (j === i ? changed : old)),
                        )
                    }
                />
            ))}
            <IconButton
                size="small"
                title={shorterLabel}
                aria-label={shorterLabel}
                disabled={items.length <= 1}
                onClick={() => props.onChange(items.slice(0, -1))}
            >
                <RemoveIcon fontSize="small" />
            </IconButton>
            <IconButton
                size="small"
                title={longerLabel}
                aria-label={longerLabel}
                onClick={() =>
                    props.onChange([
                        ...items,
                        items[items.length - 1] ??
                            props.column.choices[0]?.value ??
                            "",
                    ])
                }
            >
                <AddIcon fontSize="small" />
            </IconButton>
        </div>
    );
};

declare function GetSettings(): { languageForNewTextBoxes: string }; // C# injects this in the page's frame

// The text of a round in the language of the book, in a text box like those on a page, so that the page's
// styles give it the font of its language. What the text is in other languages stands under it.
const TextEditor: React.FunctionComponent<{
    column: RoundsColumn;
    value: TextByLanguage;
    takesFocus: boolean;
    onChange: (value: TextByLanguage) => void;
}> = (props) => {
    const language = GetSettings().languageForNewTextBoxes;
    const editable = useRef<HTMLDivElement>(null);
    // The browser owns the text while the author types. React writing it again would move the cursor.
    useMountEffect(() => {
        const box = editable.current!;
        box.textContent = props.value[language] ?? "";
        getToolboxBundleExports()?.activateLongPressFor($(box));
        if (props.takesFocus) {
            box.focus();
        }
    });
    return (
        <div className="bloom-translationGroup">
            <div
                ref={editable}
                className="bloom-editable bloom-content1 bloom-visibility-code-on"
                lang={language}
                contentEditable="plaintext-only"
                suppressContentEditableWarning={true}
                role="textbox"
                aria-label={props.column.label}
                css={css`
                    && {
                        min-width: 200px;
                        height: ${kLineHeight};
                        min-height: 0;
                        box-sizing: border-box;
                        position: relative;
                        // Room for the language at the end.
                        padding: 0 30px 0 6px;
                        overflow: hidden;
                        white-space: nowrap;
                        border: 1px solid #b0b0b0;
                        border-radius: 4px;
                        background: white;
                        font-size: 16px;
                        line-height: calc(${kLineHeight} - 2px);
                        text-align: start;
                        // The language, in the corner where a text box on the page has it.
                        &::after {
                            content: attr(lang);
                            position: absolute;
                            right: 5px;
                            bottom: 2px;
                            font: 11px/1.2 sans-serif;
                            color: var(--language-tag-color);
                            pointer-events: none;
                        }
                    }
                `}
                onKeyDown={(e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                    }
                }}
                onInput={(e) =>
                    props.onChange({
                        ...props.value,
                        [language]: e.currentTarget.textContent ?? "",
                    })
                }
            />
            {Object.entries(props.value)
                .filter(([tag, text]) => tag !== language && text)
                .map(([tag, text]) => (
                    <div
                        key={tag}
                        css={css`
                            font-size: 12px;
                            color: #707070;
                        `}
                    >
                        <span
                            css={css`
                                color: var(--language-tag-color);
                            `}
                        >
                            {tag}
                        </span>{" "}
                        <span lang={tag}>{text}</span>
                    </div>
                ))}
        </div>
    );
};

// One number or one choice. A wrong number shows what is allowed.
const ItemEditor: React.FunctionComponent<{
    column: RoundsColumn;
    item: string;
    takesFocus: boolean;
    onChange: (item: string) => void;
}> = (props) => {
    const isValid = isItemValid(props.item, props.column);
    if (props.column.type === "choice") {
        return (
            <Dropdown
                label={props.column.label}
                testId="choice"
                isInvalid={!isValid}
                takesFocus={props.takesFocus}
                value={props.item}
                choices={[
                    // What the round has now, when the script no longer offers it.
                    ...(isValid
                        ? []
                        : [{ value: props.item, label: props.item }]),
                    ...props.column.choices,
                ]}
                onChange={props.onChange}
            />
        );
    }
    return (
        <span
            css={css`
                display: inline-flex;
                align-items: center;
                gap: 6px;
            `}
        >
            <input
                css={[
                    fieldCss,
                    css`
                        width: 72px;
                    `,
                ]}
                type="number"
                aria-label={props.column.label}
                aria-invalid={!isValid}
                min={props.column.lowest}
                max={props.column.highest}
                step={props.column.allowsFractions ? "any" : 1}
                autoFocus={props.takesFocus}
                value={props.item}
                onChange={(e) => props.onChange(readNumberField(e.target))}
            />
            {!isValid && (
                <span
                    data-testid="allowed-numbers"
                    css={css`
                        color: ${kErrorColor};
                        white-space: nowrap;
                    `}
                >
                    {describeAllowedNumbers(props.column)}
                </span>
            )}
        </span>
    );
};

// In signs, which need no translation.
function describeAllowedNumbers(column: RoundsColumn): string {
    if (column.lowest !== undefined && column.highest !== undefined) {
        return `${column.lowest} – ${column.highest}`;
    }
    if (column.lowest !== undefined) {
        return `≥ ${column.lowest}`;
    }
    return column.highest !== undefined ? `≤ ${column.highest}` : "";
}

// Shows the dialog in the frame of the page, because that has the fonts and styles of the book's languages. From
// the toolbox, go through getEditablePageBundleExports().
export async function showEditRoundsDialog(): Promise<void> {
    const page = document.querySelector<HTMLElement>(".bloom-page")!;
    const pages = await loadGamesOfBook();
    const [columns, mediaSets] = await Promise.all([
        loadRoundsColumns(page, theOneLocalizationManager.getCurrentUILocale()),
        loadGameMediaSets(
            page.getAttribute(kGameAttribute)!,
            getGameOfPage(page)!.levels!,
            pages,
        ),
    ]);
    let root = page.querySelector<HTMLElement>(".edit-rounds-root");
    if (!root) {
        root = document.createElement("div");
        // bloom-ui keeps it from being saved.
        root.classList.add("bloom-ui", "edit-rounds-root");
        page.appendChild(root);
    }
    renderRoot(
        <EditRoundsDialog
            // Each showing starts from what the page has.
            key={Date.now()}
            usedLevels={pages.flatMap((one) => one.levels)}
            levels={getGameOfPage(page)!.levels!}
            columns={columns}
            mediaSets={mediaSets}
            onSave={(levels) =>
                changeGame(page.getAttribute(kGameAttribute)!, (game) => ({
                    ...game,
                    levels,
                }))
            }
            dialogEnvironment={{
                initiallyOpen: true,
                dialogFrameProvidedExternally: false,
            }}
        />,
        root,
    );
}
