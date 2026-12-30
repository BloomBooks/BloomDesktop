import {
    closestCenter,
    DndContext,
    DragEndEvent,
    KeyboardSensor,
    PointerSensor,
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
import { Checkbox, IconButton } from "@mui/material";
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
import { BloomCheckbox } from "../../../react_components/BloomCheckBox";
import BloomButton from "../../../react_components/bloomButton";
import { Div, Span } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import { postBoolean } from "../../../utils/bloomApi";
import { useMountEffect } from "../../../utils/useMountEffect";
import { renderRoot } from "../../../utils/reactRender";
import { getToolboxBundleExports } from "../../js/workspaceFrames";
import {
    copyRound,
    DraftRound,
    DraftValue,
    isItemValid,
    isRoundValid,
    loadRoundsColumns,
    readDraftRounds,
    RoundsColumn,
    TextByLanguage,
    writeRounds,
} from "./gameRounds";
import {
    readWritableGamePageSettings,
    setGamePageSetting,
} from "./gamePageSettingsWriter";

const kErrorColor = "#d32f2f";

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

// The table of a scripted game's rounds: which are played, and the values of each. The columns, their
// names and what their values may be come from the game's script (gameRounds.ts). Nothing reaches the
// page until OK.
export const EditRoundsDialog: React.FunctionComponent<{
    page: HTMLElement;
    columns: RoundsColumn[];
    dialogEnvironment?: IBloomDialogEnvironmentParams;
}> = (props) => {
    const { closeDialog, propsForBloomDialog } = useSetupBloomDialog(
        props.dialogEnvironment,
    );
    // Locks the rest of the workspace while the dialog is open, because the page must still be there at OK.
    // It is an effect because Bloom must also hear when the dialog closes in some other way than by its buttons.
    useEffect(() => {
        postBoolean("editView/setModalState", propsForBloomDialog.open);
    }, [propsForBloomDialog.open]);

    const { columns } = props;
    const [rounds, setRounds] = useState<DraftRound[]>(() =>
        readDraftRounds(props.page, columns),
    );
    const [isShuffled, setIsShuffled] = useState(
        () => readWritableGamePageSettings(props.page).shuffleTasks,
    );
    const [limit, setLimit] = useState(() =>
        String(readWritableGamePageSettings(props.page).stopAfterTasks ?? ""),
    );
    // The round just added, whose first field takes the focus.
    const addedKey = useRef<number | undefined>(undefined);

    const title = useL10n("Edit Rounds", "EditTab.Toolbox.GameTool.EditRounds");
    const allRounds = useL10n(
        "All checked",
        "EditTab.Toolbox.GameTool.EditRounds.AllRounds",
    );

    const playedCount = rounds.filter((round) => round.isPlayed).length;
    const isLimitValid = limit === "" || /^[1-9]\d*$/.test(limit);
    const canSave =
        playedCount > 0 &&
        isLimitValid &&
        rounds.every((round) => isRoundValid(round, columns));

    const changeRound = (key: number, change: Partial<DraftRound>) =>
        setRounds((old) =>
            old.map((round) =>
                round.key === key ? { ...round, ...change } : round,
            ),
        );

    const [isMovingRound, setIsMovingRound] = useState(false);
    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        }),
    );
    const moveRound = (e: DragEndEvent) => {
        setIsMovingRound(false);
        const { active, over } = e;
        if (over) {
            setRounds((old) =>
                arrayMove(
                    old,
                    old.findIndex((round) => round.key === active.id),
                    old.findIndex((round) => round.key === over.id),
                ),
            );
        }
    };

    const save = () => {
        writeRounds(props.page, rounds, columns);
        setGamePageSetting(props.page, "shuffleTasks", isShuffled);
        setGamePageSetting(
            props.page,
            "stopAfterTasks",
            limit === "" ? undefined : Number(limit),
        );
        closeDialog();
    };

    return (
        <BloomDialog
            {...propsForBloomDialog}
            onCancel={closeDialog}
            // Escape while a round is being moved puts it back, and must not close the dialog.
            disableEscapeKeyDown={isMovingRound}
            maxWidth={false}
            // The size goes on the frame of the dialog: a css or className here would also reach the layer behind it.
            // The top left corner stays put while the author drags the bottom right one.
            PaperProps={{
                style: {
                    position: "absolute",
                    top: "4vh",
                    left: "max(8px, calc(50% - 340px))",
                    width: "min(680px, calc(100vw - 16px))",
                    height: "min(600px, 88vh)",
                    minWidth: 360,
                    minHeight: 320,
                    overflow: "hidden",
                    resize: "both",
                },
            }}
        >
            <DialogTitle title={title} />
            <DialogMiddle
                css={css`
                    // Only the table scrolls.
                    overflow: hidden;
                    min-height: 0;
                `}
            >
                <div
                    css={css`
                        flex: 1 1 0;
                        min-height: 80px;
                        // The boxes and the plus sign have space around them, inside; their drawings line up
                        // with the text below.
                        margin-inline-start: -6px;
                        overflow: auto;
                    `}
                >
                    <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragStart={() => setIsMovingRound(true)}
                        onDragEnd={moveRound}
                        onDragCancel={() => setIsMovingRound(false)}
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
                                    position: sticky;
                                    top: 0;
                                    z-index: 2;
                                    background: white;
                                    text-align: start;
                                    font-weight: 600;
                                    padding: 0 12px 6px 0;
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
                                    {columns.map((column) => (
                                        <th key={column.name}>
                                            {column.label}
                                        </th>
                                    ))}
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
                                            columns={columns}
                                            canMove={
                                                !isShuffled && rounds.length > 1
                                            }
                                            canDelete={rounds.length > 1}
                                            takesFocus={
                                                round.key === addedKey.current
                                            }
                                            onChange={(change) =>
                                                changeRound(round.key, change)
                                            }
                                            onDelete={() =>
                                                setRounds(
                                                    rounds.filter(
                                                        (r) =>
                                                            r.key !== round.key,
                                                    ),
                                                )
                                            }
                                        />
                                    ))}
                                </SortableContext>
                            </tbody>
                        </table>
                    </DndContext>
                </div>
                <div
                    css={css`
                        margin: 8px 0 0 -8px;
                    `}
                >
                    <BloomButton
                        l10nKey="EditTab.Toolbox.GameTool.EditRounds.AddRound"
                        enabled={true}
                        hasText={true}
                        variant="text"
                        iconBeforeText={<AddIcon />}
                        data-testid="add-round"
                        onClick={() => {
                            const added = copyRound(
                                rounds[rounds.length - 1],
                                columns,
                            );
                            addedKey.current = added.key;
                            setRounds([...rounds, added]);
                        }}
                    >
                        Add Round
                    </BloomButton>
                </div>
                <div
                    css={css`
                        margin-top: 12px;
                        display: flex;
                        flex-direction: column;
                        gap: 8px;
                    `}
                >
                    <div data-testid="shuffle-rounds">
                        <BloomCheckbox
                            label="Shuffle the rounds"
                            l10nKey="EditTab.Toolbox.GameTool.EditRounds.Shuffle"
                            checked={isShuffled}
                            onCheckChanged={(checked) =>
                                setIsShuffled(!!checked)
                            }
                        />
                    </div>
                    <label>
                        <Span l10nKey="EditTab.Toolbox.GameTool.EditRounds.RoundsPerGame">
                            Rounds per game
                        </Span>
                        <input
                            css={[
                                fieldCss,
                                css`
                                    width: 110px;
                                    margin-inline-start: 12px;
                                `,
                            ]}
                            type="number"
                            min={1}
                            placeholder={allRounds}
                            data-testid="play-only"
                            aria-invalid={!isLimitValid}
                            value={limit}
                            onChange={(e) =>
                                setLimit(readNumberField(e.target))
                            }
                        />
                    </label>
                    {playedCount === 0 && (
                        <Div
                            css={css`
                                color: ${kErrorColor};
                            `}
                            l10nKey="EditTab.Toolbox.GameTool.EditRounds.NoneChecked"
                        >
                            Check at least one round to play.
                        </Div>
                    )}
                </div>
            </DialogMiddle>
            <DialogBottomButtons>
                <BloomButton
                    l10nKey="Common.OK"
                    hasText={true}
                    data-testid="dialog-ok"
                    enabled={canSave}
                    variant="contained"
                    onClick={save}
                >
                    OK
                </BloomButton>
                <DialogCancelButton onClick_DEPRECATED={closeDialog} />
            </DialogBottomButtons>
        </BloomDialog>
    );
};

// One round: its handle to drag it by, its check box, its values and its delete button.
const RoundRow: React.FunctionComponent<{
    round: DraftRound;
    columns: RoundsColumn[];
    // false when the rounds are shuffled, because their order then means nothing.
    canMove: boolean;
    canDelete: boolean;
    takesFocus: boolean;
    onChange: (change: Partial<DraftRound>) => void;
    onDelete: () => void;
}> = (props) => {
    const { round } = props;
    const {
        attributes,
        listeners,
        setNodeRef,
        setActivatorNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: round.key, disabled: !props.canMove });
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
            css={
                isDragging &&
                css`
                    position: relative;
                    z-index: 1;
                    background: white;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
                `
            }
        >
            <td
                css={css`
                    // Kept while there is no handle, so that the table does not jump when the author
                    // checks the box to shuffle.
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
                        checked={round.isPlayed}
                        onChange={(isPlayed) => props.onChange({ isPlayed })}
                    />
                </div>
            </td>
            {props.columns.map((column, i) => (
                <td key={column.name}>
                    <ValueEditor
                        column={column}
                        value={round.values[column.name]}
                        takesFocus={i === 0 && props.takesFocus}
                        onChange={(value) =>
                            props.onChange({
                                values: {
                                    ...round.values,
                                    [column.name]: value,
                                },
                            })
                        }
                    />
                </td>
            ))}
            <td>
                <div css={onFirstLine}>
                    <IconButton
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
    const { value, column } = props;
    if (column.type === "text") {
        return (
            <TextEditor
                column={column}
                value={value as TextByLanguage}
                takesFocus={props.takesFocus}
                onChange={props.onChange}
            />
        );
    }
    if (typeof value === "boolean") {
        return (
            <div css={onFirstLine}>
                <RoundCheckbox
                    label={column.label}
                    checked={value}
                    onChange={props.onChange}
                />
            </div>
        );
    }
    if (!Array.isArray(value)) {
        return (
            <ItemEditor
                column={column}
                item={value as string}
                takesFocus={props.takesFocus}
                onChange={props.onChange}
            />
        );
    }
    return (
        <div
            css={css`
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px;
            `}
        >
            {value.map((item, i) => (
                <ItemEditor
                    key={i}
                    column={column}
                    item={item}
                    takesFocus={props.takesFocus && i === 0}
                    onChange={(changed) =>
                        props.onChange(
                            value.map((old, j) => (j === i ? changed : old)),
                        )
                    }
                />
            ))}
            <IconButton
                size="small"
                title={shorterLabel}
                aria-label={shorterLabel}
                disabled={value.length <= 1}
                onClick={() => props.onChange(value.slice(0, -1))}
            >
                <RemoveIcon fontSize="small" />
            </IconButton>
            <IconButton
                size="small"
                title={longerLabel}
                aria-label={longerLabel}
                onClick={() =>
                    props.onChange([
                        ...value,
                        value[value.length - 1] ??
                            column.choices[0]?.value ??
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
    const { column, item } = props;
    const isValid = isItemValid(item, column);
    if (column.type === "choice") {
        return (
            <select
                css={fieldCss}
                aria-label={column.label}
                aria-invalid={!isValid}
                autoFocus={props.takesFocus}
                value={item}
                onChange={(e) => props.onChange(e.target.value)}
            >
                {/* What the round has now, when the script no longer offers it. */}
                {!isValid && <option value={item}>{item}</option>}
                {column.choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                        {choice.label}
                    </option>
                ))}
            </select>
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
                aria-label={column.label}
                aria-invalid={!isValid}
                min={column.lowest}
                max={column.highest}
                step={column.allowsFractions ? "any" : 1}
                autoFocus={props.takesFocus}
                value={item}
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
                    {describeAllowedNumbers(column)}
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
    const columns = await loadRoundsColumns(
        page,
        theOneLocalizationManager.getCurrentUILocale(),
    );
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
            page={page}
            columns={columns}
            dialogEnvironment={{
                initiallyOpen: true,
                dialogFrameProvidedExternally: false,
            }}
        />,
        root,
    );
}
