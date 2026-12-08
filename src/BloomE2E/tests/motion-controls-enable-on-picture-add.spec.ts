// The Motion tool's controls come on as soon as a picture goes into an empty picture box, with no
// need to leave the page and come back. Automates "BL-15320 - Motion controls enable on image add"
// (Test Case ID 714), which follows the steps of BL-15320: in 6.2 the controls stayed greyed out
// after the picture was added until the page was refreshed.
//
// The Motion tool greys out its controls while the page's first picture box holds only the
// placeholder (the "disabled" class on .ui-motionBody, which toolbox.less also makes ignore clicks).
// It watches the src of that box's picture and, when the placeholder gives way to a real picture,
// turns its controls on and draws its start and end rectangles on the picture
// (motionTool.tsx setupImageObserver, updateMotionRectanglesState). The test checks all three.
//
// While the Motion tool is open, Bloom will not select anything on the canvas
// (CanvasElementManager.setActiveElement, shouldHideToolsOverImages), so the ways of adding a picture
// that start by selecting the picture box (its Choose image and Paste image menu items, right-click
// Paste Image, the image toolbar) cannot be used then. A paste with nothing selected still goes to
// the page's first picture box when that holds only the placeholder
// (CanvasElementClipboard.pasteImageFromClipboard), and both of the case's paste commands that need
// no selection are covered: Ctrl+V, and the Edit tab's Paste button. Like the case, the test pastes
// on "Just an Image" pages. On a page that also has a text box, the click on the picture box leaves
// the keyboard focus in the text box while the Motion tool is open, so a paste goes into the text as
// an inline image (bloomEditing.ts pasteImpl).
//
// "No refresh needed" is checked two ways. A mark that the test leaves on the page's window before
// the paste shows that the page was not reloaded: a reload would make a new window without it. And
// the test counts the Motion tool's newPageReady calls on each page document, because that call
// sets the controls up afresh from the page, which is what a refresh did for BL-15320. The toolbox
// makes it twice for each page, the second time 600 ms after the first (useToolLifecycle.ts), so the
// test pastes only after both, and fails if another comes before the controls are on.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { copyToClipboard } from "../helpers/clipboard";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { getImagePlacement, makeJpegFile } from "../helpers/images";
import { pressKey } from "../helpers/keys";
import { realClick } from "../helpers/realClick";
import {
    enableToolForBook,
    expandTool,
    getExpandedTool,
    toolboxFrame,
} from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-controls-enable-on-picture-add",
        languages: ["en"],
        // The Motion tool needs a subscription that includes it.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The body of the Motion tool's panel; it has the class "disabled" while motion is not possible. */
const kMotionBody = ".ui-motionBody";
/** The Motion tool's "Enable motion on this page" check box. */
const kMotionCheckbox =
    ".ui-motionBody .enable-checkbox input[type='checkbox']";
const kPlaceholder = "placeHolder.png";
/** The name of the mark that the test leaves on the page's window to see whether it was reloaded. */
const kMark = "e2eTc714PageNotReloaded";

/** How the Motion tool's controls look and act, as a person meets them. */
interface IMotionControls {
    /** The tool that the toolbox has expanded, which must stay the Motion tool. */
    expandedTool: string | undefined;
    /** Whether the panel carries the class that greys it out. */
    greyedOut: boolean;
    /** Whether the panel ignores clicks, which toolbox.less makes it do while greyed out. */
    ignoresClicks: boolean;
    /** Whether "Enable motion on this page" is ticked. */
    motionChecked: boolean;
}

/**
 * Read the Motion tool's controls without touching the toolbox. Expanding the tool again would run
 * its newPageReady, which sets the controls up afresh from the page, as leaving the page and coming
 * back does; that would hide the very refresh the case is about. So the tool is expanded once,
 * before the paste, and this only reads.
 */
async function readMotionControls(page: Page): Promise<IMotionControls> {
    const tool = toolboxFrame(page);
    const body = tool.locator(kMotionBody);
    return {
        expandedTool: await getExpandedTool(page),
        greyedOut: await body.evaluate((el) =>
            el.classList.contains("disabled"),
        ),
        ignoresClicks: await body.evaluate(
            (el) => getComputedStyle(el).pointerEvents === "none",
        ),
        motionChecked: await tool.locator(kMotionCheckbox).isChecked(),
    };
}

/**
 * Start counting the running tool's newPageReady calls, by the page document each was made for.
 * The running tool must be the Motion tool. The toolbox keeps one tool object for every page, so
 * the count goes on through page changes.
 */
async function countMotionNewPageReadyCalls(page: Page): Promise<void> {
    await toolboxFrame(page).evaluate(() => {
        const w = window as unknown as {
            toolboxBundle: {
                getTheOneToolbox: () =>
                    | {
                          getRunningTool: () =>
                              | {
                                    id: () => string;
                                    newPageReady: () => unknown;
                                }
                              | undefined;
                      }
                    | undefined;
            };
            e2eNewPageReadyCalls?: WeakMap<Document, number>;
        };
        const tool = w.toolboxBundle.getTheOneToolbox()?.getRunningTool();
        if (tool?.id() !== "motion")
            throw new Error(
                `The running tool is ${tool?.id()}, not the Motion tool.`,
            );
        if (w.e2eNewPageReadyCalls) return;
        const calls = new WeakMap<Document, number>();
        w.e2eNewPageReadyCalls = calls;
        const original = tool.newPageReady.bind(tool);
        tool.newPageReady = () => {
            const frame = parent.document.getElementById(
                "page",
            ) as HTMLIFrameElement | null;
            const doc = frame?.contentDocument;
            if (doc) calls.set(doc, (calls.get(doc) ?? 0) + 1);
            return original();
        };
    });
}

/** How many times the Motion tool has had newPageReady for the page document now showing. */
async function getNewPageReadyCallsOnThisPage(page: Page): Promise<number> {
    return toolboxFrame(page).evaluate(() => {
        const w = window as unknown as {
            e2eNewPageReadyCalls?: WeakMap<Document, number>;
        };
        if (!w.e2eNewPageReadyCalls)
            throw new Error("countMotionNewPageReadyCalls was never called.");
        const frame = parent.document.getElementById(
            "page",
        ) as HTMLIFrameElement | null;
        const doc = frame?.contentDocument;
        return doc ? (w.e2eNewPageReadyCalls.get(doc) ?? 0) : 0;
    });
}

/** The Motion tool's start and end rectangles drawn on the page's picture, by id. */
async function countMotionRectangles(page: Page): Promise<number> {
    return editablePageFrame(page)
        .locator("#animationStart, #animationEnd")
        .count();
}

/**
 * Click the empty picture box, as the case does before each paste. That takes the keyboard focus
 * out of any text box, where a pasted picture would become an inline image in the text instead
 * (bloomEditing.ts pasteImpl). The Motion tool keeps the click from selecting the box.
 */
async function clickPictureBox(page: Page): Promise<void> {
    const box = editablePageFrame(page)
        .locator(".bloom-canvas .bloom-canvas-element.bloom-backgroundImage")
        .first();
    await realClick(box);
    await expect(
        box,
        "test setup: the Motion tool should keep a click from selecting the picture box",
    ).not.toHaveAttribute("data-bloom-active", "true");
    expect(
        await editablePageFrame(page).evaluate(
            () => !!document.activeElement?.closest(".bloom-editable"),
        ),
        "test setup: after the click on the picture box, a text box still has the keyboard focus, so a paste would go into its text",
    ).toBe(false);
}

const kPastes = [
    {
        how: "Ctrl+V",
        templatePage: "Just an Image",
        paste: async (page: Page) => pressKey(page, "Control+v"),
    },
    {
        how: "the Edit tab's Paste button",
        templatePage: "Just an Image",
        paste: async (page: Page) => {
            const label = await getUiString(
                page,
                "EditTab.PasteButton",
                "Paste",
            );
            await page
                .getByRole("button", { name: label, exact: true })
                .click();
        },
    },
];

for (const { how, templatePage, paste } of kPastes) {
    test(`the Motion tool's controls come on when a picture is pasted into an empty picture box with ${how} [Test Case ID 714]`, async ({
        bloomApp,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(300000));
        const page = bloomApp.page;
        const picturePath = testInfo.outputPath("tc714-picture.jpg");

        await step(
            `Make a book with an empty "${templatePage}" page and open the Motion tool on it`,
            async () => {
                const folder = await makeBookFromTemplate(page, "Basic Book");
                await makeJpegFile(page, picturePath, 800, 600);
                await enableToolForBook(page, folder, "motion");
                await expandTool(page, "motion", kMotionBody);
                await countMotionNewPageReadyCalls(page);
                const id = await addPageAndGetId(page, templatePage);
                await goToPage(page, id);
                expect(
                    (await getImagePlacement(page)).fileName,
                    "test setup: the new page's picture box holds only the placeholder",
                ).toBe(kPlaceholder);
                await expect
                    .poll(() => getNewPageReadyCallsOnThisPage(page), {
                        timeout: slowed(30000),
                        message:
                            "test setup: the toolbox never told the Motion tool twice that the new page is ready.",
                    })
                    .toBeGreaterThanOrEqual(2);
            },
        );

        await step(
            "The Motion tool's controls are greyed out while the picture box is empty",
            async () => {
                await expect
                    .poll(() => readMotionControls(page), {
                        timeout: slowed(30000),
                        message:
                            "The Motion tool's controls were not greyed out on a page whose picture box is empty.",
                    })
                    .toMatchObject({
                        expandedTool: "motion",
                        greyedOut: true,
                        ignoresClicks: true,
                    });
                expect(
                    await countMotionRectangles(page),
                    "The Motion tool drew its rectangles on an empty picture box.",
                ).toBe(0);
            },
        );

        let callsBeforePaste = 0;
        await step(
            `Paste a picture into the picture box with ${how}`,
            async () => {
                await editablePageFrame(page).evaluate((mark) => {
                    (window as unknown as Record<string, boolean>)[mark] = true;
                }, kMark);
                callsBeforePaste = await getNewPageReadyCallsOnThisPage(page);
                await copyToClipboard(page, { picture: picturePath });
                await clickPictureBox(page);
                await paste(page);
                await expect
                    .poll(
                        async () => {
                            const placement = await getImagePlacement(page);
                            return (
                                placement.fileName !== kPlaceholder &&
                                placement.loaded
                            );
                        },
                        {
                            timeout: slowed(60000),
                            message: `The page never showed the picture pasted with ${how}.`,
                        },
                    )
                    .toBe(true);
            },
        );

        await step(
            "The Motion tool's controls come on without the page being refreshed",
            async () => {
                await expect
                    .poll(() => readMotionControls(page), {
                        timeout: slowed(30000),
                        message:
                            "The Motion tool's controls stayed greyed out after a picture went into the picture box (BL-15320).",
                    })
                    .toEqual({
                        expandedTool: "motion",
                        greyedOut: false,
                        ignoresClicks: false,
                        motionChecked: true,
                    });
                await expect
                    .poll(() => countMotionRectangles(page), {
                        timeout: slowed(30000),
                        message:
                            "The Motion tool never drew its start and end rectangles on the pasted picture.",
                    })
                    .toBe(2);
                expect(
                    await editablePageFrame(page).evaluate(
                        (mark) =>
                            (window as unknown as Record<string, boolean>)[
                                mark
                            ] === true,
                        kMark,
                    ),
                    "The page was reloaded after the paste, so this does not show that the controls came on without a refresh.",
                ).toBe(true);
                expect(
                    await getNewPageReadyCallsOnThisPage(page),
                    "The toolbox told the Motion tool again that the page is ready after the paste, which sets its controls up afresh as a refresh does, so this does not show that they came on by themselves.",
                ).toBe(callsBeforePaste);
            },
        );
    });
}
