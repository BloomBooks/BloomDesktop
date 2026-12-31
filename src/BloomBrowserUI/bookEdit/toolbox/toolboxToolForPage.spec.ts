import { beforeEach, expect, it, vi } from "vitest";

// Which pages have the Game Tool in the list of tools, and on which of them it opens by itself.

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    get: vi.fn(),
    postString: vi.fn(),
}));

import { getTheOneToolbox, ITool, ToolBox } from "./toolbox";
import {
    getToolboxUiState,
    offerTool,
    setExpandedTool,
    withdrawTool,
} from "./toolboxState";
import { kGameToolId, kTalkingBookToolId } from "./toolIds";

let answers: ((canBe: boolean) => void)[];
ToolBox.registerTool({
    id: () => kTalkingBookToolId,
    requiresToolId: () => false,
} as ITool);
ToolBox.registerTool({
    id: () => kGameToolId,
    requiresToolId: () => true,
    canBeOfferedOn: () =>
        new Promise<boolean>((resolve) => answers.push(resolve)),
} as ITool);

const toolbox = getTheOneToolbox();
const showPage = (id: string, toolId?: string) => {
    const page = document.createElement("div");
    page.id = id;
    if (toolId) page.setAttribute("data-tool-id", toolId);
    toolbox.adjustToolListForPage(page);
};
const isOffered = () =>
    getToolboxUiState().offeredToolIds.includes(kGameToolId);
const getExpanded = () => getToolboxUiState().expandedToolId;
const answer = async (canBe: boolean, which = answers.length - 1) => {
    answers[which](canBe);
    await Promise.resolve();
};

beforeEach(() => {
    answers = [];
    (toolbox as unknown as { builtToolbox: boolean }).builtToolbox = true;
    vi.spyOn(toolbox, "toolboxIsShowing").mockReturnValue(true);
    withdrawTool(kGameToolId);
    offerTool(kTalkingBookToolId);
    setExpandedTool(kTalkingBookToolId);
});

it.each([true, false])(
    "a page that does not ask for the tool has it in the list if it can be used there (%s), closed",
    async (canBe) => {
        showPage("game page", kGameToolId);
        expect(getExpanded()).toBe(kGameToolId);

        showPage("story page " + canBe);
        expect(getExpanded()).toBe(kTalkingBookToolId);
        await answer(canBe);
        expect(isOffered()).toBe(canBe);
        expect(getExpanded()).toBe(kTalkingBookToolId);
    },
);

it("the tool stays open when the page loads again", async () => {
    showPage("explanation");
    await answer(true);
    setExpandedTool(kGameToolId);

    showPage("explanation");
    expect(getExpanded()).toBe(kGameToolId);
    await answer(true);
    expect(getExpanded()).toBe(kGameToolId);
});

it("an answer about a page that has gone does not count", async () => {
    showPage("first");
    showPage("second");
    await answer(true, 0);
    expect(isOffered()).toBe(false);
});
