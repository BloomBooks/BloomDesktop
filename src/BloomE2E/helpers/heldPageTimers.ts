// Hold the page's delayed setup until a test has acted.
//
// Bloom does part of its setup of a page, or of a canvas element just added to it, after a delay:
// SetupElements (bloomEditing.ts) builds the source bubbles and moves the focus 250 ms later
// (bloomQtipUtils.horizontalOverlappingBubblesDelay). A person can click in that time, but a test
// cannot count on acting inside it, nor on its checks running after it. This holds every timer of
// that length in the page frame until release(), so a test can act first and check afterwards.

import {
    expect,
    type BrowserContext,
    type Frame,
    type Page,
} from "@playwright/test";
import { editablePageFrame } from "./bookMaking";
import { slowed } from "../fixtures/slowMode";

/** bloomQtipUtils.horizontalOverlappingBubblesDelay: the delay of SetupElements' later setup. */
const kDelayedSetupMs = 250;

/** The page frame's window while a delayed setup is being held. */
type HeldWindow = {
    e2eHeldSetup?: { original: typeof setTimeout; held: (() => void)[] };
};

/** What holdPageDelayedSetup() and holdDelayedSetupOfNextPage() return. */
export interface IHeldDelayedSetup {
    /** Resolves once the page has started at least one delayed setup and it is being held. */
    waitUntilHeld: () => Promise<void>;
    /** Run the held setup now, wait until it has run, and stop holding. Call it exactly once. */
    release: () => Promise<void>;
}

/**
 * Runs in the page frame: from now on, keep every timer of `delay` ms in a list instead of
 * starting it. Self-contained, since it is sent to the page as source.
 */
function startHoldingTimers(delay: number): void {
    const original = window.setTimeout;
    const held: (() => void)[] = [];
    (window as unknown as HeldWindow).e2eHeldSetup = { original, held };
    window.setTimeout = ((
        handler: TimerHandler,
        timeout?: number,
        ...args: unknown[]
    ) => {
        if (timeout === delay && typeof handler === "function") {
            held.push(() => handler(...args));
            return 0;
        }
        return original(handler, timeout, ...args);
    }) as typeof setTimeout;
}

function heldSetupIn(getFrame: () => Frame): IHeldDelayedSetup {
    return {
        waitUntilHeld: () =>
            expect
                .poll(
                    () =>
                        getFrame()
                            .evaluate(
                                () =>
                                    (window as unknown as HeldWindow)
                                        .e2eHeldSetup?.held.length ?? 0,
                            )
                            .catch(() => 0),
                    {
                        timeout: slowed(30000),
                        message:
                            "The page never started its delayed setup (SetupElements' 250 ms timer).",
                    },
                )
                .toBeGreaterThan(0),
        release: () =>
            getFrame().evaluate(
                () =>
                    new Promise<void>((resolve) => {
                        const w = window as unknown as HeldWindow;
                        if (!w.e2eHeldSetup)
                            throw new Error(
                                "No delayed setup is being held in this page.",
                            );
                        const { original, held } = w.e2eHeldSetup;
                        delete w.e2eHeldSetup;
                        window.setTimeout = original;
                        // Each held setup runs in a task of its own, as it would have, so an error
                        // in one reaches the page's error handlers; the last task resolves.
                        for (const run of held) original(run, 0);
                        original(resolve, 0);
                    }),
            ),
    };
}

/**
 * From now on, hold every timer of SetupElements' delay that the page being edited starts, until
 * release() is called. Call it before the action that starts the delayed setup (a drop onto the
 * page, for example), and release it before the page changes.
 */
export async function holdPageDelayedSetup(
    page: Page,
): Promise<IHeldDelayedSetup> {
    const frame = editablePageFrame(page);
    await frame.evaluate(startHoldingTimers, kDelayedSetupMs);
    return heldSetupIn(() => frame);
}

/** The contexts that already have the script that holds the next page's delayed setup. */
const contextsWithHoldScript = new WeakSet<BrowserContext>();

/**
 * Hold the delayed setup of the next page that the Edit tab loads, from the moment it starts:
 * the page's own load runs SetupElements, so its timers must be held before its scripts run. Call
 * it before the action that opens the page, and release it once the test has acted.
 */
export async function holdDelayedSetupOfNextPage(
    page: Page,
): Promise<IHeldDelayedSetup> {
    const context = page.context();
    if (!contextsWithHoldScript.has(context)) {
        contextsWithHoldScript.add(context);
        // An init script runs in every new document of the context, and cannot be removed, so it
        // does nothing unless the shell window has asked it to hold the next page.
        await context.addInitScript({
            content: `(() => {
                const top = window.top;
                if (window.name !== "page" || !top || !top.e2eHoldNextPageSetup) return;
                top.e2eHoldNextPageSetup = false;
                (${startHoldingTimers.toString()})(${kDelayedSetupMs});
            })();`,
        });
    }
    await page.evaluate(() => {
        (
            window.top as unknown as { e2eHoldNextPageSetup?: boolean }
        ).e2eHoldNextPageSetup = true;
    });
    return heldSetupIn(() => editablePageFrame(page));
}
