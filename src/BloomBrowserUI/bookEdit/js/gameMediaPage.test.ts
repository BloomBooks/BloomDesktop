import { beforeEach, expect, test, vi } from "vitest";

// The rows of a Game Media page. The rounds of a game name a row by its id.

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    post: () => {},
    get: () => {},
}));
vi.mock("../../lib/localizationManager/localizationManager", () => ({
    default: { asyncGetText: async (_: string, english: string) => english },
}));

import { attachTable } from "bloom-table";
import { removeSoundColumn, setupGameMediaPage } from "./gameMediaPage";

const cell = (type: string, content = "", attributes = "") =>
    `<div class="bloom-cell" data-content-type="${type}" ${attributes}>${content}</div>`;
const image = `<div class="bloom-backgroundImage"></div>`;
let table: HTMLElement;

function makePage(cells: string, columns = 3, rows = 2) {
    document.body.innerHTML = `<div class="bloom-page bloom-game-media-page"><div class="marginBox">
        <div class="game-media-heading"></div><div class="game-media-columns"><div>Image</div><div>Text</div>${columns === 4 ? "<div>Sound</div>" : ""}<div>Video</div></div>
        <div class="bloom-table game-media-table" data-column-widths="${Array(columns).fill("fill").join()}" data-row-heights="${Array(rows).fill("90px").join()}">${cells}</div></div></div>`;
    table = document.querySelector<HTMLElement>(".bloom-table")!;
}
function setUp() {
    attachTable(table);
    setupGameMediaPage(document.body);
}
const ids = () =>
    Array.from(table.querySelectorAll("[data-game-media-id]")).map(
        (one) => one.getAttribute("data-game-media-id")!,
    );
const press = (title: string) =>
    document.querySelector<HTMLElement>(`button[title="${title}"]`)!.click();
const pointAtRow = (index: number) =>
    table
        .querySelectorAll(":scope > .bloom-cell")
        [index * 3].dispatchEvent(new Event("pointermove", { bubbles: true }));

beforeEach(() => {
    // jsdom has neither of these.
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    );
    Element.prototype.scrollIntoView = () => {};
});

test("each row gets an id of its own, which goes along when the row moves", () => {
    const row = cell("image", image) + cell("text") + cell("video");
    makePage(row + row);
    setUp();
    const before = ids();
    expect(new Set(before).size).toBe(2);

    pointAtRow(1);
    press("Move up");
    expect(ids()).toEqual([before[1], before[0]]);

    press("Add a row");
    const after = ids();
    expect(after.slice(0, 2)).toEqual([before[1], before[0]]);
    expect(new Set(after).size).toBe(3);
    expect(
        Array.from(table.querySelectorAll(":scope > .bloom-cell"))
            .slice(6)
            .map((c) => c.getAttribute("data-content-type")),
    ).toEqual(["image", "text", "video"]);

    pointAtRow(0);
    press("Delete row");
    expect(ids()).toEqual([before[0], after[2]]);
});

test("the sounds of a page that has a column for them go to the images of their rows", () => {
    makePage(
        cell("image", image) +
            cell("text") +
            cell("sound", `<div data-sound="moo.mp3"></div>`) +
            cell("video") +
            cell("image", image) +
            cell("text") +
            cell("sound") +
            cell("video"),
        4,
    );
    removeSoundColumn(document.body);

    expect(table.querySelectorAll(":scope > .bloom-cell")).toHaveLength(6);
    expect(
        Array.from(table.querySelectorAll(".bloom-backgroundImage")).map((i) =>
            i.getAttribute("data-sound"),
        ),
    ).toEqual(["moo.mp3", null]);
    expect(
        Array.from(document.querySelectorAll(".game-media-columns > div")).map(
            (e) => e.textContent,
        ),
    ).toEqual(["Image", "Text", "Video"]);
});
