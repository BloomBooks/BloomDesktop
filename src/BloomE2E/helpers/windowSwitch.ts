import type { Frame, Page } from "@playwright/test";

/**
 * Play a person's Alt+Tab to another program and back, as the pages of Bloom's main window feel
 * it, without taking the developer's foreground.
 *
 * Holding Alt and pressing Tab sends the frame that has the focus a keydown of Alt; Windows keeps
 * the Tab for itself and switches programs, so the Alt's keyup goes to the other program, and the
 * page never sees it. The Alt keydown is sent through CDP's Input domain, as Windows input arrives,
 * and no keyup follows. Playwright's own keyboard is left alone, so it does not go on holding Alt
 * in later presses and pointer moves.
 *
 * Playwright makes the pages it drives behave as if their window always had the focus, so the
 * loss of focus is played in each frame of the window as the browser plays it: the document
 * reports that it does not have the focus, the frame's window gets blur, and the focused element
 * gets blur and focusout. Coming back, the document has the focus again, the window gets focus,
 * and the focused element gets focus and focusin.
 */
export async function switchToAnotherProgramAndBack(page: Page): Promise<void> {
    const session = await page.context().newCDPSession(page);
    try {
        // The frame that has the focus gets the key, as with input from Windows.
        await session.send("Input.dispatchKeyEvent", {
            type: "rawKeyDown",
            key: "Alt",
            code: "AltLeft",
            windowsVirtualKeyCode: 18,
            nativeVirtualKeyCode: 18,
            modifiers: 1, // Alt
        });
    } finally {
        await session.detach().catch(() => {});
    }
    for (const frame of page.frames()) await setFrameWindowFocus(frame, false);
    for (const frame of page.frames()) await setFrameWindowFocus(frame, true);
}

async function setFrameWindowFocus(
    frame: Frame,
    hasFocus: boolean,
): Promise<void> {
    if (frame.isDetached()) return;
    await frame
        .evaluate((focused) => {
            // An own property hides Document.prototype.hasFocus; deleting it shows the real one.
            if (focused)
                delete (document as unknown as { hasFocus?: () => boolean })
                    .hasFocus;
            else document.hasFocus = () => false;
            window.dispatchEvent(new FocusEvent(focused ? "focus" : "blur"));
            const active = document.activeElement;
            if (active && active !== document.body) {
                // blur and focus don't bubble; focusout and focusin do.
                const events = focused
                    ? ["focus", "focusin"]
                    : ["blur", "focusout"];
                events.forEach((type, index) =>
                    active.dispatchEvent(
                        new FocusEvent(type, { bubbles: index > 0 }),
                    ),
                );
            }
        }, hasFocus)
        // A frame that navigates away meanwhile has no window to tell.
        .catch((error: Error) => {
            if (!frame.isDetached()) throw error;
        });
}
