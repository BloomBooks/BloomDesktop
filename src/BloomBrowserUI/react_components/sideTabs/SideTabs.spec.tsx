import { act } from "react";
import * as ReactDOM from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DefaultSelectedBookInfo } from "../../app/selectedBook";
import * as selectedBook from "../../app/selectedBook";
import { EditTabPane } from "../../app/EditTabPane";
import {
    setEditingDisabled,
    setToolboxEnabled,
    toolboxIsShowing,
} from "../../bookEdit/workspaceRoot";
import * as bloomApi from "../../utils/bloomApi";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { AiChatSidebar } from "../aiChat/AiChatSidebar";
import { setAiChatOpen } from "../aiChat/aiChatOpen";
import * as featureStatus from "../featureStatus";
import { SideTabs } from "./SideTabs";

let root: ReactDOM.Root | undefined;

afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    removeTestRoot();
    setAiChatOpen(false);
    setToolboxEnabled(true);
    setEditingDisabled(false);
    vi.restoreAllMocks();
});

// Shows the tabs beside their panels, as App does.
function show(situation: {
    isEditTab: boolean;
    assistant: boolean;
    toolboxIsShowing?: boolean;
    lockedByAi?: boolean;
}) {
    vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
        visible: situation.assistant,
        enabled: true,
    } as featureStatus.FeatureStatus);
    vi.spyOn(selectedBook, "useMonitorBookSelection").mockReturnValue({
        ...DefaultSelectedBookInfo,
        lockedByAi: !!situation.lockedByAi,
    });
    vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
        if (url === "editView/frameSources")
            callback({
                data: {
                    pageListSrc: "about:blank",
                    pageSrc: "about:blank",
                    toolboxSrc: "about:blank",
                    pageViewSettings: "",
                    toolboxIsShowing: !!situation.toolboxIsShowing,
                },
            } as never);
        if (url === "aiChat/conversation")
            callback({
                data: { inTeamCollection: true, messages: [], readiness: {} },
            } as never);
    });
    const post = vi
        .spyOn(bloomApi, "post")
        .mockImplementation(() => undefined as never);
    root = ReactDOM.createRoot(getTestRoot());
    act(() =>
        root!.render(
            <>
                {situation.isEditTab && <EditTabPane active={true} />}
                <AiChatSidebar />
                <SideTabs isEditTab={situation.isEditTab} />
            </>,
        ),
    );
    const find = <T extends HTMLElement>(selector: string) =>
        getTestRoot().querySelector<T>(selector);
    const tab = (id: string) =>
        find<HTMLButtonElement>(`[data-testid="${id}-tab"]`);
    return {
        find,
        tab,
        post,
        click: (id: string) => act(() => tab(id)!.click()),
        isOpen: (id: string) => tab(id)!.getAttribute("aria-expanded"),
        // The code in the toolbox's own frame reads this check box and listens to it.
        toolboxCheckBox: () => find<HTMLInputElement>("#pure-toggle-right")!,
        closeToolbox: () =>
            act(() => find('label[for="pure-toggle-right"]')!.click()),
    };
}

describe("SideTabs", () => {
    it.each([
        { isEditTab: true, assistant: true, tabs: ["tools", "assistant"] },
        { isEditTab: true, assistant: false, tabs: ["tools"] },
        { isEditTab: false, assistant: true, tabs: ["assistant"] },
        { isEditTab: false, assistant: false, tabs: [] },
    ])(
        "offers $tabs when isEditTab is $isEditTab and the Assistant is turned on: $assistant",
        (situation) => {
            const { find, tab } = show(situation);
            expect(["tools", "assistant"].filter(tab)).toEqual(situation.tabs);
            expect(!!find('[data-testid="side-tabs"]')).toBe(
                situation.tabs.length > 0,
            );
        },
    );

    it("opens and closes only the panel of the tab that is clicked", () => {
        const { click, isOpen, find, post, toolboxCheckBox } = show({
            isEditTab: true,
            assistant: true,
        });
        const heardByToolbox: boolean[] = [];
        toolboxCheckBox().addEventListener("change", (event) =>
            heardByToolbox.push((event.target as HTMLInputElement).checked),
        );
        expect([isOpen("tools"), isOpen("assistant")]).toEqual([
            "false",
            "false",
        ]);

        click("tools");
        expect([isOpen("tools"), isOpen("assistant")]).toEqual([
            "true",
            "false",
        ]);
        expect(toolboxCheckBox().checked).toBe(true);
        expect(heardByToolbox).toEqual([true]);

        click("assistant");
        expect([isOpen("tools"), isOpen("assistant")]).toEqual([
            "true",
            "true",
        ]);
        expect(find('[data-testid="ai-chat-sidebar"]')).not.toBeNull();
        expect(heardByToolbox).toEqual([true]);
        expect(post.mock.calls).toEqual([["aiChat/opened"]]);

        click("tools");
        expect([isOpen("tools"), isOpen("assistant")]).toEqual([
            "false",
            "true",
        ]);
        expect(heardByToolbox).toEqual([true, false]);

        click("assistant");
        expect(isOpen("assistant")).toBe("false");
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("follows the toolbox when anything else opens or closes it", () => {
        const { isOpen, closeToolbox, toolboxCheckBox } = show({
            isEditTab: true,
            assistant: false,
            toolboxIsShowing: true,
        });
        expect(isOpen("tools")).toBe("true");
        closeToolbox();
        expect(isOpen("tools")).toBe("false");
        // As toggleToolbox in toolbox.ts does.
        act(() => toolboxCheckBox().click());
        expect(isOpen("tools")).toBe("true");
        expect(toolboxIsShowing()).toBe(true);
    });

    it("does not offer Tools while Bloom has the toolbox hidden in Change Layout mode, but keeps its place", () => {
        const { tab, isOpen } = show({
            isEditTab: true,
            assistant: true,
            toolboxIsShowing: true,
        });
        act(() => setToolboxEnabled(false));
        expect(tab("tools")!.disabled).toBe(true);
        expect(isOpen("tools")).toBe("false");
        expect(tab("assistant")!.disabled).toBe(false);
        act(() => setToolboxEnabled(true));
        expect(tab("tools")!.disabled).toBe(false);
    });

    it("does not offer Tools while a game is played, and leaves the toolbox as it is", () => {
        const { tab, isOpen } = show({
            isEditTab: true,
            assistant: true,
            toolboxIsShowing: true,
        });
        act(() => setEditingDisabled(true));
        expect(tab("tools")!.disabled).toBe(true);
        expect(isOpen("tools")).toBe("true");
    });

    it("does not offer Tools while an AI is changing the book", () => {
        const { tab } = show({
            isEditTab: true,
            assistant: true,
            lockedByAi: true,
        });
        expect(tab("tools")!.disabled).toBe(true);
        expect(tab("assistant")!.disabled).toBe(false);
    });
});
