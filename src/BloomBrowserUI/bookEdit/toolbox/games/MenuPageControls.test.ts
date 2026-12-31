import { afterEach, describe, expect, it } from "vitest";
import {
    getLevelButtonsOfGame,
    PageInfo,
    setGamesInThisFrame,
} from "./gamesOfBook";

const makePage = (id: string, more: Partial<PageInfo> = {}): PageInfo => ({
    id,
    game: "g",
    activity: "drag-image-to-target",
    kind: "",
    isPlayedByScript: false,
    levels: [],
    ...more,
});
const setGame = (levelIds: string[], pages: PageInfo[]) =>
    setGamesInThisFrame(
        {
            g: {
                name: "G",
                settings: {},
                levels: levelIds.map((id) => ({ id, rounds: [] })),
            },
        },
        pages,
    );

afterEach(() => setGamesInThisFrame({}, []));

describe("getLevelButtonsOfGame", () => {
    const menu = makePage("menu", { activity: "", kind: "menu" });
    const quiz = makePage("quiz", { activity: "multiple-choice" });
    const other = makePage("other", { game: "other" });
    const played = makePage("played", { isPlayedByScript: true });

    it("leads each level to the first page of the game that plays levels", () => {
        setGame(["a", "b"], [menu, other, quiz, played]);
        expect(getLevelButtonsOfGame("g")).toEqual([
            { link: "#played", levelId: "a" },
            { link: "#played", levelId: "b" },
        ]);
    });

    it("has one button for a game without levels", () => {
        setGame([], [menu, other, quiz]);
        expect(getLevelButtonsOfGame("g")).toEqual([{ link: "#quiz" }]);
    });

    it("has none when there is nothing to play", () => {
        setGame(["a"], [menu, other]);
        expect(getLevelButtonsOfGame("g")).toEqual([]);
    });
});
