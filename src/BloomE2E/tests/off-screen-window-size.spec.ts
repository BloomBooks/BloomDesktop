// A Bloom that an automation run puts off every monitor (BLOOM_AUTOMATION_MONITOR=headless) comes up
// the same size every time, wherever the mouse pointer is when it starts. Tests that compare the
// window's panes before and after a restart, such as change-zoom-level.spec.ts, rely on that.
//
// Windows Forms creates a window that has no saved place centred on the monitor under the pointer,
// at that monitor's scale factor, and moving the window off screen afterwards does not change its
// scale factor again. So the window has to be created off screen in the first place, under the
// primary monitor (BL-17568). The test can only show the difference on a machine with a monitor
// whose scale factor is not the primary's, and it moves the pointer, so it runs where it cannot
// disturb a person: on CI, or with BLOOM_E2E_DONT_DISTURB=0.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    environmentForBloom,
    isOffEveryMonitor,
    launchWithDontDisturb,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { requestedViewport } from "../fixtures/viewport";
import {
    getPointerPosition,
    listMonitorsWithScale,
    middleOf,
    movePointerTo,
    type IMonitorWithScale,
} from "../helpers/mousePointer";
import { getWindowSize } from "../helpers/windowSize";

test.use({
    collectionSpec: { name: "off-screen-window-size", languages: ["en"] },
});

test.skip(
    !isOffEveryMonitor(environmentForBloom().BLOOM_AUTOMATION_MONITOR),
    "Only a Bloom that is off every monitor is placed this way; set BLOOM_AUTOMATION_MONITOR=headless.",
);
test.skip(
    launchWithDontDisturb(),
    "The test moves the mouse pointer; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
);
test.skip(
    !!requestedViewport(),
    "BLOOM_E2E_VIEWPORT gives the page an emulated size and scale, which hide the real window's; unset it to run this test.",
);

let primary: IMonitorWithScale;
let otherScale: IMonitorWithScale | undefined;

// Settled before any test asks for Bloom, so that a machine whose monitors all share one scale
// factor skips without launching it.
test.beforeAll(async () => {
    const monitors = await listMonitorsWithScale();
    primary = monitors.find((monitor) => monitor.primary)!;
    otherScale = monitors.find((monitor) => monitor.dpi !== primary.dpi);
    test.skip(
        !otherScale,
        `Every monitor of this machine runs at ${primary.dpi} dpi, so where the pointer is cannot change the window's scale.`,
    );
});

/** The size of Bloom's whole window content, in CSS pixels, and the scale it is drawn at. */
async function measureWindow(page: Page) {
    return {
        ...(await getWindowSize(page)),
        pixelRatio: await page.evaluate(() => window.devicePixelRatio),
    };
}

test("an off-screen Bloom comes up the same size wherever the mouse pointer is when it starts", async ({
    bloomApp,
}) => {
    test.setTimeout(slowed(240000));

    /** Put the pointer in the middle of `monitor`, restart Bloom, and measure its window. */
    const sizeWithPointerOn = async (monitor: IMonitorWithScale) => {
        const target = middleOf(monitor);
        expect(await movePointerTo(target)).toEqual(target);
        return measureWindow(await bloomApp.quitAndRestart());
    };

    const pointerWas = await getPointerPosition();
    try {
        const withPointerOnPrimary = await sizeWithPointerOn(primary);
        const withPointerElsewhere = await sizeWithPointerOn(otherScale!);
        // The off-screen window takes the primary's working area, which is nearly the whole
        // width of the primary (AutomationWindowPlacement.GetBoundsOffEveryMonitor).
        expect(
            withPointerOnPrimary.width * withPointerOnPrimary.pixelRatio,
            `Bloom's off-screen window should be about as wide as the primary monitor, ${primary.width} pixels`,
        ).toBeGreaterThan(primary.width * 0.9);
        expect(
            withPointerElsewhere,
            `Bloom started with the pointer on a monitor at ${otherScale!.dpi} dpi should be the size it is when started with the pointer on the primary, at ${primary.dpi} dpi`,
        ).toEqual(withPointerOnPrimary);
    } finally {
        await movePointerTo(pointerWas);
    }
});
