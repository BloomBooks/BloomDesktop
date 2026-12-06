// A hint bubble on a cover's text box must leave the box's resize handle free (BL-16196).
// In the Standard layout a hint sits just right of its text box, where nothing else is. A Custom
// layout makes each of the cover's text boxes a canvas element, and a selected text element shows
// a side handle at the middle of its right edge (.bloom-ui-canvas-element-side-handle-e in
// editMode.less). The hint is placed at the right middle of the text box (makeHintBubbleCore in
// BloomHintBubbles.ts), so on a custom cover its pointer lies over that handle, and a person who
// reaches for the handle grabs the hint instead.

import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { selectCanvasElementAt } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "custom-cover-hint-clear-of-handles",
        languages: ["en"],
        // A custom cover layout is a subscription feature.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

interface IBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

function overlaps(a: IBox, b: IBox): boolean {
    return (
        a.left < b.right &&
        b.left < a.right &&
        a.top < b.bottom &&
        b.top < a.bottom
    );
}

// The outside back cover has one text box with a hint; the front cover's credits box has one.
for (const cover of ["outside back cover", "front cover"] as const) {
    test(`on the ${cover} with a custom layout, a text box's hint leaves its right side handle free`, async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        const pages = await getPages(page);
        const coverPage =
            cover === "front cover" ? pages[0] : pages[pages.length - 1];
        await goToPage(page, coverPage.id);
        await choosePageLayout(page, "Custom");

        const frame = editablePageFrame(page);
        const textElements = frame.locator(
            ".bloom-canvas-element:has(.bloom-editable)",
        );
        const count = await textElements.count();
        const checked: string[] = [];
        for (let i = 0; i < count; i++) {
            const element = textElements.nth(i);
            if (!(await element.isVisible())) continue;
            try {
                await selectCanvasElementAt(element, `text element ${i}`);
            } catch {
                // An element that a click does not reach, such as one under another.
                continue;
            }
            // The hint of this element's text: qtip links a target to its bubble by
            // aria-describedby. Bloom attaches the hint a moment after the page loads.
            const findHintId = () =>
                element.evaluate((el) => {
                    const target = Array.from(
                        el.querySelectorAll("[aria-describedby^='qtip-']"),
                    ).find((d) => {
                        const bubble = d.ownerDocument.getElementById(
                            d.getAttribute("aria-describedby")!,
                        );
                        return (
                            !!bubble &&
                            !bubble.classList.contains(
                                "uibloomSourceTextsBubble",
                            )
                        );
                    });
                    return target?.getAttribute("aria-describedby") ?? null;
                });
            await expect
                .poll(findHintId, { timeout: slowed(15000) })
                .not.toBeNull()
                .catch(() => undefined);
            const hintId = await findHintId();
            if (!hintId) continue;

            const handle = frame.locator(
                "#canvas-element-control-frame .bloom-ui-canvas-element-side-handle-e",
            );
            await expect(
                handle,
                "The selected text element should show its right side handle.",
            ).toBeVisible({ timeout: slowed(15000) });
            const hint = frame.locator(`#${hintId}`);
            await expect(hint, "The hint should show.").toBeVisible({
                timeout: slowed(15000),
            });
            const handleBox: IBox = await handle.evaluate((h) => {
                const r = h.getBoundingClientRect();
                return {
                    left: r.left,
                    top: r.top,
                    right: r.right,
                    bottom: r.bottom,
                };
            });
            // The bubble and its pointer, which qtip draws outside the bubble's own box.
            const hintBox: IBox = await hint.evaluate((t) => {
                const rects = [
                    t,
                    ...Array.from(t.querySelectorAll(".qtip-tip")),
                ].map((e) => e.getBoundingClientRect());
                return {
                    left: Math.min(...rects.map((r) => r.left)),
                    top: Math.min(...rects.map((r) => r.top)),
                    right: Math.max(...rects.map((r) => r.right)),
                    bottom: Math.max(...rects.map((r) => r.bottom)),
                };
            });
            const words = (await hint.innerText()).slice(0, 40);
            expect(
                overlaps(handleBox, hintBox),
                `The hint "${words}…" (${JSON.stringify(hintBox)}) lies over its text element's right side handle (${JSON.stringify(handleBox)}).`,
            ).toBe(false);
            checked.push(words);
        }
        expect(
            checked.length,
            `No text element on the ${cover} showed a hint.`,
        ).toBeGreaterThan(0);
    });
}
