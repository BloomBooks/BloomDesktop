import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";

// Which games the author can ask the Assistant to change.

const mocks = vi.hoisted(() => ({
    hasAssistant: true,
    started: [] as string[],
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getAsync: async () => ({
        data: {
            games: { g: { name: "Counting", settings: {} } },
            pages: [],
        },
    }),
}));
vi.mock("../../../utils/WebSocketManager", () => ({
    default: { addListener: () => {} },
}));
vi.mock("../../../react_components/featureStatus", async (original) => ({
    ...(await original<object>()),
    useGetFeatureStatus: () => ({ visible: mocks.hasAssistant }),
}));
vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getWorkspaceBundleExports: () => ({
        startMessageToAi: (words: string) => mocks.started.push(words),
    }),
}));

import { WholeGameSettings } from "./WholeGameSettings";

let root: Root;
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    mocks.started = [];
});

const show = async (attributes: string, hasAssistant = true) => {
    mocks.hasAssistant = hasAssistant;
    document.body.innerHTML = `<div class="bloom-page" id="p" ${attributes}></div><div id="tool"></div>`;
    root = createRoot(document.getElementById("tool")!);
    await act(async () =>
        root.render(
            <WholeGameSettings
                page={document.getElementById("p")!}
                themeChooser={null}
                selectionSettings={undefined}
            />,
        ),
    );
    return document.querySelector<HTMLElement>(
        '[data-testid="change-game-with-assistant"]',
    );
};

test("a game without a script can be changed with the Assistant, too", async () => {
    const button = await show('data-game="g" data-activity="multiple-choice"');
    act(() => button!.click());
    expect(mocks.started).toHaveLength(1);
});

test.each([
    ["a page in no game", "", true],
    ["an author without the Assistant", 'data-game="g"', false],
])("%s does not have the button", async (_, attributes, hasAssistant) => {
    expect(await show(attributes, hasAssistant)).toBeNull();
});
