import { act } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";

vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/bloomApi")>()),
    postBoolean: vi.fn(),
}));
vi.mock("../../workspaceRoot", () => ({ ShowEditViewDialog: vi.fn() }));

import { EditRoundsDialog } from "./EditRoundsDialog";
import {
    isItemValid,
    makeRoundsColumns,
    pickWords,
    RoundsColumn,
    RoundsDescription,
} from "./gameRounds";

// The dialog in which the author edits the rounds of a scripted game, and what it writes to the page.

let container: HTMLDivElement | undefined;
afterEach(() => {
    if (container) {
        unmountRoot(container);
        container.remove();
        container = undefined;
    }
});

function makePage(rows: object[], settings?: object): HTMLElement {
    const page = document.createElement("div");
    page.setAttribute("data-game-script", "game.js");
    page.setAttribute("data-game-tasks", JSON.stringify(rows));
    if (settings) {
        page.setAttribute("data-game-settings", JSON.stringify(settings));
    }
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

function open(page: HTMLElement, script = timesTable): void {
    container = document.createElement("div");
    document.body.appendChild(container);
    const c = container;
    act(() =>
        renderRoot(
            <EditRoundsDialog
                page={page}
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
const readTasks = (page: HTMLElement) =>
    JSON.parse(page.getAttribute("data-game-tasks")!);
const readSettings = (page: HTMLElement) =>
    JSON.parse(page.getAttribute("data-game-settings") ?? "{}");

describe("EditRoundsDialog", () => {
    test("OK without a change leaves the page as it was", () => {
        const rows = [twoByFive, { ...threeByFive, allowTries: 2, skip: true }];
        const settings = { shuffleTasks: true, stopAfterTasks: 1 };
        const page = makePage(rows, settings);
        open(page);
        click(okButton());
        expect(readTasks(page)).toEqual(rows);
        expect(readSettings(page)).toEqual(settings);
    });

    test("an unchecked round stays in the table and is skipped", () => {
        const page = makePage([twoByFive, threeByFive]);
        open(page);
        click(rounds()[1].querySelector('input[type="checkbox"]')!);
        click(okButton());
        expect(readTasks(page)).toEqual([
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
        expect(readTasks(page), "nothing is saved before OK").toEqual([
            twoByFive,
        ]);
        click(okButton());
        expect(readTasks(page)).toEqual([{ values: { first: 2, second: 7 } }]);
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
        expect(readTasks(page)).toEqual([
            threeByFive,
            { values: { first: 4, second: 5 } },
        ]);
    });

    test("the shuffle and the number of rounds to play are saved with the page's other settings", () => {
        const page = makePage([twoByFive], { allowTriesPerTask: 2 });
        open(page);
        click(find("shuffle-rounds").querySelector("input")!);
        type(find<HTMLInputElement>("play-only"), "0");
        expect(okButton().disabled).toBe(true);
        type(find<HTMLInputElement>("play-only"), "10");
        click(okButton());
        expect(readSettings(page)).toEqual({
            allowTriesPerTask: 2,
            shuffleTasks: true,
            stopAfterTasks: 10,
        });
    });

    test("rounds have a handle to drag them by, except when they are shuffled or there is only one", () => {
        const countHandles = () =>
            document.querySelectorAll('[data-testid="move-round"]').length;
        open(makePage([twoByFive, threeByFive]));
        expect(countHandles()).toBe(2);
        const shuffle = find("shuffle-rounds").querySelector("input")!;
        click(shuffle);
        expect(countHandles()).toBe(0);
        click(shuffle);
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
        const second = rounds()[0].querySelectorAll("select")[1];
        act(() => {
            second.value = "r";
            second.dispatchEvent(new Event("change", { bubbles: true }));
        });
        click(
            rounds()[0].querySelectorAll<HTMLElement>(
                'input[type="checkbox"]',
            )[1],
        );
        click(okButton());
        expect(readTasks(page)).toEqual([
            { values: { moves: ["u", "r"], again: true } },
        ]);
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
