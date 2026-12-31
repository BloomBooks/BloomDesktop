import axios from "axios";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import WebSocketManager from "../../../utils/WebSocketManager";
import type { GamesOfBook } from "./gamesOfBook";

// Changing the games of a book from two frames, which each have their own copy of gamesOfBook.ts. It runs in a real
// browser because the frames take turns with navigator.locks, which jsdom does not have.

let gamesInBook: GamesOfBook;
let listeners: ((event: { clientContext: string; id: string }) => void)[];
const realAdapter = axios.defaults.adapter;

// Bloom takes a moment to answer each request.
const later = () => new Promise<void>((resolve) => setTimeout(resolve));

beforeEach(() => {
    gamesInBook = { g: { name: "Game 1", settings: {} } };
    listeners = [];
    vi.spyOn(WebSocketManager, "addListener").mockImplementation(
        (_context, listener) => void listeners.push(listener as never),
    );
    axios.defaults.adapter = async (config) => {
        expect(config.url).toContain("editView/games");
        await later();
        if (config.method === "post") {
            gamesInBook = JSON.parse(config.data).games;
            listeners.forEach((listener) =>
                listener({
                    clientContext: "pageThumbnailList",
                    id: "gamesChanged",
                }),
            );
        }
        const data = { games: structuredClone(gamesInBook), pages: [] };
        await later();
        return { data, status: 200, statusText: "OK", headers: {}, config };
    };
});
afterEach(() => {
    axios.defaults.adapter = realAdapter;
    vi.restoreAllMocks();
});

// Another copy of the module, as another frame has. The browser makes one for each address.
let framesOpened = 0;
const openFrame = async () => {
    const address = `./gamesOfBook.ts?frame=${++framesOpened}`;
    const frame: typeof import("./gamesOfBook") = await import(
        /* @vite-ignore */ address
    );
    await frame.loadGamesOfBook();
    return frame;
};

const rename = (game: GamesOfBook[string]) => ({ ...game, name: "Counting" });
const setScoring = (game: GamesOfBook[string]) => ({
    ...game,
    settings: { scoring: "firstTry" },
});
const both = { g: { name: "Counting", settings: { scoring: "firstTry" } } };

test("a change that is made while another one is being saved keeps both", async () => {
    const frame = await openFrame();
    const changes = [
        frame.changeGame("g", rename),
        frame.changeGame("g", setScoring),
    ];
    expect(frame.getGamesOfBook(), "shown before it is saved").toEqual(both);
    await changes[0];
    expect(frame.getGamesOfBook(), "shown while it waits").toEqual(both);
    await changes[1];
    expect(gamesInBook).toEqual(both);
});

test("changes made in two frames at the same time are both saved", async () => {
    const page = await openFrame();
    const toolbox = await openFrame();
    await Promise.all([
        page.changeGame("g", rename),
        toolbox.changeGame("g", setScoring),
    ]);
    expect(gamesInBook).toEqual(both);
});

test("a frame that listens gets the games that another frame changed", async () => {
    const page = await openFrame();
    const toolbox = await openFrame();
    const listener = vi.fn();
    toolbox.listenForGames(listener);

    await page.changeGame("g", rename);

    await vi.waitFor(() => expect(listener).toHaveBeenCalled());
    expect(toolbox.getGamesOfBook().g.name).toBe("Counting");
});

test("a change that cannot be saved does not hold up the next one", async () => {
    const frame = await openFrame();
    const failing = frame.changeGamesOfBook((games) => {
        if (games !== frame.getGamesOfBook()) throw new Error("not saved");
        return games;
    });
    const next = frame.changeGame("g", rename);
    await expect(failing).rejects.toThrow("not saved");
    await next;
    expect(gamesInBook.g.name).toBe("Counting");
});
