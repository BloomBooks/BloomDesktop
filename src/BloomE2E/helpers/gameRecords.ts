// The games of a book as its file records them. A game is once in the book's data div, in a JSON list,
// with what belongs to the whole game: its settings, its script and its levels, each with its rounds.
// Its pages name it with data-game. assistant-skills/skills/games-scripted/game-record.md describes it.

import * as fs from "node:fs";
import { bookHtmlPath } from "./bookHtml";

/** One round of a level: the values that the script gets, and whether the author unchecked it. */
export interface ISavedRound {
    id?: string;
    values?: Record<string, unknown>;
    skip?: boolean;
}

/** One game in the book's list. */
export interface ISavedGame {
    id: string;
    settings?: Record<string, unknown>;
    script?: string;
    scriptUses?: string;
    levels?: { id: string; rounds: ISavedRound[] }[];
}

const kGamesDiv = /(<div data-book="games"[^>]*>)([^<]*)(?=<\/div>)/;

function findPageTag(html: string, pageId: string): string {
    const tag = html.match(new RegExp(`<div[^>]*\\sid="${pageId}"[^>]*>`))?.[0];
    if (!tag) throw new Error(`The saved book has no page with id ${pageId}.`);
    return tag;
}

function parseGames(html: string): ISavedGame[] {
    const json = html.match(kGamesDiv)?.[2];
    if (!json) throw new Error("The saved book has no list of games.");
    return JSON.parse(
        json
            .replaceAll("&lt;", "<")
            .replaceAll("&gt;", ">")
            .replaceAll("&quot;", '"')
            .replaceAll("&amp;", "&"),
    );
}

function findGameOfPage(games: ISavedGame[], pageTag: string): ISavedGame {
    const id = pageTag.match(/\sdata-game="([^"]*)"/)?.[1];
    const game = games.find((one) => one.id === id);
    if (!game)
        throw new Error(
            `The saved page is in the game "${id}", which is not in the book's list of games.`,
        );
    return game;
}

/** The game that this page of the book is in, as the book's file records it. */
export function readSavedGameOfPage(
    bookFolder: string,
    pageId: string,
): ISavedGame {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return findGameOfPage(parseGames(html), findPageTag(html, pageId));
}

/**
 * In the book's file, change the game that this page is in, and give the page these attributes. Bloom
 * must have given the book's files away first (lockBook in helpers/externalProgram.ts).
 */
export function changeSavedGameOfPage(
    bookFolder: string,
    pageId: string,
    changeGame: (game: ISavedGame) => void,
    pageAttributes: Record<string, string>,
): void {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const pageTag = findPageTag(html, pageId);
    const games = parseGames(html);
    changeGame(findGameOfPage(games, pageTag));
    const json = JSON.stringify(games)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    const attributes = Object.entries(pageAttributes)
        .map(([name, value]) => ` ${name}="${value}"`)
        .join("");
    fs.writeFileSync(
        bookHtmlPath(bookFolder),
        html
            .replace(kGamesDiv, (_, openingTag) => openingTag + json)
            .replace(pageTag, () => pageTag.slice(0, -1) + attributes + ">"),
    );
}
