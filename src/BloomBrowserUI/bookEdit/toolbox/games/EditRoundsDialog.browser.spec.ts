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
vi.mock("../../workspaceRoot", () => ({ ShowEditViewDialog: () => {} }));

import { EditRoundsDialog } from "./EditRoundsDialog";
import { RoundsColumn } from "./gameRounds";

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

let page: HTMLElement;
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
    page = document.createElement("div");
    page.setAttribute(
        "data-game-tasks",
        JSON.stringify([1, 2, 3].map((count) => ({ values: { count } }))),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    root.render(
        React.createElement(EditRoundsDialog, {
            page,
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
    await userEvent.click(find("dialog-ok")[0]);
    expect(JSON.parse(page.getAttribute("data-game-tasks")!)).toEqual(
        [2, 3, 1].map((count) => ({ values: { count } })),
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
    // The row under the lifted one makes room.
    const moveDown = async () => {
        await userEvent.keyboard("{ArrowDown}");
        await vi.waitFor(() =>
            expect(find("round")[1].style.transform).toMatch(/-\d/),
        );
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
