import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Whether a reader tool's panel shows the book as a reader comes from the page being edited:
// its body carries "decodable-reader" or "leveled-reader". The toolbox mounts the panel when
// the Edit tab opens, which can be before that page has loaded, so the panel has to follow the
// page when the page arrives, not only read it once when it mounts (BL-17436).

const postBoolean = vi.hoisted(() => vi.fn());

vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    get: vi.fn(),
    post: vi.fn(),
    postString: vi.fn(),
    postBoolean: postBoolean,
}));

vi.mock("./readerTools", () => ({
    beginInitializeLeveledReaderTool: vi.fn(() => Promise.resolve()),
    beginInitializeDecodableReaderTool: vi.fn(() => Promise.resolve()),
}));

// Clicking the switch asks the toolbox to redo the page's markup; these tests are about what
// the panel shows.
vi.mock("../toolbox", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    applyToolboxStateToUpdatedPage: vi.fn(),
}));

import { getTheOneReaderToolsModel } from "./readerToolsModel";
import ReadersSynphonyWrapper from "./ReadersSynphonyWrapper";
import { DecodableReaderTool } from "./decodableReader/decodableReaderTool";
import { LeveledReaderTool } from "./leveledReader/leveledReaderTool";

/** Settings with two stages and two levels, so that either tool has something to show. */
function makeSynphony(): ReadersSynphonyWrapper {
    const settings: any = {
        letters: "a b c d e f g h i j k l m n o p q r s t u v w x y z",
        moreWords: "cat sat bob fig",
        stages: [
            { letters: "a c t", sightWords: "the" },
            { letters: "s b o", sightWords: "" },
        ],
        levels: [1, 2].map(() => ({
            maxWordsPerSentence: 5,
            maxWordsPerPage: 10,
            maxWordsPerBook: 100,
            maxUniqueWordsPerBook: "",
            thingsToRemember: [""],
        })),
    };
    const synphony = new ReadersSynphonyWrapper();
    synphony.loadSettings(settings);
    return synphony;
}

const kTools = [
    {
        name: "Decodable Reader",
        makeTool: () => new DecodableReaderTool(),
        bodyClass: "decodable-reader",
        switchTestId: "decodable-reader-switch",
        setUpButtonTestId: "set-up-stages-button",
        apiName: "toolbox/decodable",
    },
    {
        name: "Leveled Reader",
        makeTool: () => new LeveledReaderTool(),
        bodyClass: "leveled-reader",
        switchTestId: "leveled-reader-switch",
        setUpButtonTestId: "set-up-levels-button",
        apiName: "toolbox/leveled",
    },
];

let container: HTMLDivElement;
let root: Root;
let pageIframe: HTMLIFrameElement;

function pageBody(): HTMLElement {
    return pageIframe.contentWindow!.document.body;
}

function switchInput(testId: string): HTMLInputElement {
    const input = container.querySelector<HTMLInputElement>(
        `[data-testid="${testId}"] input`,
    );
    if (!input) throw new Error(`The switch ${testId} is not showing.`);
    return input;
}

function isShowing(testId: string): boolean {
    return !!container.querySelector(`[data-testid="${testId}"]`);
}

describe.each(kTools)("the $name panel", (t) => {
    beforeEach(() => {
        postBoolean.mockClear();
        const model = getTheOneReaderToolsModel();
        model.clearForTest();
        model.setSynphony(makeSynphony());

        // The page being edited; getPageIframeBody() finds it by its id in the parent
        // window, which in these tests is this window.
        pageIframe = document.createElement("iframe");
        pageIframe.id = "page";
        document.body.appendChild(pageIframe);

        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        pageIframe.remove();
    });

    it("shows the book as a reader when the page arrives after the panel mounted", () => {
        // The toolbox mounts the panel while the page has not yet got the book's classes.
        expect(pageBody().classList.contains(t.bodyClass)).toBe(false);
        act(() => root.render(t.makeTool().renderPanel()));
        expect(switchInput(t.switchTestId).checked).toBe(false);
        expect(isShowing(t.setUpButtonTestId)).toBe(false);

        // The page of a book that is a reader arrives, and the toolbox says so.
        pageBody().classList.add(t.bodyClass);
        act(() => t.makeTool().newPageReady());

        expect(switchInput(t.switchTestId).checked).toBe(true);
        expect(isShowing(t.setUpButtonTestId)).toBe(true);
    });

    it("hides its controls and turns the book off when the user turns the switch off", () => {
        pageBody().classList.add(t.bodyClass);
        act(() => root.render(t.makeTool().renderPanel()));
        // sanity check: a reader book starts with its controls showing
        expect(switchInput(t.switchTestId).checked).toBe(true);
        expect(isShowing(t.setUpButtonTestId)).toBe(true);

        act(() => switchInput(t.switchTestId).click());

        expect(switchInput(t.switchTestId).checked).toBe(false);
        expect(isShowing(t.setUpButtonTestId)).toBe(false);
        expect(pageBody().classList.contains(t.bodyClass)).toBe(false);
        expect(postBoolean).toHaveBeenCalledWith(t.apiName, false);
    });
});
