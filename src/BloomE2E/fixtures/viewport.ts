// Run the suite at a window size other than the one the machine gives Bloom.
//
// A run on a developer's monitor sees a big, maximized Bloom. The nightly CI runner gives Bloom a
// page area of about 1008x681, where the lower part of an A5 page is below the fold and a long menu
// scrolls. A spec can pass every time on the first and fail every night on the second. Set
// BLOOM_E2E_VIEWPORT=nightly to see what the nightly sees, or WIDTHxHEIGHT for any other size; the
// fixture then emulates that size with a CDP device-metrics override for the whole run.
//
// The override belongs to one CDP session, and closing the connection ends it, so the fixture
// applies it again after every reconnect. captureElement (helpers/screenshot.ts) sets an override
// of its own and clears it afterwards, so it puts this one back when it is done.

import type { CDPSession, Page } from "@playwright/test";

export const kViewportVariable = "BLOOM_E2E_VIEWPORT";

/** The page area Bloom gets on the nightly CI runner (measured 2026-10-06). */
const kNightlyViewport = { width: 1008, height: 681 };

/** The session that holds this worker's override, or undefined when the run did not ask for one. */
let viewportSession: CDPSession | undefined;

/**
 * The size BLOOM_E2E_VIEWPORT asks for, or undefined when it is unset. Throws on a value it cannot
 * read, so a typo fails the run instead of quietly testing at the machine's size.
 */
export function requestedViewport():
    | { width: number; height: number }
    | undefined {
    const value = process.env[kViewportVariable]?.trim().toLowerCase();
    if (!value) return undefined;
    if (value === "nightly") return kNightlyViewport;
    const match = /^(\d+)x(\d+)$/.exec(value);
    if (match) {
        const width = Number(match[1]);
        const height = Number(match[2]);
        if (width >= 400 && height >= 300) return { width, height };
    }
    throw new Error(
        `${kViewportVariable} must be "nightly" or WIDTHxHEIGHT, at least 400x300 (Bloom's ` +
            `smallest window). It is "${process.env[kViewportVariable]}".`,
    );
}

/**
 * Emulate the size BLOOM_E2E_VIEWPORT asks for on this page, through a session that stays open
 * until the fixture's connection closes. Does nothing when the variable is unset. Call it every
 * time the fixture connects to a Bloom page. `forcedDisplayScaling` is the display scaling the
 * test launched Bloom's browser at (the displayScaling option), which the size must keep: an
 * emulated scale of 1 would undo it.
 */
export async function applyRequestedViewport(
    page: Page,
    forcedDisplayScaling?: number,
): Promise<void> {
    const size = requestedViewport();
    if (!size) return;
    viewportSession = await page.context().newCDPSession(page);
    viewportSessionPage = page;
    // 0 leaves the browser's own scale alone.
    requestedDeviceScaleFactor = forcedDisplayScaling ? 0 : 1;
    await setOverride(viewportSession, size, requestedDeviceScaleFactor);
}

/**
 * Put the requested size back after something else changed or cleared the device-metrics
 * override. Does nothing when the run did not ask for a size.
 */
export async function restoreRequestedViewport(): Promise<void> {
    const size = requestedViewport();
    if (!size || !viewportSession) return;
    await setOverride(viewportSession, size, requestedDeviceScaleFactor);
}

// The deviceScaleFactor applyRequestedViewport() gives the requested size: 1, or 0 to keep a scale
// the test launched Bloom's browser at.
let requestedDeviceScaleFactor = 1;

/**
 * Emulate a page area of this size on this page, as if the Bloom window had been made that size,
 * until resetViewportSize() or until the connection closes (a restart). The page lays out, and
 * ResizeObservers fire, as they would for a real resize of the window; the window itself does
 * not change, so WinForms sees nothing. A `deviceScaleFactor` other than 1 emulates the sizes of
 * Windows display scaling: at 150%, for example, the page draws 1.5 screen pixels for each CSS
 * pixel, so `size` (in CSS pixels) is the screen area divided by 1.5. It does not lay text out as a
 * scaled monitor does, whose font metrics are rounded to whole device pixels; for that, launch
 * Bloom with the displayScaling option (ILaunchBloomOptions.displayScaling).
 */
export async function setViewportSize(
    page: Page,
    size: { width: number; height: number },
    deviceScaleFactor = 1,
): Promise<void> {
    if (!viewportSession || viewportSessionPage !== page) {
        viewportSession = await page.context().newCDPSession(page);
        viewportSessionPage = page;
    }
    await setOverride(viewportSession, size, deviceScaleFactor);
}

/**
 * Undo setViewportSize(): go back to the size BLOOM_E2E_VIEWPORT asks for, or to the window's own
 * size when it asks for none.
 */
export async function resetViewportSize(page: Page): Promise<void> {
    if (!viewportSession || viewportSessionPage !== page) return;
    if (requestedViewport()) await restoreRequestedViewport();
    else await viewportSession.send("Emulation.clearDeviceMetricsOverride");
}

// The page viewportSession was opened on, when setViewportSize() opened it.
let viewportSessionPage: Page | undefined;

const setOverride = (
    session: CDPSession,
    size: { width: number; height: number },
    deviceScaleFactor = 1,
) =>
    session.send("Emulation.setDeviceMetricsOverride", {
        width: size.width,
        height: size.height,
        deviceScaleFactor,
        mobile: false,
    });
