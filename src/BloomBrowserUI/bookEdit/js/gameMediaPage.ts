// A Game Media Page holds images, words and videos for the rounds of a game. Readers never see it. It has a table with fixed columns,
// in which each row is one thing, such as a dog: its image (which can have a sound, as any image of a game can), its name and its
// sign. Any cell can stay empty. The table is a bloom-table, so its cells are edited as in any other table. This adds the buttons to add,
// move and delete a row, in place of the table's own menus, which could change the columns.

import {
    addRowAt,
    getRowIndex,
    getTableInfo,
    getCell,
    moveRowAt,
    removeRowAt,
    setupContentsOfCell,
} from "bloom-table";
import { post } from "../../utils/bloomApi";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";
import "./gameMediaPage.less";

const kId = "EditTab.GameMedia.";
const localize = (
    id: string,
    english: string,
    show: (text: string) => void,
) => {
    show(english);
    void theOneLocalizationManager
        .asyncGetText(kId + id, english, "")
        .then(show);
};

const kPageClass = "bloom-game-media-page";
// On the first cell of a row: what a round will name the row by. It goes along when the row moves.
const kRowIdAttribute = "data-game-media-id";
const kColumnTypes = ["image", "text", "video"];

/** Whether the table is that of a Game Media Page, whose columns are fixed. */
export const isGameMediaTable = (table: Element): boolean =>
    !!table.closest("." + kPageClass);

const kIcons = {
    add: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z",
    up: "M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z",
    down: "M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z",
    delete: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
};

function makeButton(
    id: string,
    title: string,
    icon: keyof typeof kIcons | undefined,
    onClick: () => void,
    hasWords = false,
): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "game-media-button";
    localize(id, title, (text) => (button.title = text));
    if (icon) {
        button.innerHTML = `<svg viewBox="0 0 24 24"><path d="${kIcons[icon]}"/></svg>`;
    }
    if (hasWords) {
        const words = button.appendChild(document.createElement("span"));
        localize(id, title, (text) => (words.textContent = text));
    }
    // The table would take the press for a selection of the cell.
    button.addEventListener("pointerdown", (e) => e.stopPropagation());
    button.addEventListener("mousedown", (e) => e.stopPropagation());
    button.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
    });
    return button;
}

/**
 * The first version of the page had a column for sounds. Give each sound to the image of its row, and take the column out. Call this
 * before the tables of the page are set up.
 */
export function removeSoundColumn(container: HTMLElement): void {
    const table = container.querySelector<HTMLElement>(
        `.${kPageClass} .game-media-table`,
    );
    const cells = table?.querySelectorAll<HTMLElement>(
        ":scope > .bloom-cell[data-content-type='sound']",
    );
    if (!table || !cells?.length) return;
    cells.forEach((cell) => {
        const sound = cell
            .querySelector("[data-sound]")
            ?.getAttribute("data-sound");
        const image =
            cell.previousElementSibling?.previousElementSibling?.querySelector(
                ".bloom-backgroundImage",
            );
        if (sound) image?.setAttribute("data-sound", sound);
        cell.remove();
    });
    table.setAttribute("data-column-widths", "fill,fill,fill");
    table
        .closest(".marginBox")
        ?.querySelector(".game-media-columns > :nth-child(3)")
        ?.remove();
}

/** Call this when the tables of the page are set up. Does nothing on any other page. */
export function setupGameMediaPage(container: HTMLElement): void {
    const table = container.querySelector<HTMLElement>(
        `.${kPageClass} .game-media-table`,
    );
    const box = table?.closest<HTMLElement>(".marginBox");
    if (!table || !box || box.querySelector(".game-media-add")) return;

    // The first version of the page had no note.
    if (!box.querySelector(".game-media-top")) {
        const top = document.createElement("div");
        top.className = "game-media-top";
        const heading = box.querySelector(".game-media-heading")!;
        heading.before(top);
        const note = document.createElement("div");
        note.className = "game-media-note";
        top.append(heading, note);
    }

    // In the language of the interface.
    const setText = (selector: string, id: string, english: string) => {
        const element = box.querySelector(selector);
        if (element) localize(id, english, (t) => (element.textContent = t));
    };
    setText(".game-media-heading", "Heading", "Game Media");
    setText(".game-media-note", "Note", "Readers never see this page");
    setText(".game-media-name-label", "Name", "Name");
    setText(".game-media-columns > :nth-child(1)", "Image", "Image");
    setText(".game-media-columns > :nth-child(2)", "Text", "Text");
    setText(".game-media-columns > :nth-child(3)", "Video", "Video");

    const getRowCount = () => getTableInfo(table).rowCount;
    const rowButtons = document.createElement("div");
    rowButtons.className = "bloom-ui game-media-row-buttons";
    rowButtons.hidden = true;
    let row = -1;

    const showRowButtons = (newRow: number) => {
        row = newRow;
        const isShown = row >= 0 && row < getRowCount();
        rowButtons.style.display = isShown ? "" : "none";
        rowButtons.hidden = !isShown;
        if (!isShown) return;
        const cell = getCell(table, row, 0);
        // The page can be zoomed, so the places on the screen are not those on the page.
        const boxPlace = box.getBoundingClientRect();
        const scale = box.offsetHeight / boxPlace.height;
        rowButtons.style.top = `${(cell.getBoundingClientRect().top - boxPlace.top) * scale}px`;
        rowButtons.style.height = `${cell.offsetHeight}px`;
        up.disabled = row === 0;
        down.disabled = row === getRowCount() - 1;
        remove.disabled = getRowCount() === 1;
    };
    // After any change of the rows, also an undo.
    const refresh = () => {
        for (let r = 0; r < getRowCount(); r++) {
            const first = getCell(table, r, 0);
            if (!first.hasAttribute(kRowIdAttribute)) {
                first.setAttribute(kRowIdAttribute, crypto.randomUUID());
            }
        }
        showRowButtons(row);
    };
    const move = (by: number) => {
        moveRowAt(table, row, row + by);
        row += by;
        refresh();
    };
    const up = makeButton("MoveUp", "Move up", "up", () => move(-1));
    const down = makeButton("MoveDown", "Move down", "down", () => move(1));
    const remove = makeButton("DeleteRow", "Delete row", "delete", () => {
        removeRowAt(table, row);
        refresh();
    });
    rowButtons.append(up, remove, down);

    const addRow = () => {
        const index = getRowCount();
        // The last row gives the new one its settings.
        addRowAt(table, index, false, index - 1);
        kColumnTypes.forEach((type, column) => {
            const cell = getCell(table, index, column);
            if (type !== "text") setupContentsOfCell(cell, type, false);
        });
        refresh();
        add.scrollIntoView({ block: "nearest" });
    };
    const add = makeButton("AddRow", "Add a row", "add", addRow, true);
    add.classList.add("bloom-ui", "game-media-add");
    table.after(add, rowButtons);

    table.addEventListener("pointermove", (e) => {
        const cell = (e.target as Element).closest<HTMLElement>(".bloom-cell");
        if (!cell || cell.parentElement !== table) return;
        const newRow = getRowIndex(cell);
        if (newRow !== row) showRowButtons(newRow);
    });
    document.addEventListener("tableHistoryUpdated", refresh);
    // The book may not have the image of an empty video yet.
    post("edit/pageControls/requestVideoPlaceHolder");
    refresh();
}
