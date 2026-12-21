// When a person makes the Bloom window small, every screen must still let them reach every control,
// by scroll bars where the controls no longer fit, and no control may end up on top of another
// (Test Case ID 646, "Resize Window Responsiveness"). This checks the Collections tab, the Edit tab
// with its toolbox shut and open, and each Publish screen, at two small sizes.
//
// The sizes are emulated (helpers/windowSize.ts): the web UI lays out as it would in a window of
// that size, but the WinForms window does not change, so anything WinForms decides from the
// window's size is not reached here.
//
// The case's known problems are Won't Fix. BL-9061: in a narrow window the top bar cuts off its
// rightmost controls rather than scrolling, so at the narrower size the top bar's controls are not
// checked for being cut off (they are still checked for overlap). BL-9056 needs a Motion Book on
// the BloomPUB screen and BL-9060 a window narrower than 775 pixels, and neither is set up here.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { choosePdfMode } from "../helpers/pdfPrint";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { checkControlsInWindow } from "../helpers/controlsInWindow";
import {
    openPublishDestinationScreen,
    publishScreenBannerTitle,
    type PublishDestination,
} from "../helpers/publish";
import { showToolbox } from "../helpers/toolbox";
import { resizeWindow, restoreWindowSize } from "../helpers/windowSize";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "resize-window-responsiveness",
        languages: ["en"],
        // Below Pro, several Publish screens are covered by a notice that asks for a higher tier,
        // which lies over the screen's controls on purpose and hides the layout being checked.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

interface IWindowSize {
    width: number;
    height: number;
    /** Controls that may be cut off at this size, by a Won't Fix card. */
    mayBeCutOff?: string;
}

const kSizes: IWindowSize[] = [
    // The working area of a 1024x768 screen once a task bar is taken off (AUTOMATION-DEBT.md,
    // "Every run takes the developer's window size, so small-screen bugs go unseen").
    { width: 1024, height: 586 },
    // Narrower and shorter, where the panes of each screen must give way to scroll bars.
    {
        width: 800,
        height: 500,
        // BL-9061 (Won't Fix): the top bar cuts off its rightmost controls in a narrow window.
        mayBeCutOff: '[data-testid="workspace-top-bar"]',
    },
];

interface IScreen {
    name: string;
    /** Go to the screen and wait until it shows what it is for. */
    open: (page: Page) => Promise<void>;
    /**
     * Frames the check must look into, matched against the frame's id, name or file name, so that
     * the check cannot pass before they exist or by missing them.
     */
    frames?: RegExp[];
}

/** Open a Publish screen and wait for its banner, which it shows with the rest of the screen. */
async function openPublishScreen(
    page: Page,
    destination: PublishDestination,
): Promise<void> {
    await openPublishDestinationScreen(page, destination);
    await publishScreenBannerTitle(page).waitFor({
        state: "visible",
        timeout: slowed(30000),
    });
}

const kScreens: IScreen[] = [
    {
        name: "the Collections tab",
        open: (page) => switchTab(page, "collection"),
    },
    {
        name: "the Edit tab with the toolbox shut",
        open: (page) => switchTab(page, "edit"),
        frames: [/^pageList$/, /^page$/],
    },
    {
        name: "the Edit tab with the toolbox open",
        open: async (page) => {
            await switchTab(page, "edit");
            await showToolbox(page);
        },
        frames: [/^pageList$/, /^page$/, /^toolbox$/],
    },
    {
        // The screen shows no preview until a booklet mode is chosen, so choose one.
        name: "the Publish tab's PDF & Print screen, showing a PDF",
        open: async (page) => {
            await choosePdfMode(page, "Simple");
            await publishScreenBannerTitle(page).waitFor({
                state: "visible",
                timeout: slowed(30000),
            });
        },
        frames: [/pdf/i],
    },
    {
        name: "the Publish tab's Web screen",
        open: (page) => openPublishScreen(page, "Web"),
    },
    {
        name: "the Publish tab's BloomPUB screen",
        open: (page) => openPublishScreen(page, "BloomPUB"),
        frames: [/^preview-iframe$/],
    },
    {
        name: "the Publish tab's Apps screen",
        open: (page) => openPublishScreen(page, "Apps"),
    },
    {
        name: "the Publish tab's ePUB screen",
        open: (page) => openPublishScreen(page, "ePUB"),
        frames: [/^preview-iframe$/],
    },
    {
        name: "the Publish tab's Audio or Video screen",
        open: (page) => openPublishScreen(page, "Audio or Video"),
        frames: [/^preview-iframe$/],
    },
];

for (const screen of kScreens) {
    test(`in a small window, ${screen.name} keeps every control reachable and apart [Test Case ID 646]`, async ({
        page,
    }) => {
        test.setTimeout(slowed(240000));
        // Setup: a book, so that the Edit and Publish tabs have something to show and the
        // Collections tab shows a selected book.
        await makeBookFromTemplate(page, "Basic Book");
        await screen.open(page);

        try {
            for (const size of kSizes) {
                const where = `${screen.name} at ${size.width}x${size.height}`;
                await resizeWindow(page, size);
                // The panes lay themselves out again through ResizeObservers after the size
                // changes, and a preview's frame may still be on its way, so wait for the layout
                // to come right rather than read it once.
                await expect
                    .poll(
                        async () => {
                            const found = await checkControlsInWindow(page, {
                                mayBeCutOff: size.mayBeCutOff,
                            });
                            return [
                                ...found.problems.map(
                                    (p) => `${p.kind}: ${p.description}`,
                                ),
                                // The check must have looked at the screen, so that it cannot
                                // pass by finding nothing.
                                ...(found.controlCount > 5
                                    ? []
                                    : [
                                          `only ${found.controlCount} controls found`,
                                      ]),
                                ...(screen.frames ?? [])
                                    .filter(
                                        (frame) =>
                                            !found.frames.some((f) =>
                                                frame.test(f),
                                            ),
                                    )
                                    .map(
                                        (frame) =>
                                            `no frame matching ${frame} among [${found.frames.join(", ")}]`,
                                    ),
                            ];
                        },
                        {
                            message:
                                `In ${where}, every control should be inside the window or inside ` +
                                "something that scrolls to it, and no two controls should overlap",
                            timeout: slowed(30000),
                        },
                    )
                    .toEqual([]);
            }
        } finally {
            await restoreWindowSize(page);
        }
    });
}
