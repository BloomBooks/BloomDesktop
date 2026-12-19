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
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { checkControlsInWindow } from "../helpers/controlsInWindow";
import {
    openPublishDestinationScreen,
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
    open: (page: Page) => Promise<void>;
    /** Frames the check must have looked into, so that it cannot pass by missing them. */
    frames?: string[];
}

const kPublishDestinations: PublishDestination[] = [
    "PDF & Print",
    "Web",
    "BloomPUB",
    "Apps",
    "ePUB",
    "Audio or Video",
];

const kScreens: IScreen[] = [
    {
        name: "the Collections tab",
        open: (page) => switchTab(page, "collection"),
    },
    {
        name: "the Edit tab with the toolbox shut",
        open: (page) => switchTab(page, "edit"),
        frames: ["pageList", "page"],
    },
    {
        name: "the Edit tab with the toolbox open",
        open: async (page) => {
            await switchTab(page, "edit");
            await showToolbox(page);
        },
        frames: ["pageList", "page", "toolbox"],
    },
    ...kPublishDestinations.map((destination) => ({
        name: `the Publish tab's ${destination} screen`,
        open: (page: Page) => openPublishDestinationScreen(page, destination),
    })),
];

for (const screen of kScreens) {
    test(`in a small window, ${screen.name} keeps every control reachable and apart [Test Case ID 646]`, async ({
        page,
    }) => {
        test.setTimeout(slowed(180000));
        // Setup: a book, so that the Edit and Publish tabs have something to show and the
        // Collections tab shows a selected book.
        await makeBookFromTemplate(page, "Basic Book");
        await screen.open(page);

        try {
            for (const size of kSizes) {
                const where = `${screen.name} at ${size.width}x${size.height}`;
                await resizeWindow(page, size);
                // The panes lay themselves out again through ResizeObservers after the size
                // changes, so wait for the layout to come right rather than read it once.
                await expect
                    .poll(
                        async () =>
                            (
                                await checkControlsInWindow(page, {
                                    mayBeCutOff: size.mayBeCutOff,
                                })
                            ).problems.map(
                                (p) => `${p.kind}: ${p.description}`,
                            ),
                        {
                            message:
                                `In ${where}, every control should be inside the window or inside ` +
                                "something that scrolls to it, and no two controls should overlap",
                            timeout: slowed(15000),
                        },
                    )
                    .toEqual([]);

                // Sanity check: the check above looked at the screen's controls and frames, so it
                // did not pass by finding nothing.
                const found = await checkControlsInWindow(page, {
                    mayBeCutOff: size.mayBeCutOff,
                });
                expect(
                    found.controlCount,
                    `the check should have found the controls of ${where}`,
                ).toBeGreaterThan(5);
                for (const frame of screen.frames ?? [])
                    expect(
                        found.frames,
                        `the check should have looked inside the ${frame} frame of ${where}`,
                    ).toContain(frame);
            }
        } finally {
            await restoreWindowSize(page);
        }
    });
}
