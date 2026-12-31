import * as React from "react";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GameOfBook, GamesOfBook } from "./gamesOfBook";

// The list of levels in the settings of a page, when the games change while it shows.

const bloom = vi.hoisted(() => ({
    games: {} as GamesOfBook,
    listeners: [] as ((event: { id: string }) => void)[],
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getAsync: async () => ({ data: { games: bloom.games, pages: [] } }),
}));
vi.mock("../../../utils/WebSocketManager", () => ({
    default: {
        addListener: (
            _context: string,
            listener: (event: { id: string }) => void,
        ) => bloom.listeners.push(listener),
    },
}));
vi.mock("./ScriptedGameInfo", () => ({
    EditRoundsButton: () => null,
    ChangeGameWithAssistant: () => null,
}));

import { WholeGameSettings } from "./WholeGameSettings";

const makeGame = (...levelIds: string[]): GameOfBook => ({
    name: "Game",
    settings: {},
    script: "count.js",
    levels: levelIds.map((id) => ({ id, rounds: [] })),
});

let page: HTMLElement;
let container: HTMLElement;
let root: Root;

beforeEach(async () => {
    bloom.games = { g: makeGame("a", "b"), other: makeGame("x", "y") };
    page = document.createElement("div");
    page.setAttribute("data-game", "g");
    page.setAttribute("data-game-level", "b");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
        root.render(
            <WholeGameSettings
                page={page}
                whatScriptUses={[]}
                themeChooser={null}
                pageSettings={() => null}
                selectionSettings={null}
            />,
        ),
    );
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
});

// Another frame has saved these games.
const saveInOtherFrame = (games: GamesOfBook) =>
    act(async () => {
        bloom.games = games;
        bloom.listeners.forEach((listener) => listener({ id: "gamesChanged" }));
    });
const getChooser = () =>
    container.querySelector('[data-testid="level-of-page"]')!;
const getChosen = () => getChooser().querySelector("input")!.value;
const getOffered = () => {
    act(() => {
        getChooser()
            .querySelector('[role="combobox"]')!
            .dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true, button: 0 }),
            );
    });
    return Array.from(document.querySelectorAll('[role="option"]')).map(
        (option) => option.getAttribute("data-value"),
    );
};

test("a level that was just added is in the list", async () => {
    expect(getChosen()).toBe("b");
    await saveInOtherFrame({ g: makeGame("a", "b", "c") });
    expect(getChosen()).toBe("b");
    expect(getOffered()).toEqual(["a", "b", "c"]);
});

test("a level that was deleted is not in the list, and the page has the first level", async () => {
    await saveInOtherFrame({ g: makeGame("a", "c") });
    expect(getChosen()).toBe("a");
    expect(getOffered()).toEqual(["a", "c"]);
});

test("a page that goes to another game shows a level of that game", async () => {
    page.setAttribute("data-game", "other");
    await saveInOtherFrame(bloom.games);
    expect(getChosen()).toBe("x");
});
