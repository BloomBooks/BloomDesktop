import type { GameMediaSet } from "./gameMediaSets";
import { act } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";

vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/bloomApi")>()),
    postBoolean: vi.fn(),
    wrapAxios: vi.fn((call: Promise<unknown>) => call.catch(() => {})),
}));
vi.mock("../../workspaceRoot", () => ({ ShowEditViewDialog: vi.fn() }));

import { wrapAxios } from "../../../utils/bloomApi";
import { EditRoundsDialog, moveRound } from "./EditRoundsDialog";
import {
    isItemValid,
    makeRoundsColumns,
    pickWords,
    RoundsColumn,
    RoundsDescription,
} from "./gameRounds";
import type { LevelOfGame } from "./gamesOfBook";

// The dialog in which the author edits the levels of a scripted game and their rounds, and what it saves.

// What the dialog has saved, or else what it started from.
let levels: LevelOfGame[] = [];

// The workspace around the page, which the dialog has covered while it is open.
let isRestCovered = false;
Object.assign(window, {
    workspaceBundle: {
        coverAllButPage: (isCovered: boolean) => (isRestCovered = isCovered),
    },
});

let container: HTMLDivElement | undefined;
afterEach(() => {
    if (container) {
        unmountRoot(container);
        container.remove();
        container = undefined;
    }
});

// A page with one level of these rounds.
function makePage(
    rounds: object[],
    settings?: Partial<LevelOfGame>,
): HTMLElement {
    const page = document.createElement("div");
    page.id = "page";
    levels = [
        {
            id: "one",
            rounds: rounds as LevelOfGame["rounds"],
            ...settings,
        },
    ];
    return page;
}

function makeScript(
    expectTaskValues: Record<string, string>,
    description?: RoundsDescription,
) {
    return {
        declareWhatGameNeeds: () => ({
            expectTaskValues,
            canPlayWithCheckButton: true,
            canPlayWithoutCheckButton: false,
        }),
        startGame: () => ({}),
        ...(description && { describeRounds: () => description }),
    } as unknown as Parameters<typeof makeRoundsColumns>[0];
}

const timesTable = makeScript(
    { first: "number", second: "number" },
    {
        columns: {
            first: { label: { en: "First number", fr: "Premier nombre" } },
            second: { label: { en: "Second number" }, lowest: 0, highest: 12 },
        },
    },
);
const twoByFive = { values: { first: 2, second: 5 } };
const threeByFive = { values: { first: 3, second: 5 } };

const saveAtOnce = async (saved: LevelOfGame[]) => {
    levels = saved;
};

function open(
    page: HTMLElement,
    script = timesTable,
    onSave: (saved: LevelOfGame[]) => Promise<void> = saveAtOnce,
    mediaSets: GameMediaSet[] = [],
): void {
    container = document.createElement("div");
    document.body.appendChild(container);
    const c = container;
    act(() =>
        renderRoot(
            <EditRoundsDialog
                usedLevels={["one"]}
                levels={levels}
                mediaSets={mediaSets}
                onSave={onSave}
                columns={makeRoundsColumns(script, page, "en")}
                dialogEnvironment={{
                    initiallyOpen: true,
                    dialogFrameProvidedExternally: false,
                }}
            />,
            c,
        ),
    );
}

const rounds = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid="round"]'));
const find = <T extends HTMLElement>(testId: string) =>
    document.querySelector<T>(`[data-testid="${testId}"]`)!;
const okButton = () => find<HTMLButtonElement>("dialog-ok");
const cancelButton = () => find<HTMLButtonElement>("dialog-cancel");
const click = (element: HTMLElement) => act(() => element.click());
const numberFields = (round: HTMLElement) =>
    Array.from(
        round.querySelectorAll<HTMLInputElement>('input[type="number"]'),
    );
function type(input: HTMLInputElement, value: string) {
    act(() => {
        Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}
// The rounds of a level, without the ids that they get when they are saved.
const readRounds = (level = levels[0]) =>
    level.rounds.map((round) => {
        const { id: _, ...rest } = round as { id?: string };
        return rest;
    });
// MUI's dropdown keeps its value in an input that nobody sees, and listens to it.
const choose = (dropdown: HTMLInputElement, value: string) =>
    type(dropdown, value);

describe("EditRoundsDialog", () => {
    test("OK without a change leaves the level as it was", () => {
        const rows = [twoByFive, { ...threeByFive, allowTries: 2, skip: true }];
        const settings = { shuffleRounds: true, stopAfterRounds: 1 };
        const page = makePage(rows, settings);
        open(page);
        click(okButton());
        expect(readRounds()).toEqual(rows);
        expect(levels[0]).toMatchObject({ id: "one", ...settings });
    });

    test("the dialog stays, with the rest of the workspace covered, until the rounds are saved", async () => {
        let finish = () => {};
        const onSave = vi.fn(
            () => new Promise<void>((resolve) => (finish = resolve)),
        );
        open(makePage([twoByFive]), timesTable, onSave);
        expect(isRestCovered).toBe(true);

        click(okButton());
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(okButton().disabled).toBe(true);
        expect(cancelButton().disabled).toBe(true);
        act(() => {
            okButton().dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
            );
        });
        expect(isRestCovered).toBe(true);

        await act(async () => finish());
        expect(isRestCovered).toBe(false);
    });

    test("when the rounds cannot be saved, the author sees the error and can try again or cancel", async () => {
        const error = new Error("not saved");
        open(makePage([twoByFive]), timesTable, () => Promise.reject(error));
        await act(async () => okButton().click());

        const reported = vi.mocked(wrapAxios).mock.lastCall![0];
        await expect(reported).rejects.toBe(error);
        expect(isRestCovered).toBe(true);
        expect(okButton().disabled).toBe(false);
        click(cancelButton());
        expect(isRestCovered).toBe(false);
    });

    test("an unchecked round stays in the table and is skipped", () => {
        const page = makePage([twoByFive, threeByFive]);
        open(page);
        click(rounds()[1].querySelector('input[type="checkbox"]')!);
        click(okButton());
        expect(readRounds()).toEqual([
            twoByFive,
            { ...threeByFive, skip: true },
        ]);
    });

    test("with no round checked, OK is disabled until one is checked", () => {
        const page = makePage([twoByFive, threeByFive]);
        open(page);
        rounds().forEach((round) =>
            click(round.querySelector('input[type="checkbox"]')!),
        );
        expect(okButton().disabled).toBe(true);
        click(rounds()[1].querySelector('input[type="checkbox"]')!);
        expect(okButton().disabled).toBe(false);
    });

    test("a changed value is saved as a number, at OK", () => {
        const page = makePage([twoByFive]);
        open(page);
        type(numberFields(rounds()[0])[1], "7");
        expect(readRounds(), "nothing is saved before OK").toEqual([twoByFive]);
        click(okButton());
        expect(readRounds()).toEqual([{ values: { first: 2, second: 7 } }]);
    });

    test("a number that the script does not allow shows the limits and disables OK", () => {
        open(makePage([twoByFive]));
        expect(find("allowed-numbers")).toBeNull();
        type(numberFields(rounds()[0])[1], "13");
        expect(find("allowed-numbers").textContent).toBe("0 – 12");
        expect(okButton().disabled).toBe(true);
    });

    test("Add Round copies the last round, and a round can be deleted", () => {
        const page = makePage([twoByFive, threeByFive]);
        open(page);
        click(find("add-round"));
        type(numberFields(rounds()[2])[0], "4");
        click(rounds()[0].querySelector("button")!);
        click(okButton());
        expect(readRounds()).toEqual([
            threeByFive,
            { values: { first: 4, second: 5 } },
        ]);
    });

    test("a round keeps the id that it gets when it is first saved", () => {
        const page = makePage([twoByFive]);
        open(page);
        click(okButton());
        const { id } = levels[0].rounds[0] as { id?: string };
        expect(id).toBeTruthy();
        unmountRoot(container!);
        open(page);
        click(okButton());
        expect(levels[0].rounds[0]).toMatchObject({ id });
    });

    test("the way to play is saved with the level", () => {
        open(makePage([twoByFive, threeByFive]));
        const play = () => find<HTMLInputElement>("play");
        expect(play().value).toBe("inOrder");
        expect(find("play-only")).toBeNull();
        choose(play(), "random");
        type(find<HTMLInputElement>("play-only"), "0");
        expect(okButton().disabled).toBe(true);
        type(find<HTMLInputElement>("play-only"), "10");
        click(okButton());
        expect(levels[0]).toMatchObject({
            shuffleRounds: true,
            stopAfterRounds: 10,
        });
    });

    test("all rounds in order needs neither a shuffle nor a number", () => {
        open(
            makePage([twoByFive], { shuffleRounds: true, stopAfterRounds: 1 }),
        );
        choose(find<HTMLInputElement>("play"), "inOrder");
        click(okButton());
        expect(Object.keys(levels[0])).toEqual(["id", "rounds"]);
    });

    test("a level can be added and edited without a change to the other", () => {
        open(makePage([twoByFive, threeByFive]));
        click(find("add-level"));
        expect(document.querySelectorAll('[data-testid="level"]')).toHaveLength(
            2,
        );
        type(numberFields(rounds()[2])[0], "9");
        click(okButton());
        expect(readRounds(levels[0])).toEqual([twoByFive, threeByFive]);
        expect(readRounds(levels[1])).toEqual([
            { values: { first: 9, second: 5 } },
        ]);
    });

    test("deleting a level that something starts says so", () => {
        const page = makePage([twoByFive]);
        levels = [levels[0], { ...levels[0], id: "two" }];
        open(page);
        click(
            document.querySelectorAll<HTMLElement>(
                '[data-testid="delete-level"]',
            )[1],
        );
        expect(find("used-level-deleted"), "nothing starts it").toBeNull();
        click(find("add-level"));
        click(
            document.querySelectorAll<HTMLElement>(
                '[data-testid="delete-level"]',
            )[0],
        );
        expect(find("used-level-deleted")).toBeTruthy();
        click(okButton());
        expect(levels).toHaveLength(1);
        expect(levels[0].id).not.toBe("one");
    });

    test("rounds have a handle to drag them by, except when they are shuffled or there is only one", () => {
        const countHandles = () =>
            document.querySelectorAll('[data-testid="move-round"]').length;
        open(makePage([twoByFive, threeByFive]));
        expect(countHandles()).toBe(2);
        choose(find<HTMLInputElement>("play"), "shuffled");
        expect(countHandles()).toBe(0);
        choose(find<HTMLInputElement>("play"), "inOrder");
        expect(countHandles()).toBe(2);
        click(find("delete-round"));
        expect(countHandles()).toBe(0);
    });

    test("a list of choices grows and is saved as the script's values", () => {
        const page = makePage([{ values: { moves: ["u"], again: false } }]);
        open(
            page,
            makeScript(
                { moves: "choices", again: "boolean" },
                {
                    columns: {
                        moves: {
                            choices: [
                                { value: "u", label: "Up" },
                                { value: "r", label: "Right" },
                            ],
                        },
                    },
                },
            ),
        );
        const buttons = rounds()[0].querySelectorAll("button");
        expect(buttons[0].disabled, "a list keeps one item").toBe(true);
        click(buttons[1]);
        choose(
            rounds()[0].querySelectorAll<HTMLInputElement>(
                '[data-testid="choice"]',
            )[1],
            "r",
        );
        click(
            rounds()[0].querySelectorAll<HTMLElement>(
                'input[type="checkbox"]',
            )[1],
        );
        click(okButton());
        expect(readRounds()).toEqual([
            { values: { moves: ["u", "r"], again: true } },
        ]);
    });
});

describe("moveRound", () => {
    const make = (...levels: number[][]) =>
        levels.map((keys) => ({ rounds: keys.map((key) => ({ key })) }));
    const move = (levels: ReturnType<typeof make>, key: number, over: number) =>
        moveRound(levels, key, over).map((level) =>
            level.rounds.map((round) => round.key),
        );

    test("moves a round within its level, or to its place in another", () => {
        expect(move(make([1, 2, 3], [4]), 1, 3)).toEqual([[2, 3, 1], [4]]);
        expect(move(make([1, 2], [3, 4]), 1, 4)).toEqual([[2], [3, 1, 4]]);
    });

    test("leaves a level its last round", () => {
        expect(move(make([1], [2]), 1, 2)).toEqual([[1], [2]]);
    });
});

describe("makeRoundsColumns", () => {
    test("a script that describes nothing gets columns with the names of its values", () => {
        const columns = makeRoundsColumns(
            makeScript({ count: "number" }),
            makePage([{}]),
            "en",
        );
        expect(columns.map((c) => c.label)).toEqual(["count"]);
    });

    test("an element of the page is chosen by its words, or by its id when it has none", () => {
        const page = makePage([{}]);
        page.innerHTML =
            '<div data-game-element-id="red"><div class="bloom-editable bloom-visibility-code-on"> The red bed </div></div>' +
            '<div data-game-element-id="blue"></div>';
        const columns = makeRoundsColumns(
            makeScript({ bed: "elementId" }),
            page,
            "en",
        );
        expect(columns[0].choices).toEqual([
            { value: "red", label: "The red bed" },
            { value: "blue", label: "blue" },
        ]);
    });

    test("choices that the script does not give are an error", () => {
        expect(() =>
            makeRoundsColumns(
                makeScript({ sign: "choice" }),
                makePage([{}]),
                "en",
            ),
        ).toThrow("sign");
    });
});

test("pickWords prefers the language, then the same one elsewhere, then English", () => {
    const words = { en: "Hour", pt: "Hora", "pt-BR": "Hora (BR)" };
    expect(pickWords(words, "pt-BR")).toBe("Hora (BR)");
    expect(pickWords(words, "pt-PT")).toBe("Hora");
    expect(pickWords(words, "fr")).toBe("Hour");
    expect(pickWords({ es: "Hora" }, "fr")).toBe("Hora");
});

test.each([
    ["", false, false],
    ["?", false, false],
    ["2.5", false, false],
    ["2.5", true, true],
    ["-1", false, false],
    ["3", false, true],
])("isItemValid: %s, fractions %s → %s", (item, allowsFractions, expected) => {
    const column: RoundsColumn = {
        name: "n",
        label: "n",
        type: "number",
        isList: false,
        lowest: 0,
        allowsFractions,
        choices: [],
    };
    expect(isItemValid(item, column)).toBe(expected);
});

describe("Game Media", () => {
    const animals: GameMediaSet = {
        pageId: "animals-page",
        name: "Animals",
        items: [
            { id: "cow", image: "cow.png", text: "cow" },
            { id: "sign", video: "video/sign.mp4", text: "only a sign" },
        ],
    };
    const press = (element: Element) =>
        act(() => {
            element.dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true, button: 0 }),
            );
        });
    const openWithMedia = (page: HTMLElement) =>
        open(page, timesTable, saveAtOnce, [animals]);
    const mediaButton = () =>
        document.querySelector<HTMLElement>('[data-testid="round-media"]');
    const choices = (role: string) =>
        Array.from(document.querySelectorAll<HTMLElement>(`[role=${role}]`));

    test("a book without Game Media pages is not asked about them", () => {
        open(makePage([twoByFive]));
        expect(find("media-set")).toBeNull();
        expect(mediaButton()).toBeNull();
    });

    test("a level takes its images from a set, and a round names a row that has an image, or any", async () => {
        openWithMedia(makePage([twoByFive, threeByFive]));
        expect(mediaButton()).toBeNull();

        press(
            find("media-set").parentElement!.querySelector("[role=combobox]")!,
        );
        click(choices("option").find((o) => o.textContent === "Animals")!);
        click(mediaButton()!);
        const [, cow, sign] = choices("menuitem");
        expect(cow.textContent).toContain("cow");
        expect(sign.getAttribute("aria-disabled")).toBe("true");
        click(cow);
        await act(async () => okButton().click());

        expect(levels[0].mediaPage).toBe("animals-page");
        expect(levels[0].rounds.map((round) => round.media)).toEqual([
            "cow",
            undefined,
        ]);
    });

    test("a round forgets the row that it named when its level uses another set, or none", async () => {
        const page = makePage([twoByFive], { mediaPage: "animals-page" });
        levels[0].rounds[0] = {
            ...twoByFive,
            media: "cow",
        } as (typeof levels)[0]["rounds"][0];
        openWithMedia(page);
        press(
            find("media-set").parentElement!.querySelector("[role=combobox]")!,
        );
        // The first is None.
        click(choices("option")[0]);
        await act(async () => okButton().click());
        expect(levels[0].mediaPage).toBeUndefined();
        expect(levels[0].rounds[0]).not.toHaveProperty("media");
    });

    test("a level whose Game Media page is gone uses the image of the page", async () => {
        openWithMedia(makePage([twoByFive], { mediaPage: "gone" }));
        await act(async () => okButton().click());
        expect(levels[0].mediaPage).toBeUndefined();
    });
});
