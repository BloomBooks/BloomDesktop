import { beforeEach, expect, test, vi } from "vitest";

// Reading the sets of images, words and videos from the Game Media pages of a game.

const mocks = vi.hoisted(() => ({
    pages: {} as Record<string, string>,
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getAsync: async (url: string) => ({
        data: { content: mocks.pages[url.split("page-id=")[1]] },
    }),
}));
import { loadGameMediaSets } from "./gameMediaSets";
import { PageInfo } from "./gamesOfBook";

const row = (id: string, image: string, text: string, video = "") =>
    `<div class="bloom-cell" data-content-type="image" data-game-media-id="${id}"><img src="${image}"></div>
    <div class="bloom-cell" data-content-type="text"><div class="bloom-editable" lang="z">not shown</div><div class="bloom-editable bloom-visibility-code-on">${text}</div></div>
    <div class="bloom-cell" data-content-type="video">${video}</div>`;
const info = (id: string, game: string, activity = ""): PageInfo => ({
    id,
    game,
    activity,
    isPlayedByScript: !!activity,
    isGameMedia: id in mocks.pages,
    levels: [],
});

beforeEach(() => {
    mocks.pages = {
        animals: `<div class="bloom-page bloom-game-media-page">
            <div class="game-media-name-field"><div class="bloom-editable bloom-visibility-code-on"> Animals </div></div>
            ${row("cow", "cow.png", "cow")}
            ${row("empty", "placeHolder.png", "")}
            ${row("sign", "placeHolder.png", "", '<video><source src="video/a.mp4"></video>')}</div>`,
    };
});

test("the sets are those of the game's own media pages, without the empty rows", async () => {
    const sets = await loadGameMediaSets(
        "g",
        [],
        [
            info("menu", "g"),
            info("animals", "g"),
            info("other", "another game"),
            info("play", "g", "drag-image-to-target"),
        ],
    );
    expect(sets).toEqual([
        {
            pageId: "animals",
            name: "Animals",
            items: [
                { id: "cow", image: "cow.png", text: "cow", video: undefined },
                {
                    id: "sign",
                    image: undefined,
                    text: undefined,
                    video: "video/a.mp4",
                },
            ],
        },
    ]);
});

test("a name or text on several lines has a space between them", async () => {
    mocks.pages.animals = `<div class="bloom-page bloom-game-media-page">
        <div class="game-media-name-field"><div class="bloom-editable bloom-visibility-code-on"><p>Wild</p><p>animals</p></div></div>
        ${row("cow", "cow.png", '<p>a <b>c</b>ow<span class="bloom-linebreak"></span>\u200Ceats</p>')}</div>`;
    const [set] = await loadGameMediaSets("g", [], [info("animals", "g")]);
    expect(set.name).toBe("Wild animals");
    expect(set.items[0].text).toBe("a cow eats");
});

test("a set of another game is offered where a level uses it, as after its author made a new game of a page", async () => {
    const sets = await loadGameMediaSets(
        "new",
        [{ id: "1", rounds: [], mediaPage: "animals" }],
        [{ ...info("animals", "g"), isGameMedia: true }],
    );
    expect(sets.map((set) => set.name)).toEqual(["Animals"]);
});
