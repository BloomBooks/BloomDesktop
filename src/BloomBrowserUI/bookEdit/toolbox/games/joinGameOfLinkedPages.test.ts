import { expect, test, vi } from "vitest";

vi.mock("./gamesOfBook", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    loadGamesOfBook: async () => [{ id: "level", game: "g", isGame: true }],
    findGameToJoin: () => "g",
    getGamesOfBook: () => ({
        g: { name: "Counting", theme: "cherry-blossom" },
    }),
    changeGamesOfBook: async () => {},
}));

import { joinGameOfLinkedPages } from "./joinGameOfLinkedPages";

test("a page that joins a game by its links takes the theme of that game", async () => {
    const page = document.createElement("div");
    page.className = "bloom-page game-theme-blue-on-white";
    page.innerHTML = '<div data-href="#level"></div>';

    await joinGameOfLinkedPages(page);

    expect(page.getAttribute("data-game")).toBe("g");
    expect(page.className).toBe("bloom-page game-theme-cherry-blossom");
});
