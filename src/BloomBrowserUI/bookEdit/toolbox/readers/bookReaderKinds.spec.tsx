import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Whether a reader tool's panel shows the book as a reader comes from the toolbox's copy of what
// the server said when the toolbox loaded (bookReaderKinds.ts), never from the page being edited,
// whose frame holds a document without the book's classes while a page loads (BL-17436,
// BL-17112). Only the switch changes that copy, and the page is written from it.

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
// the panel shows and what reaches the page and the server.
vi.mock("../toolbox", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    applyToolboxStateToUpdatedPage: vi.fn(),
}));

import { getTheOneReaderToolsModel, MarkupType } from "./readerToolsModel";
import ReadersSynphonyWrapper from "./ReadersSynphonyWrapper";
import { DecodableReaderTool } from "./decodableReader/decodableReaderTool";
import { LeveledReaderTool } from "./leveledReader/leveledReaderTool";
import { initializeBookReaderKinds, setBookIsReader } from "./bookReaderKinds";

/** Settings with three stages and three levels, so that either tool has something to show. */
function makeSynphony(): ReadersSynphonyWrapper {
    const settings: any = {
        letters: "a b c d e f g h i j k l m n o p q r s t u v w x y z",
        moreWords: "cat sat bob fig",
        stages: [
            { letters: "a c t", sightWords: "the" },
            { letters: "s b o", sightWords: "" },
            { letters: "f i g", sightWords: "" },
        ],
        levels: [1, 2, 3].map(() => ({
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
        isForLeveled: false,
        makeTool: () => new DecodableReaderTool(),
        bodyClass: "decodable-reader",
        switchTestId: "decodable-reader-switch",
        setUpButtonTestId: "set-up-stages-button",
        apiName: "toolbox/decodable",
        markupType: MarkupType.Decodable,
        // The stage is 3 and the level 2 (see beforeEach); the page shows the stage when the
        // book is decodable.
        numberAttribute: "data-decodablestage",
        number: "3",
    },
    {
        name: "Leveled Reader",
        isForLeveled: true,
        makeTool: () => new LeveledReaderTool(),
        bodyClass: "leveled-reader",
        switchTestId: "leveled-reader-switch",
        setUpButtonTestId: "set-up-levels-button",
        apiName: "toolbox/leveled",
        markupType: MarkupType.Leveled,
        numberAttribute: "data-leveledreaderlevel",
        number: "2",
    },
];

let container: HTMLDivElement;
let root: Root;
let pageIframe: HTMLIFrameElement | undefined;

function pageBody(): HTMLElement {
    return pageIframe!.contentWindow!.document.body;
}

/**
 * Make the frame that holds the page being edited; getPageIframeBody() finds it by its id in the
 * parent window, which in these tests is this window. With a src, the frame is loading that page
 * and has no page in it yet.
 */
function makePageFrame(src?: string): void {
    pageIframe = document.createElement("iframe");
    pageIframe.id = "page";
    if (src) pageIframe.setAttribute("src", src);
    document.body.appendChild(pageIframe);
}

/**
 * Put a Bloom page into the page frame's document, as its load does, with these classes and
 * attributes on its body and the field the xmatter shows the level or stage in.
 */
function pageArrives(bodyClasses: string, bodyAttributes = ""): void {
    const pageDocument = pageIframe!.contentWindow!.document;
    pageDocument.open();
    pageDocument.write(
        `<html><body class="${bodyClasses}" ${bodyAttributes}><div class="bloom-page">` +
            `<div data-book="levelOrStageNumber"></div></div></body></html>`,
    );
    pageDocument.close();
}

function levelOrStageField(): Element {
    return pageBody().querySelector('[data-book="levelOrStageNumber"]')!;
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

/** Let the promise chain that sends the switch's POSTs move on. */
async function flushPromises(): Promise<void> {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

describe.each(kTools)("the $name panel", (t) => {
    const expectShown = (shown: boolean, when: string) => {
        expect(switchInput(t.switchTestId).checked, `the switch ${when}`).toBe(
            shown,
        );
        expect(isShowing(t.setUpButtonTestId), `the controls ${when}`).toBe(
            shown,
        );
    };
    const bookIs = (isReader: boolean) =>
        initializeBookReaderKinds({
            leveled: t.isForLeveled && isReader,
            decodable: !t.isForLeveled && isReader,
        });

    beforeEach(() => {
        postBoolean.mockReset();
        postBoolean.mockResolvedValue(undefined);
        const model = getTheOneReaderToolsModel();
        model.clearForTest();
        model.setSynphony(makeSynphony());
        model.levelNumber = 2;
        model.stageNumber = 3;

        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        pageIframe?.remove();
        pageIframe = undefined;
    });

    it("shows a reader book as one before any page has loaded", () => {
        bookIs(true);
        expect(
            document.getElementById("page"),
            "test setup: there is no page frame",
        ).toBeNull();

        act(() => root.render(t.makeTool().renderPanel()));

        expectShown(true, "with no page frame");
    });

    it("keeps showing the book as a reader while a page loads, whatever the frame holds (BL-17112)", () => {
        // A request that the tool made comes back, and the panel renders.
        const requestComesBack = () =>
            act(() => getTheOneReaderToolsModel().updateControlContents());
        bookIs(true);
        makePageFrame();
        pageArrives(t.bodyClass);
        act(() => root.render(t.makeTool().renderPanel()));
        expectShown(true, "on a page of a reader book (test setup)");

        // Bloom loads the next page into the same frame. Until the new document has the page,
        // the frame holds a document with no body yet.
        pageIframe!.setAttribute("src", "page-2.htm");
        expect(
            pageIframe!.contentWindow!.document.body,
            "test setup: the frame is between documents",
        ).toBeNull();
        requestComesBack();
        expectShown(true, "while a page loads into the same frame");

        // A page without the class does not turn the book off either.
        pageArrives("");
        requestComesBack();
        expectShown(true, "on a page that lacks the class");
    });

    it("turns the book on from the switch: panel, page and server", async () => {
        bookIs(false);
        makePageFrame();
        pageArrives("");
        act(() => root.render(t.makeTool().renderPanel()));
        expectShown(false, "before the click (test setup)");
        expect(levelOrStageField().textContent).toBe("");

        act(() => switchInput(t.switchTestId).click());

        expectShown(true, "after the click");
        expect(pageBody().classList.contains(t.bodyClass)).toBe(true);
        expect(pageBody().getAttribute(t.numberAttribute)).toBe(t.number);
        expect(levelOrStageField().textContent).toBe(t.number);
        await flushPromises();
        expect(postBoolean).toHaveBeenCalledTimes(1);
        expect(postBoolean).toHaveBeenCalledWith(t.apiName, true);
    });

    it("turns the book off from the switch: panel, page and server", async () => {
        bookIs(true);
        makePageFrame();
        pageArrives(t.bodyClass, `${t.numberAttribute}="${t.number}"`);
        act(() => root.render(t.makeTool().renderPanel()));
        expectShown(true, "before the click (test setup)");

        act(() => switchInput(t.switchTestId).click());

        expectShown(false, "after the click");
        expect(pageBody().classList.contains(t.bodyClass)).toBe(false);
        expect(pageBody().getAttribute(t.numberAttribute)).toBe("0");
        await flushPromises();
        expect(postBoolean).toHaveBeenCalledTimes(1);
        expect(postBoolean).toHaveBeenCalledWith(t.apiName, false);
    });

    it("sends a second flip's POST only after the first one's has come back", async () => {
        bookIs(false);
        act(() => root.render(t.makeTool().renderPanel()));
        let answerFirstPost: () => void = () => {
            throw new Error("test setup: the first POST was not sent");
        };
        postBoolean.mockImplementationOnce(
            () => new Promise<void>((resolve) => (answerFirstPost = resolve)),
        );

        act(() => switchInput(t.switchTestId).click());
        act(() => switchInput(t.switchTestId).click());
        await flushPromises();

        expectShown(false, "after two clicks");
        expect(postBoolean.mock.calls).toEqual([[t.apiName, true]]);

        answerFirstPost();
        await flushPromises();

        expect(postBoolean.mock.calls).toEqual([
            [t.apiName, true],
            [t.apiName, false],
        ]);
    });

    it("gives the switch's change to a page that arrives without it", () => {
        bookIs(false);
        act(() => root.render(t.makeTool().renderPanel()));
        act(() => switchInput(t.switchTestId).click());

        // The server built this page before it heard about the click.
        makePageFrame();
        pageArrives("");
        act(() => t.makeTool().newPageReady());

        expect(pageBody().classList.contains(t.bodyClass)).toBe(true);
        expect(pageBody().getAttribute(t.numberAttribute)).toBe(t.number);
        expect(levelOrStageField().textContent).toBe(t.number);
    });

    it("leaves a page that agrees with the book untouched", async () => {
        bookIs(true);
        makePageFrame();
        pageArrives(
            t.bodyClass,
            `data-leveledreaderlevel="${t.isForLeveled ? 2 : 0}" data-decodablestage="${t.isForLeveled ? 0 : 3}"`,
        );
        levelOrStageField().textContent = t.number;
        const changes: MutationRecord[] = [];
        const observer = new MutationObserver((records) =>
            changes.push(...records),
        );
        observer.observe(pageBody(), { attributes: true });
        observer.observe(levelOrStageField(), {
            childList: true,
            characterData: true,
            subtree: true,
        });

        act(() => t.makeTool().newPageReady());
        await flushPromises();
        changes.push(...observer.takeRecords());
        observer.disconnect();

        expect(changes).toEqual([]);
    });

    it.each([true, false])(
        "marks up the page for the book's kind when a page is ready (reader: %s)",
        (isReader) => {
            bookIs(isReader);
            makePageFrame();
            pageArrives(isReader ? t.bodyClass : "");

            act(() => t.makeTool().newPageReady());

            expect(getTheOneReaderToolsModel().currentMarkupType).toBe(
                isReader ? t.markupType : MarkupType.None,
            );
        },
    );
});

describe("the level and stage on the page being edited", () => {
    beforeEach(() => {
        const model = getTheOneReaderToolsModel();
        model.clearForTest();
        model.setSynphony(makeSynphony());
        makePageFrame();
    });

    afterEach(() => {
        pageIframe?.remove();
        pageIframe = undefined;
    });

    it("follow the level the user picks, so a branding can draw it (BL-16775)", () => {
        initializeBookReaderKinds({ leveled: true, decodable: false });
        pageArrives(
            "leveled-reader",
            'data-leveledreaderlevel="1" data-decodablestage="0"',
        );
        levelOrStageField().textContent = "1";

        getTheOneReaderToolsModel().setLevelNumber(3, true);

        expect(pageBody().getAttribute("data-leveledreaderlevel")).toBe("3");
        expect(pageBody().getAttribute("data-decodablestage")).toBe("0");
        expect(levelOrStageField().textContent).toBe("3");
    });

    it("show the stage in the xmatter when the book is both kinds of reader, and the level once it is only leveled", () => {
        initializeBookReaderKinds({ leveled: true, decodable: true });
        pageArrives("leveled-reader decodable-reader");
        const model = getTheOneReaderToolsModel();
        model.levelNumber = 2;
        model.setStageNumber(3);

        expect(pageBody().getAttribute("data-leveledreaderlevel")).toBe("2");
        expect(pageBody().getAttribute("data-decodablestage")).toBe("3");
        expect(levelOrStageField().textContent).toBe("3");

        // The switch turns the Decodable Reader off; the page falls back to the level.
        setBookIsReader(false, false, model.levelNumber, model.stageNumber);

        expect(pageBody().classList.contains("decodable-reader")).toBe(false);
        expect(pageBody().getAttribute("data-decodablestage")).toBe("0");
        expect(levelOrStageField().textContent).toBe("2");
    });
});

describe("the toolbox's copy of what the book is", () => {
    it("refuses to answer before the toolbox has heard from the server", async () => {
        vi.resetModules();
        const fresh = await import("./bookReaderKinds");
        expect(() => fresh.isBookAReader(true)).toThrow(/before the toolbox/);
    });
});
