// The outline that the page list draws around all the pages of a game while one of them is the page
// being edited. pageThumbnailList.less draws it from the classes that this file gives each page.

import { useEffect, useState } from "react";
import {
    GamesOfBook,
    getGamesOfBook,
    getPagesOfBook,
    listenForGames,
    loadGamesOfBook,
} from "../toolbox/games/gamesOfBook";
import { useMountEffect } from "../../utils/useMountEffect";
import { getGridPlace } from "./pageGridPlaces";

// What the page list puts on the element of each page, by the index of the page in its list.
export interface IGamePagesOutline {
    // The classes of the page, each with a space before it, or "" for a page outside the selected game.
    getGameClasses: (index: number) => string;
    // The name of the selected game for the first of its pages, and undefined for every other page.
    getGameName: (index: number) => string | undefined;
}

// Follows which pages are in which game. `realPageList` is the pages of the book as Bloom last sent
// them. The list on the screen has an invisible page before those, so the page at index 1 is the first.
export function useGamePagesOutline(
    realPageList: { key: string }[],
    selectedPageId: string | undefined,
    isRightToLeft: boolean,
): IGamePagesOutline {
    const [gameOfPages, setGameOfPages] = useState<Record<string, string>>({});
    const [games, setGames] = useState<GamesOfBook>({});
    useMountEffect(() =>
        listenForGames(() => {
            setGames(getGamesOfBook());
            setGameOfPages(
                Object.fromEntries(
                    getPagesOfBook().map((page) => [page.id, page.game]),
                ),
            );
        }),
    );
    // Other pages can be in other games, which nobody tells us.
    useEffect(() => {
        if (realPageList.length) void loadGamesOfBook();
    }, [realPageList]);

    const selectedGame = gameOfPages[selectedPageId ?? ""] || undefined;
    const isInSelectedGame = (index: number) =>
        !!selectedGame &&
        gameOfPages[realPageList[index - 1]?.key] === selectedGame;
    const firstOfGame =
        realPageList.findIndex((_, index) => isInSelectedGame(index + 1)) + 1;

    // One outline goes around all the pages, so each has the edges and round corners where no neighbor is in the game.
    const getGameClasses = (index: number) => {
        if (!isInSelectedGame(index)) return "";
        const isLeft = getGridPlace(index, isRightToLeft).x === 0;
        const beside = isInSelectedGame(index % 2 ? index - 1 : index + 1);
        const above = isInSelectedGame(index - 2);
        const below = isInSelectedGame(index + 2);
        const left = !isLeft && beside;
        const right = isLeft && beside;
        return (
            (isLeft ? " inGame inLeftColumn" : " inGame") +
            (above ? "" : " topEdge") +
            (below ? "" : " bottomEdge") +
            (left ? "" : " leftEdge") +
            (right ? "" : " rightEdge") +
            (above || left ? "" : " roundTopLeft") +
            (above || right ? "" : " roundTopRight") +
            (below || left ? "" : " roundBottomLeft") +
            (below || right ? "" : " roundBottomRight")
        );
    };
    const getGameName = (index: number) =>
        selectedGame && isInSelectedGame(index) && index === firstOfGame
            ? games[selectedGame]?.name
            : undefined;
    return { getGameClasses, getGameName };
}
