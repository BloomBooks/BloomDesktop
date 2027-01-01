import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GamesOfBook } from "./gamesOfBook";

// What happens to the theme of a game when a page goes into it from a game with another theme.

const bloom = vi.hoisted(() => ({
    games: {} as GamesOfBook,
    page: undefined as HTMLElement | undefined,
    // The list offers only the games that have pages.
    pages: [{ id: "another-page", game: "other" }],
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getAsync: async (url: string) => ({
        data:
            url === "editView/games"
                ? { games: bloom.games, pages: bloom.pages }
                : "",
    }),
    postJsonAsync: async (_url: string, data: { games: GamesOfBook }) => {
        bloom.games = data.games;
    },
}));
vi.mock("../../../react_components/featureStatus", async (original) => ({
    ...(await original<object>()),
    useGetFeatureStatus: () => ({ visible: true }),
}));
vi.mock("../../../utils/WebSocketManager", () => ({
    default: { addListener: () => {} },
}));
vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getBloomPageElement: () => bloom.page,
}));
vi.mock("../toolbox", () => ({ ToolBox: {} }));

import { ThemeChooser } from "./ThemeChooser";
import { WholeGameSettings } from "./WholeGameSettings";

let container: HTMLElement;
let root: Root;

beforeEach(async () => {
    vi.stubGlobal("navigator", {
        ...navigator,
        locks: { request: (_name: string, work: () => unknown) => work() },
    });
    document.head.innerHTML = `<style>.bloom-page.game-theme-red {} .bloom-page.game-theme-green {}</style>`;
    bloom.games = {
        old: { name: "Old", settings: {}, theme: "red" },
        other: { name: "Other", settings: {}, theme: "green" },
    };
    bloom.page = document.createElement("div");
    bloom.page.className = "bloom-page game-theme-red";
    bloom.page.setAttribute("data-game", "old");
    document.body.appendChild(bloom.page);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
        root.render(
            <WholeGameSettings
                page={bloom.page!}
                themeChooser={<ThemeChooser pageGeneration={0} />}
                pageSettings={() => null}
                selectionSettings={null}
            />,
        ),
    );
});
afterEach(() => {
    act(() => root.unmount());
    document.head.innerHTML = document.body.innerHTML = "";
    vi.unstubAllGlobals();
});

const chooseGame = async (name: string) => {
    act(() => {
        container
            .querySelector('[role="combobox"]')!
            .dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true, button: 0 }),
            );
    });
    const option = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]'),
    ).find((one) => one.textContent === name)!;
    await act(async () => option.click());
};

test("a page that goes into another game takes on its theme, and the game keeps it", async () => {
    await chooseGame("Other");
    expect(bloom.page!.getAttribute("data-game")).toBe("other");
    expect(bloom.games.other.theme).toBe("green");
    expect(bloom.games.old.theme).toBe("red");
    expect(bloom.page!.className).toBe("bloom-page game-theme-green");
});
