import { cdp } from "vitest/browser";

// The real mouse, for tests in the "browser" vitest project (*.browser.spec.ts), which run in
// headless Edge. These send Chromium's own input events through CDP, so the browser decides which
// element is under the mouse and fires every mouseover, mouseleave and drag event a person's mouse
// would. userEvent makes a whole hover or drag in one movement; a test that has to watch the page
// part way through a movement, or move slowly, uses these.

export interface IPoint {
    x: number;
    y: number;
}

/** The middle of an element, in this test page's coordinates. */
export function centerOf(element: Element): IPoint {
    const box = element.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * Sends one event of the real mouse, at a point in this test page's own coordinates. The browser
 * takes mouse coordinates in the outer page, which shows the test page in a scaled iframe.
 */
export async function sendMouse(
    type: "mouseMoved" | "mousePressed" | "mouseReleased",
    point: IPoint,
    buttonIsDown: boolean,
): Promise<void> {
    const frame = window.frameElement!.getBoundingClientRect();
    const scale = frame.width / window.innerWidth;
    await cdp().send("Input.dispatchMouseEvent", {
        type,
        x: frame.left + point.x * scale,
        y: frame.top + point.y * scale,
        button: type === "mouseMoved" && !buttonIsDown ? "none" : "left",
        buttons: buttonIsDown ? 1 : 0,
        clickCount: type === "mouseMoved" ? 0 : 1,
    });
}

/** Resolves once the browser has drawn the next frame. */
export function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Moves the real mouse from one point to another in `steps` equal movements, waiting for the next
 * frame after each one and then calling `afterEachMove`. The wait lets the page (React included)
 * draw what each movement did before the next one, as it would for a person's hand.
 */
export async function moveMouseAlong(
    from: IPoint,
    to: IPoint,
    steps: number,
    buttonIsDown: boolean,
    afterEachMove: () => void = () => {},
): Promise<void> {
    for (let step = 1; step <= steps; step++) {
        await sendMouse(
            "mouseMoved",
            {
                x: from.x + ((to.x - from.x) * step) / steps,
                y: from.y + ((to.y - from.y) * step) / steps,
            },
            buttonIsDown,
        );
        await nextFrame();
        afterEachMove();
    }
}
