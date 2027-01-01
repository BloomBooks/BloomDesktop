import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { withScriptedGameChangesUndone } from "bloom-player";
import {
    preparePageForPlay,
    removePlayModeMarkupFromClone,
    takePageOutOfPlayMode,
} from "./gamePlayMode";

// In the browser project because jsdom does not support the touch-action style property, so there
// play mode cannot set it and this could not tell whether it is removed.

describe("play mode and touch-action", () => {
    it("does not save the touch-action that play mode puts on draggables", () => {
        document.body.innerHTML = "";
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        page.setAttribute("data-activity", "drag-letter-to-target");
        const draggable = document.createElement("div");
        draggable.setAttribute("data-draggable-id", "d1");
        draggable.style.left = "10px";
        draggable.style.top = "20px";
        page.appendChild(draggable);
        document.body.appendChild(page);

        preparePageForPlay(page, () => {});
        expect(
            draggable.style.getPropertyValue("touch-action"),
            "test setup: play mode sets touch-action",
        ).toBe("none");

        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);
        const saved = copy.querySelector<HTMLElement>("[data-draggable-id]")!;
        expect(saved.style.getPropertyValue("touch-action")).toBe("");
        expect(saved.style.left, "authored styles stay").toBe("10px");
        expect(
            draggable.style.getPropertyValue("touch-action"),
            "the live page goes on being played",
        ).toBe("none");

        takePageOutOfPlayMode(page);
        expect(draggable.style.getPropertyValue("touch-action")).toBe("");
    });
});

// In the browser project because the page's script is a real module, which jsdom cannot import.
describe("a page that a script plays", () => {
    // C# injects this in Bloom. Play asks it for the language of the texts.
    beforeEach(() => {
        vi.stubGlobal("GetSettings", () => ({ languageForNewTextBoxes: "en" }));
    });
    afterEach(() => vi.unstubAllGlobals());

    let frame: HTMLIFrameElement | undefined;
    afterEach(() => {
        frame?.remove();
        frame = undefined;
    });

    // Bloom finds the script beside the page's document, so the page is in a frame whose address is
    // in the folder of the script.
    async function makeScriptedPage(scriptName: string): Promise<HTMLElement> {
        frame = document.createElement("iframe");
        frame.src = "/bookEdit/toolbox/games/";
        const loaded = new Promise((resolve) =>
            frame!.addEventListener("load", resolve, { once: true }),
        );
        document.body.appendChild(frame);
        await loaded;
        const body = frame.contentDocument!.body;
        body.innerHTML = `<div><div class="bloom-page" id="beans-page" data-activity="drag-image-to-target"
            data-correct-sound="none" data-wrong-sound="none" data-game-script="${scriptName}">
            <p class="beans">as the author made it</p>
            <button class="check-button game-button"></button></div></div>`;
        return body.querySelector<HTMLElement>(".bloom-page")!;
    }
    const textOf = (page: Node) =>
        (page as HTMLElement).querySelector(".beans")!.textContent;
    // The page as Bloom saves it (getPageHtmlForSave in bloomEditing.ts).
    const savedCopyOf = (page: HTMLElement) =>
        withScriptedGameChangesUndone(page, () => {
            const copy = page.cloneNode(true) as HTMLElement;
            removePlayModeMarkupFromClone(copy);
            return copy;
        });

    it("plays, keeps the script's changes out of the saved page, and leaves none behind", async () => {
        const page = await makeScriptedPage("gamePlayMode.testScript.ts");
        const endPlay = vi.fn();
        preparePageForPlay(page, endPlay);
        await vi.waitFor(() =>
            expect(textOf(page)).toBe("changed by the script"),
        );

        expect(textOf(savedCopyOf(page))).toBe("as the author made it");
        expect(textOf(page), "the game goes on").toBe("changed by the script");

        page.querySelector<HTMLElement>(".check-button")!.click();
        await vi.waitFor(() =>
            expect(page.querySelector(".game-next-button")).not.toBeNull(),
        );
        page.querySelector<HTMLElement>(".game-next-button")!.click();
        expect(endPlay).toHaveBeenCalledTimes(1);

        takePageOutOfPlayMode(page);
        expect(textOf(page)).toBe("as the author made it");
        expect(page.querySelector(".game-next-button")).toBeNull();
    });

    // The copy that is saved is made once per play, so this needs a play that was not saved before.
    it("saves a finished page without the buttons that finishing added", async () => {
        const page = await makeScriptedPage("gamePlayMode.testScript.ts");
        preparePageForPlay(page, () => {});
        await vi.waitFor(() =>
            expect(textOf(page)).toBe("changed by the script"),
        );
        page.querySelector<HTMLElement>(".check-button")!.click();
        await vi.waitFor(() =>
            expect(page.querySelector(".game-next-button")).not.toBeNull(),
        );

        const saved = savedCopyOf(page);

        expect(saved.querySelector(".game-next-button")).toBeNull();
        expect(textOf(saved)).toBe("as the author made it");
        takePageOutOfPlayMode(page);
    });

    it("loads the script afresh for each play, so that an edited script runs", async () => {
        const page = await makeScriptedPage("gamePlayMode.testScript.ts");
        const counters = window as unknown as { gameScriptLoads?: number };
        const loadsBefore = counters.gameScriptLoads ?? 0;
        for (let play = 1; play <= 2; play++) {
            preparePageForPlay(page, () => {});
            await vi.waitFor(() =>
                expect(textOf(page)).toBe("changed by the script"),
            );
            expect(counters.gameScriptLoads).toBe(loadsBefore + play);
            takePageOutOfPlayMode(page);
        }
    });

    it("says why it cannot play a page whose script is missing, in a message that is never saved", async () => {
        const page = await makeScriptedPage("noSuchScript.js");
        preparePageForPlay(page, () => {});
        const refusal = () => page.querySelector(".game-script-refusal");
        await vi.waitFor(() =>
            expect(refusal()?.textContent).toContain("noSuchScript.js"),
        );
        // removeEditorChromeFromClone takes everything with this class out of what is saved.
        expect(refusal()!.classList.contains("bloom-ui")).toBe(true);

        takePageOutOfPlayMode(page);
        expect(refusal()).toBeNull();
        expect(textOf(page)).toBe("as the author made it");
    });
});
