// Hold the page's delayed setup until a test has acted.
//
// Bloom does part of its setup of a page, or of a canvas element just added to it, after a delay:
// SetupElements (bloomEditing.ts) builds the source bubbles and moves the focus 250 ms later
// (bloomQtipUtils.horizontalOverlappingBubblesDelay). A person can click in that time, but a test
// cannot count on acting inside it, nor on its checks running after it. This holds every timer of
// that length in the page frame until release(), so a test can act first and check afterwards.
//
// The markup pass after typing is the same kind of thing: the toolbox runs it 500 ms after the last
// key comes up in a text box (handlePageEditing in pageEditingMarkup.ts), and holdMarkupPass holds
// it in the same way.

import {
    expect,
    type BrowserContext,
    type Frame,
    type Page,
} from "@playwright/test";
import { editablePageFrame } from "./bookMaking";
import { toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** bloomQtipUtils.horizontalOverlappingBubblesDelay: the delay of SetupElements' later setup. */
const kDelayedSetupMs = 250;
const kDelayedSetup = "delayed setup (SetupElements' 250 ms timer)";

/** The page frame's window while a delayed setup is being held. */
type HeldWindow = {
    e2eHeldSetup?: {
        original: typeof setTimeout;
        originalClear: typeof clearTimeout;
        held: Map<number, () => void>;
    };
};

/** What holdPageDelayedSetup(), holdDelayedSetupOfNextPage() and holdMarkupPass() return. */
export interface IHeldDelayedSetup {
    /** Resolves once the frame has started at least one held timer and it is being held. */
    waitUntilHeld: () => Promise<void>;
    /** Run the held setup now, wait until it has run, and stop holding. Call it exactly once. */
    release: () => Promise<void>;
}

/**
 * Runs in the page frame: from now on, keep every timer of `delay` ms in a list instead of
 * starting it. A held timer gets an id of its own, and clearTimeout of that id drops it, so code
 * that replaces its pending timer (as the markup pass does on each key) leaves only the last one
 * held. Self-contained, since it is sent to the page as source.
 */
function startHoldingTimers(delay: number): void {
    const original = window.setTimeout;
    const originalClear = window.clearTimeout;
    const held = new Map<number, () => void>();
    // Far above the ids the browser hands out, so that the two never meet.
    let nextId = 1_000_000_000;
    (window as unknown as HeldWindow).e2eHeldSetup = {
        original,
        originalClear,
        held,
    };
    window.setTimeout = ((
        handler: TimerHandler,
        timeout?: number,
        ...args: unknown[]
    ) => {
        if (timeout === delay && typeof handler === "function") {
            const id = nextId++;
            held.set(id, () => handler(...args));
            return id;
        }
        return original(handler, timeout, ...args);
    }) as typeof setTimeout;
    window.clearTimeout = ((id?: number) => {
        if (id !== undefined && held.delete(id)) return;
        originalClear(id);
    }) as typeof clearTimeout;
}

/** `what` names the held timer in the messages, such as kDelayedSetup. */
function heldSetupIn(getFrame: () => Frame, what: string): IHeldDelayedSetup {
    return {
        waitUntilHeld: () =>
            expect
                .poll(
                    () =>
                        getFrame()
                            .evaluate(
                                () =>
                                    (window as unknown as HeldWindow)
                                        .e2eHeldSetup?.held.size ?? 0,
                            )
                            .catch(() => 0),
                    {
                        timeout: slowed(30000),
                        message: `The frame never started its ${what}.`,
                    },
                )
                .toBeGreaterThan(0),
        release: () =>
            getFrame().evaluate(
                (heldTimer: string) =>
                    new Promise<void>((resolve) => {
                        const w = window as unknown as HeldWindow;
                        if (!w.e2eHeldSetup)
                            throw new Error(
                                `No ${heldTimer} is being held in this frame.`,
                            );
                        const { original, originalClear, held } =
                            w.e2eHeldSetup;
                        delete w.e2eHeldSetup;
                        window.setTimeout = original;
                        window.clearTimeout = originalClear;
                        // Each held setup runs in a task of its own, as it would have, so an error
                        // in one reaches the page's error handlers; the last task resolves.
                        for (const run of held.values()) original(run, 0);
                        original(resolve, 0);
                    }),
                what,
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
    return heldSetupIn(() => frame, kDelayedSetup);
}

/** handlePageEditing (pageEditingMarkup.ts): how long after a key comes up the markup pass runs. */
const kMarkupPassDelayMs = 500;

/**
 * From now on, hold the markup pass that the toolbox runs 500 ms after a key comes up in a text box
 * of the page (with every other 500 ms timer of the toolbox frame), until release() is called. Call
 * it before the key press, and release it before the page changes.
 */
export async function holdMarkupPass(page: Page): Promise<IHeldDelayedSetup> {
    const frame = toolboxFrame(page);
    await frame.evaluate(startHoldingTimers, kMarkupPassDelayMs);
    return heldSetupIn(
        () => frame,
        "markup pass (handlePageEditing's 500 ms timer)",
    );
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
    return heldSetupIn(() => editablePageFrame(page), kDelayedSetup);
}
