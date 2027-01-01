import axios from "axios";
import { afterEach, beforeEach, expect, test } from "vitest";
import { loadRoundsColumns } from "./gameRounds";
import { setGamesInThisFrame } from "./gamesOfBook";

// The elements that a round can name, when the dialog opens from a page that has none of them. It runs in a real browser
// because jsdom cannot import the script of the game from an address.

const kScript = "gameRounds.testScript.ts";
const realAdapter = axios.defaults.adapter;
const askedFor: string[] = [];

const makePage = (id: string, game: string, isPlayedByScript: boolean) => ({
    id,
    game,
    activity: "",
    isPlayedByScript,
    isGameMedia: false,
    levels: [],
});

beforeEach(() => {
    askedFor.length = 0;
    setGamesInThisFrame(
        { g: { name: "Beds", settings: {}, script: kScript, levels: [] } },
        [
            makePage("menu", "g", false),
            makePage("other", "other", true),
            makePage("played", "g", true),
        ],
    );
    axios.defaults.adapter = async (config) => {
        askedFor.push(config.url!);
        const content =
            '<div class="bloom-page"><div data-game-element-id="red">' +
            '<div class="bloom-editable bloom-visibility-code-on">The red bed</div></div></div>';
        return {
            data: { content },
            status: 200,
            statusText: "OK",
            headers: {},
            config,
        };
    };
});
afterEach(() => {
    axios.defaults.adapter = realAdapter;
    setGamesInThisFrame({}, []);
});

// A page of a document in the folder of the script, as a page of a book is.
const openPage = (attributes: string, content = ""): HTMLElement => {
    const doc = document.implementation.createHTMLDocument();
    doc.head.innerHTML = `<base href="${import.meta.url}">`;
    doc.body.innerHTML = `<div class="bloom-page" data-game="g" ${attributes}>${content}</div>`;
    return doc.body.firstElementChild as HTMLElement;
};

test("from a menu, a round can name the elements of the page that is played", async () => {
    const [column] = await loadRoundsColumns(openPage('id="menu"'), "en");
    expect(column.choices).toEqual([{ value: "red", label: "The red bed" }]);
    expect(askedFor).toHaveLength(1);
    expect(askedFor[0]).toContain("page-id=played");
});

test("from the page that is played, a round can name the elements that it has now", async () => {
    const page = openPage(
        `id="played" data-game-script="${kScript}"`,
        '<div data-game-element-id="new"></div>',
    );
    const [column] = await loadRoundsColumns(page, "en");
    expect(column.choices).toEqual([{ value: "new", label: "new" }]);
    expect(askedFor).toEqual([]);
});
