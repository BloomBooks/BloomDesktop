// Changing the order of a scripted game's rounds in their dialog. It runs in a real browser because dragging
// needs the places of the rows on the screen.
import * as React from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    postBoolean: () => {},
}));
Object.assign(window.top!, { workspaceBundle: { coverAllButPage: () => {} } });
vi.mock("../../workspaceRoot", () => ({ ShowEditViewDialog: () => {} }));

import { EditRoundsDialog } from "./EditRoundsDialog";
import { RoundsColumn } from "./gameRounds";
import type { LevelOfGame } from "./gamesOfBook";

const columns: RoundsColumn[] = [
    {
        name: "count",
        label: "How many",
        type: "number",
        isList: false,
        allowsFractions: false,
        choices: [],
    },
];

let saved: LevelOfGame[];
let container: HTMLElement;
let root: Root;
const find = (testId: string) =>
    Array.from(
        document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
    );
const order = () =>
    find("round").map(
        (round) =>
            round.querySelector<HTMLInputElement>('input[type="number"]')!
                .value,
    );

beforeEach(async () => {
    saved = [];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    root.render(
        React.createElement(EditRoundsDialog, {
            usedLevels: [],
            mediaSets: [],
            levels: [
                {
                    id: "one",
                    rounds: [1, 2, 3].map((count) => ({ values: { count } })),
                },
            ],
            onSave: async (levels) => {
                saved = levels;
            },
            columns,
            dialogEnvironment: {
                initiallyOpen: true,
                dialogFrameProvidedExternally: false,
            },
        }),
    );
    await vi.waitFor(() => expect(order()).toEqual(["1", "2", "3"]));
});
afterEach(() => {
    root.unmount();
    container.remove();
});

it("saves the rounds in the order to which the author drags them", async () => {
    await userEvent.dragAndDrop(find("move-round")[0], find("move-round")[2]);
    await vi.waitFor(() => expect(order()).toEqual(["2", "3", "1"]));
    // For a moment after a drag, dnd-kit swallows clicks, so that letting go does not click what is under the pointer.
    await vi.waitFor(async () => {
        await userEvent.click(find("dialog-ok")[0]);
        expect(saved).toHaveLength(1);
    });
    expect(saved[0].rounds.map((round) => round.values)).toEqual(
        [2, 3, 1].map((count) => ({ count })),
    );
});

it("moves a round with the keyboard, and Escape puts it back without closing the dialog", async () => {
    const isLifted = () =>
        find("move-round").some(
            (handle) => handle.getAttribute("aria-pressed") === "true",
        );
    const lift = async () => {
        find("move-round")[0].focus();
        await userEvent.keyboard(" ");
        await vi.waitFor(() => expect(isLifted()).toBe(true));
    };
    // dnd-kit tells screen readers when the lifted round gets over another one.
    const isOverAnother = () =>
        Array.from(document.querySelectorAll('[role="status"]')).some(
            (status) => {
                const [, lifted, under] =
                    /item (\S+) was moved over droppable area (\d+)/.exec(
                        status.textContent!,
                    ) ?? [];
                return lifted !== under;
            },
        );
    const moveDown = async () => {
        await userEvent.keyboard("{ArrowDown}");
        await vi.waitFor(() => expect(isOverAnother()).toBe(true));
    };
    await lift();
    await moveDown();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isLifted()).toBe(false));
    expect(order()).toEqual(["1", "2", "3"]);

    await lift();
    await moveDown();
    await userEvent.keyboard(" ");
    await vi.waitFor(() => expect(order()).toEqual(["2", "1", "3"]));
});
