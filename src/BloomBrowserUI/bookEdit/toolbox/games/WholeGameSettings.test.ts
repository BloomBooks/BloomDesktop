import { expect, test } from "vitest";
import { findGameToJoin, GamesOfBook } from "./gamesOfBook";
import { movePageToGame } from "./WholeGameSettings";

const games: GamesOfBook = {
    count: {
        name: "Game 1",
        settings: { scoring: "firstTry" },
        script: "count.js",
        levels: [{ id: "easy", rounds: [] }],
    },
    quiz: { name: "Quiz", settings: {} },
};

test("a new game is like the one that the page leaves", () => {
    const after = movePageToGame(games, "count", "new", true);
    expect(after.count).toEqual(games.count);
    expect(after.new).toEqual({ ...games.count, name: "Game 2" });
});

test("a game without a script gets one only from a page that needs it", () => {
    expect(movePageToGame(games, "count", "quiz", false)).toEqual(games);
    expect(movePageToGame(games, "count", "quiz", true).quiz).toEqual({
        name: "Quiz",
        settings: {},
        script: "count.js",
        scriptUses: undefined,
        levels: games.count.levels,
    });
});

test("a page joins the one game to which all its links lead", () => {
    const page = (id: string, game: string) => ({
        id,
        game,
        activity: "",
        isPlayedByScript: false,
        isGameMedia: false,
        levels: [],
    });
    const pages = [page("p1", "count"), page("story", "")];
    expect(findGameToJoin(pages, ["p1", "p1"])).toBe("count");
    expect(findGameToJoin(pages, ["p1", "story"])).toBeUndefined();
});
