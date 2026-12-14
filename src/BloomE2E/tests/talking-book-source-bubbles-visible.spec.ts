// Source bubbles stay in view while the Talking Book tool is open. Automates the manual test
// "Source Bubbles Stay Visible" (Test Case ID 515).
//
// The case has the tester make a book from "The Moon and the Cap" in the Sample Shells that Bloom
// installs, open its page 1, see the text box's source bubble, open the toolbox (whose first tool
// is Talking Book), and see that the tool highlights the text while the source bubble still shows
// at the top right of the text box; then go to page 5 and see the same there. Before BL-8073 was
// fixed, the Talking Book tool hid every source bubble on the page while it was open.
//
// The collection's only language is English, which the shell has, so each page's text box shows
// the shell's English, the Talking Book tool has a sentence to highlight, and the source bubble
// offers the shell's other languages, French among them.
//
// "Shows" means more than the bubble's element being visible. Bloom puts the bubble beside the text
// box, past the page's right edge, so in a narrow Edit tab (the nightly runner's, once the toolbox
// takes its share) part of it lies beyond the edge of the page frame, and a person scrolls right to
// see it. The test scrolls to the bubble as they would, then checks that the whole bubble is inside
// the part of the page that the Edit tab shows beside the toolbox, and hit-tests the bubble's
// middle, inside the page and in the Edit tab around it, so a bubble under the toolbox, or under
// anything else, fails.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getContentPages,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import type { IRect } from "../helpers/geometry";
import { selectPage } from "../helpers/pageThumbnails";
import {
    scrollSourceBubbleIntoView,
    waitForSourceBubbleSetup,
} from "../helpers/sourceBubbles";
import {
    getCurrentAudioSegmentText,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "talking-book-source-bubbles-visible",
        languages: ["en"],
    },
});

const kShell = "The Moon and the Cap";

/** The text box of each of the shell's content pages; each page has one, below its picture. */
const kGroup = ".bloom-translationGroup.bloom-trailingElement";

/** What the test reads about the source bubble of the page's text box. */
interface IBubbleState {
    /** The bubble element exists and its style lets it show (display, visibility, opacity, size). */
    styledToShow: boolean;
    /** A hit test at the bubble's middle, inside the page, lands on the bubble. */
    onTopInPage: boolean;
    /** The whole bubble is inside the page frame's viewport (which the toolbox does not cover), as it stands scrolled now. */
    insideFrameViewport: boolean;
    /** A hit test at the bubble's middle, in the Edit tab's own document, lands on the page frame. */
    onTopInEditTab: boolean;
    /** The languages the bubble offers, sorted. */
    languages: string[];
    /** The bubble's box, in the page frame's coordinates. */
    bubble: IRect;
    /** The text box's box (its English editable), in the page frame's coordinates. */
    textBox: IRect;
    /** The text of the text box's English editable. */
    textBoxText: string;
}

/** The source bubble of the page's text box, as a person would see it, without clicking anything. */
async function readBubble(page: Page): Promise<IBubbleState> {
    const frame = editablePageFrame(page);
    const inPage = await frame.evaluate((groupSelector) => {
        const toRect = (r: DOMRect) => ({
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        });
        const group = document.querySelector(groupSelector);
        const editable = group?.querySelector(
            '.bloom-editable[lang="en"]',
        ) as HTMLElement | null;
        const bubbleId = group?.getAttribute("aria-describedby");
        const bubble = bubbleId ? document.getElementById(bubbleId) : null;
        if (!group || !editable || !bubble) return undefined;
        const r = bubble.getBoundingClientRect();
        const style = getComputedStyle(bubble);
        const middle = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        const hit = document.elementFromPoint(middle.x, middle.y);
        return {
            styledToShow:
                style.display !== "none" &&
                style.visibility === "visible" &&
                Number(style.opacity) > 0.9 &&
                r.width > 0 &&
                r.height > 0,
            onTopInPage: !!hit && bubble.contains(hit),
            insideFrameViewport:
                r.left >= 0 &&
                r.top >= 0 &&
                r.right <= window.innerWidth &&
                r.bottom <= window.innerHeight,
            middle,
            languages: [...bubble.querySelectorAll(".source-text[lang]")]
                .map((s) => s.getAttribute("lang") ?? "")
                .sort(),
            bubble: toRect(r),
            textBox: toRect(editable.getBoundingClientRect()),
            textBoxText: (editable.textContent ?? "").trim(),
        };
    }, kGroup);
    if (!inPage)
        throw new Error(
            "The page's text box has no source bubble element at all.",
        );
    const frameElement = await frame.frameElement();
    const onTopInEditTab = await frameElement.evaluate((node, middle) => {
        const iframe = node as HTMLIFrameElement;
        const box = iframe.getBoundingClientRect();
        const hit = iframe.ownerDocument.elementFromPoint(
            box.x + middle.x,
            box.y + middle.y,
        );
        return hit === iframe;
    }, inPage.middle);
    const { middle: _middle, ...rest } = inPage;
    return { ...rest, onTopInEditTab };
}

/**
 * Check that the page's text box shows its source bubble at the box's top right, on top of
 * everything and in view, offering the shell's French but not the English that the box shows.
 */
async function expectBubbleInView(page: Page, when: string): Promise<void> {
    // qTip shows a bubble with a fade after its text box gets the focus, so wait for it to finish
    // showing. A bubble that a tool hides stays hidden, and this wait then fails.
    let state = await readBubble(page);
    await expect
        .poll(
            async () => {
                state = await readBubble(page);
                return state.styledToShow;
            },
            { timeout: slowed(15000) },
        )
        .toBe(true)
        .catch(() => undefined);
    expect(
        state.styledToShow,
        `${when}: the text box's source bubble is hidden.`,
    ).toBe(true);
    await scrollSourceBubbleIntoView(page, kGroup);
    state = await readBubble(page);
    expect(
        state.onTopInPage,
        `${when}: something on the page covers the middle of the source bubble.`,
    ).toBe(true);
    expect(
        state.insideFrameViewport,
        `${when}: even after scrolling to it, part of the source bubble is outside the part of the page that the Edit tab shows. Bubble ${JSON.stringify(state.bubble)}.`,
    ).toBe(true);
    expect(
        state.onTopInEditTab,
        `${when}: something in the Edit tab (such as the toolbox) covers the middle of the source bubble.`,
    ).toBe(true);
    expect(
        state.languages,
        `${when}: the source bubble should offer the shell's French.`,
    ).toContain("fr");
    expect(
        state.languages,
        `${when}: the source bubble should not offer English, which the text box itself shows.`,
    ).not.toContain("en");
    // At the top right of the text box: the bubble sits in the right half of the box, and starts
    // above the box's middle.
    const bubbleMiddleX = state.bubble.x + state.bubble.width / 2;
    expect(
        bubbleMiddleX,
        `${when}: the source bubble is not at the right of the text box. Bubble ${JSON.stringify(state.bubble)}, text box ${JSON.stringify(state.textBox)}.`,
    ).toBeGreaterThan(state.textBox.x + state.textBox.width / 2);
    expect(
        state.bubble.y,
        `${when}: the source bubble is not at the top of the text box. Bubble ${JSON.stringify(state.bubble)}, text box ${JSON.stringify(state.textBox)}.`,
    ).toBeLessThan(state.textBox.y + state.textBox.height / 2);
}

/** Check that the Talking Book tool highlights a sentence of the page's text box. */
async function expectTextBoxHighlighted(
    page: Page,
    when: string,
): Promise<void> {
    const highlighted = await getCurrentAudioSegmentText(page);
    const { textBoxText } = await readBubble(page);
    expect(
        textBoxText,
        `${when}: the Talking Book tool highlights "${highlighted}", which is not in the text box.`,
    ).toContain(highlighted);
}

test("the source bubble stays in view at the top right of the text box while the Talking Book tool is open [Test Case ID 515]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;

    const contentPages = await step(
        `Make a book from "${kShell}"`,
        async () => {
            await makeBookFromSourceBook(page, "Sample Shells", kShell);
            return getContentPages(page);
        },
    );
    expect(
        contentPages?.length ?? 0,
        `test setup: a book made from "${kShell}" should have at least 5 content pages`,
    ).toBeGreaterThanOrEqual(5);
    const [page1, , , , page5] = contentPages!;

    await step(
        "Page 1 shows the text box's source bubble at its top right",
        async () => {
            await selectPage(page, page1.id);
            await waitForSourceBubbleSetup(page, kGroup);
            await expectBubbleInView(page, "Page 1, before the toolbox opens");
        },
    );

    await step(
        "With the Talking Book tool open, page 1's text is highlighted and its source bubble still shows",
        async () => {
            await openToolboxWithTalkingBook(page);
            await expectTextBoxHighlighted(page, "Page 1, Talking Book open");
            await expectBubbleInView(page, "Page 1, Talking Book open");
        },
    );

    await step(
        "On page 5, the text is highlighted and its source bubble shows",
        async () => {
            await selectPage(page, page5.id);
            await waitForSourceBubbleSetup(page, kGroup);
            await expectTextBoxHighlighted(page, "Page 5, Talking Book open");
            await expectBubbleInView(page, "Page 5, Talking Book open");
        },
    );
});
