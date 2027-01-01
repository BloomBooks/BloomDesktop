import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GamesOfBook } from "./gamesOfBook";

// A page that is not played, such as an explanation, goes into a game of the book and out of it again.

const bloom = vi.hoisted(() => ({
    games: {} as GamesOfBook,
    // What Bloom was last told about which page is in which game.
    gameOfPages: undefined as Record<string, string> | undefined,
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getAsync: async () => ({
        data: {
            games: bloom.games,
            pages: [{ id: "played", game: "g", levels: [] }],
        },
    }),
    postJsonAsync: async (
        _url: string,
        data: { games: GamesOfBook; gameOfPages: Record<string, string> },
    ) => {
        bloom.games = data.games;
        bloom.gameOfPages = data.gameOfPages;
    },
}));
vi.mock("../../../react_components/featureStatus", async (original) => ({
    ...(await original<object>()),
    useGetFeatureStatus: () => ({ visible: true }),
}));
vi.mock("../../../utils/WebSocketManager", () => ({
    default: { addListener: () => {} },
}));

import { WholeGameSettings } from "./WholeGameSettings";

let page: HTMLElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal("navigator", {
        ...navigator,
        locks: { request: (_name: string, work: () => unknown) => work() },
    });
    bloom.games = { g: { name: "Counting", settings: {}, theme: "green" } };
    bloom.gameOfPages = undefined;
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
});

const show = async (html: string) => {
    document.body.innerHTML = html + "<div id='tool'></div>";
    page = document.querySelector<HTMLElement>(".bloom-page")!;
    root = createRoot(document.getElementById("tool")!);
    await act(async () =>
        root.render(
            <WholeGameSettings
                page={page}
                themeChooser={null}
                selectionSettings={undefined}
            />,
        ),
    );
};
const openList = () => {
    act(() => {
        document
            .querySelector('[role="combobox"]')!
            .dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true, button: 0 }),
            );
    });
    return Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]'),
    );
};
const choose = async (value: string) => {
    const option = openList().find(
        (one) => one.getAttribute("data-value") === value,
    )!;
    await act(async () => option.click());
};

test("an ordinary page can go into a game, with its theme, and out of it, without", async () => {
    await show('<div class="bloom-page" id="p"></div>');
    const hasRename = () =>
        !!document.querySelector('[data-testid="rename-game"]');
    expect(hasRename()).toBe(false);

    await choose("g");
    expect(page.getAttribute("data-game")).toBe("g");
    expect(hasRename()).toBe(true);
    expect(page.className).toBe("bloom-page game-theme-green");
    expect(bloom.gameOfPages).toEqual({ p: "g" });

    await choose("none");
    expect(page.hasAttribute("data-game")).toBe(false);
    expect(page.className).toBe("bloom-page");
    expect(bloom.gameOfPages).toEqual({ p: "" });
    expect(Object.keys(bloom.games)).toEqual(["g"]);
});

test("a page of the Games template keeps its theme when it goes out of its game", async () => {
    await show(
        '<div class="bloom-page game-theme-green" id="p" data-tool-id="game" data-game="g"></div>',
    );
    await choose("none");
    expect(page.hasAttribute("data-game")).toBe(false);
    expect(page.className).toBe("bloom-page game-theme-green");
});

test("a game without pages is not offered", async () => {
    bloom.games.leftover = { name: "Leftover", settings: {} };
    await show('<div class="bloom-page" id="p"></div>');
    expect(openList().map((one) => one.getAttribute("data-value"))).toEqual([
        "none",
        "g",
    ]);
});

test("a page that is played cannot be in no game", async () => {
    await show(
        '<div class="bloom-page" id="p" data-game="g" data-activity="multiple-choice"></div>',
    );
    expect(openList().map((one) => one.getAttribute("data-value"))).toEqual([
        "g",
        "new",
    ]);
});
