import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import $ from "jquery";
import { configurePageEditingHandlers } from "./pageEditingMarkup";
import type { ToolBox, ITool } from "./toolbox";

// The markup pass records the caret through CKEditor, which jsdom cannot run. These stand-ins
// let the pass go ahead as it does for a box with an editor attached.
vi.mock("./markupSelectionPreservation", () => ({
    boxParticipatesInMarkup: () => true,
    saveSelectionForMarkup: () => ({ bookmarks: undefined }),
    restoreAndResaveSelectionForMarkup: () => ({ bookmarks: undefined }),
    restoreSelectionAfterMarkup: () => undefined,
}));

describe("the markup pass after an edit", () => {
    let pageFrame: HTMLIFrameElement;

    beforeEach(() => {
        vi.useFakeTimers();
        pageFrame = document.createElement("iframe");
        pageFrame.id = "page";
        document.body.appendChild(pageFrame);
    });

    afterEach(() => {
        vi.useRealTimers();
        pageFrame.remove();
    });

    // BL-17462: the pass runs half a second after the typing stops. A person who clicks into
    // another box within that half second must not leave the box they typed in without the
    // running tool's markup, so the tool is told which box was edited, not where the caret is
    // when the pass runs.
    it("tells the running tool which box was typed in, even when the caret has moved to another box", async () => {
        const pageDocument = pageFrame.contentDocument!;
        pageDocument.body.innerHTML =
            '<div class="bloom-editable" id="typedIn"><p>Bonjour.</p></div>' +
            '<div class="bloom-editable" id="clickedNext"><p>Hello.</p></div>';
        const typedIn = pageDocument.getElementById("typedIn")!;
        const clickedNext = pageDocument.getElementById("clickedNext")!;

        const boxesTheToolWasGiven: HTMLElement[] = [];
        const tool = {
            isUpdateMarkupAsync: () => true,
            updateMarkupAsync: async (editedBox: HTMLElement) => {
                boxesTheToolWasGiven.push(editedBox);
                return () => undefined;
            },
        } as unknown as ITool;
        const toolbox = { getRunningTool: () => tool } as unknown as ToolBox;
        configurePageEditingHandlers($([typedIn, clickedNext]), toolbox);

        const selection = pageFrame.contentWindow!.getSelection()!;
        selection.collapse(typedIn.querySelector("p")!.firstChild!, 3);
        $(typedIn).trigger($.Event("keyup", { keyCode: 65 }));
        // The person clicks in the other box before the pass runs.
        selection.collapse(clickedNext.querySelector("p")!.firstChild!, 2);

        await vi.advanceTimersByTimeAsync(600);

        expect(
            boxesTheToolWasGiven.map((box) => box.id),
            "The running tool should be asked to mark up the box that was typed in, once.",
        ).toEqual(["typedIn"]);
    });
});
