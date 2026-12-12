import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";

// The row of answer animations on the Game tool's Correct and Wrong tabs: which ones it offers and
// which it shows as chosen, replaying a tile's animation on hover, and choosing one on click.

const mocks = vi.hoisted(() => ({
    page: undefined as HTMLElement | undefined,
    applyAnswerAnimation: vi.fn(),
}));

vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/shared")>()),
    getBloomPageElement: () => mocks.page,
}));
vi.mock("../../../react_components/l10nHooks", () => ({
    useL10n: (english: string) => english,
}));
vi.mock("../../../react_components/l10nComponents", () => ({
    Div: (props: { l10nKey: string }) => <div data-l10n={props.l10nKey} />,
}));
vi.mock("./answerAnimations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./answerAnimations")>()),
    applyAnswerAnimation: mocks.applyAnswerAnimation,
}));

import { AnswerAnimationChooser } from "./AnswerAnimationChooser";
import { getAnswerAnimations } from "./answerAnimations";

let container: HTMLDivElement;

function renderChooser(
    kind: "correct" | "wrong",
    setBuiltInSound = vi.fn(),
): void {
    act(() => {
        renderRoot(
            <AnswerAnimationChooser
                kind={kind}
                setBuiltInSound={setBuiltInSound}
            />,
            container,
        );
    });
}

function tile(gif: string): HTMLButtonElement {
    return container.querySelector<HTMLButtonElement>(
        `button[data-gif="${gif}"]`,
    )!;
}

beforeEach(() => {
    mocks.applyAnswerAnimation.mockReset();
    mocks.applyAnswerAnimation.mockResolvedValue(undefined);
    document.body.innerHTML = `<div class="bloom-page"><div class="bloom-canvas">
        <div class="bloom-canvas-element bloom-gif drag-item-correct"><div class="bloom-imageContainer"><img src="smiling-flowers.gif"></div></div>
        <div class="bloom-canvas-element bloom-gif drag-item-wrong"><div class="bloom-imageContainer"><img src="owl-falls.gif"></div></div>
    </div></div>`;
    mocks.page = document.body.querySelector<HTMLElement>(".bloom-page")!;
    container = document.createElement("div");
    document.body.appendChild(container);
});

afterEach(() => {
    act(() => unmountRoot(container));
});

describe("AnswerAnimationChooser", () => {
    it("offers the animations for its answer, showing the page's one as chosen", () => {
        renderChooser("wrong");

        const gifs = Array.from(container.querySelectorAll("button")).map((b) =>
            b.getAttribute("data-gif"),
        );
        expect(gifs).toEqual(
            getAnswerAnimations("wrong").map((a) => a.gifFileName),
        );
        const chosen = Array.from(
            container.querySelectorAll('button[aria-pressed="true"]'),
        ).map((b) => b.getAttribute("data-gif"));
        expect(chosen).toEqual(["owl-falls.gif"]);
    });

    it("plays a tile's animation again each time the mouse comes onto it", () => {
        renderChooser("correct");
        const img = tile("frog-catches-fly.gif").querySelector("img")!;
        const firstUrl = img.getAttribute("src")!;
        expect(firstUrl).toMatch(/frog-catches-fly\.gif$/);

        act(() => {
            tile("frog-catches-fly.gif").dispatchEvent(
                new MouseEvent("mouseover", { bubbles: true }),
            );
        });
        const secondUrl = img.getAttribute("src")!;
        act(() => {
            tile("frog-catches-fly.gif").dispatchEvent(
                new MouseEvent("mouseout", { bubbles: true }),
            );
            tile("frog-catches-fly.gif").dispatchEvent(
                new MouseEvent("mouseover", { bubbles: true }),
            );
        });
        const thirdUrl = img.getAttribute("src")!;

        // A new URL is what makes the browser start the GIF again.
        expect(new Set([firstUrl, secondUrl, thirdUrl]).size).toBe(3);
        expect(secondUrl.split("#")[0]).toBe(firstUrl);
        expect(thirdUrl.split("#")[0]).toBe(firstUrl);
    });

    it("chooses the clicked animation, with the Game tool's way of setting its sound", async () => {
        const setBuiltInSound = vi.fn();
        renderChooser("wrong", setBuiltInSound);

        await act(async () => {
            tile("penguin-slips.gif").click();
        });

        expect(mocks.applyAnswerAnimation).toHaveBeenCalledTimes(1);
        const [page, animation, setSound] =
            mocks.applyAnswerAnimation.mock.calls[0];
        expect(page).toBe(mocks.page);
        expect(animation.gifFileName).toBe("penguin-slips.gif");
        expect(setSound).toBe(setBuiltInSound);
    });
});
