import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What Bloom would say about the FlowText feature. A test sets this before it renders.
let featureStatus:
    | { enabled: boolean; visible: boolean; localizedTier: string }
    | undefined;

vi.mock("../../react_components/featureStatus", () => ({
    useGetFeatureStatus: () => featureStatus,
    useGetFeatureAvailabilityMessage: () => "a subscription is needed",
    openBloomSubscriptionSettings: () => undefined,
}));

// The offer calls into C# when it is taken; nothing here has a Bloom to call.
const createPagesCalls: HTMLElement[] = [];
vi.mock("../flowText/flowCreatePagesButton", async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import("../flowText/flowCreatePagesButton")
        >();
    return {
        ...actual,
        createPagesFor: (editable: HTMLElement) => {
            createPagesCalls.push(editable);
            return Promise.resolve();
        },
    };
});

import {
    getCreatePagesButtonLabel,
    hasCreatePagesButton,
    hasOverflowPanel,
    kOverflowPanelClass,
    kOverflowPanelTestId,
    removeOverflowPanels,
    updateOverflowPanels,
} from "./overflowPanel";
import { kFlowDrawingTestId } from "../flowText/flowDrawing";
import {
    kCreatePagesButtonEnglish,
    kCreatePagesButtonTestId,
    kOverflowStartClass,
} from "../flowText/flowConstants";
import { kSideBubbleClass } from "../flowText/flowSideBubble";
import { setFlowTextAvailableForTesting } from "../flowText/flowTextAvailable";

const kWarning = "This box has more text than will fit";
const kScrollingIsFine =
    "The reader will need to scroll to read all of this. This is fine.";
const kIfYouWant = "If you want, you can";

/**
 * A page of one translation group per box, inside the zoom container the real edit page has,
 * which is where the panels are placed. `overfull` says which boxes hold more than they show:
 * that is the class the overflow checker puts on such a box, and, on a page that lays text out
 * in pages, the mark that says where the text stops fitting.
 */
function makePage(
    boxes: { text: string; overfull?: boolean }[],
    pageClasses = "",
) {
    const scalingContainer = document.createElement("div");
    scalingContainer.id = "page-scaling-container";

    const page = document.createElement("div");
    page.className = `bloom-page ${pageClasses}`.trim();
    page.id = "page-1";
    const marginBox = document.createElement("div");
    marginBox.className = "marginBox";
    page.appendChild(marginBox);

    boxes.forEach((spec) => {
        const group = document.createElement("div");
        group.className = "bloom-translationGroup";
        const editable = document.createElement("div");
        editable.className =
            "bloom-editable normal-style bloom-visibility-code-on";
        editable.setAttribute("lang", "en");
        editable.setAttribute("contenteditable", "true");
        const paragraph = document.createElement("p");
        paragraph.textContent = spec.text;
        if (spec.overfull) {
            editable.classList.add("overflow");
            if (!pageClasses) {
                const marker = document.createElement("span");
                marker.className = kOverflowStartClass;
                marker.textContent = "‌";
                paragraph.appendChild(marker);
            }
        }
        editable.appendChild(paragraph);
        group.appendChild(editable);
        marginBox.appendChild(group);
    });

    scalingContainer.appendChild(page);
    document.body.appendChild(scalingContainer);
    return page;
}

function box(page: HTMLElement, index = 0): HTMLElement {
    return page.querySelectorAll<HTMLElement>(".bloom-editable")[index];
}

/** The panels showing. They are beside the page, not in it, so this asks the document. */
function panels(): HTMLElement[] {
    return Array.from(
        document.querySelectorAll<HTMLElement>(`.${kOverflowPanelClass}`),
    );
}

function offerButton(): HTMLElement | null {
    return document.querySelector<HTMLElement>(
        `[data-testid="${kCreatePagesButtonTestId}"]`,
    );
}

/** Let the effects the panel runs when it is rendered settle. */
async function flushRender(): Promise<void> {
    for (let tick = 0; tick < 5; tick++) {
        await Promise.resolve();
    }
}

describe("overflowPanel", () => {
    beforeEach(() => {
        // The collection may use flow text; nothing here has a Bloom to ask.
        setFlowTextAvailableForTesting(true);
        featureStatus = { enabled: true, visible: true, localizedTier: "Pro" };
        createPagesCalls.length = 0;
        removeOverflowPanels(document);
        document.body.innerHTML = "";
    });

    afterEach(() => {
        removeOverflowPanels(document);
        document.body.innerHTML = "";
    });

    describe("which boxes wear a panel", () => {
        it("gives a panel to a box that holds more than it shows", () => {
            const page = makePage([{ text: "more than fits", overfull: true }]);

            updateOverflowPanels(page);

            expect(panels().length).toBe(1);
            expect(hasOverflowPanel(box(page))).toBe(true);
            expect(panels()[0].textContent).toContain(kWarning);
        });

        it("gives no panel to a box whose text fits", () => {
            const page = makePage([{ text: "short" }]);

            updateOverflowPanels(page);

            expect(panels().length).toBe(0);
        });

        it("takes the panel away when the box stops being overfull", () => {
            const page = makePage([{ text: "more than fits", overfull: true }]);
            updateOverflowPanels(page);
            expect(panels().length).toBe(1);

            box(page).classList.remove("overflow");
            updateOverflowPanels(page);

            expect(panels().length).toBe(0);
            expect(hasOverflowPanel(box(page))).toBe(false);
        });

        it("removeOverflowPanels takes every panel away", () => {
            const page = makePage([{ text: "more than fits", overfull: true }]);
            updateOverflowPanels(page);

            removeOverflowPanels(page);

            expect(panels().length).toBe(0);
        });

        it("is a bloom-ui panel of the side-bubble family, beside the page", () => {
            const page = makePage([{ text: "more than fits", overfull: true }]);

            updateOverflowPanels(page);

            const panel = panels()[0];
            expect(panel.classList.contains("bloom-ui")).toBe(true);
            expect(panel.classList.contains(kSideBubbleClass)).toBe(true);
            expect(panel.getAttribute("contenteditable")).toBe("false");
            expect(panel.getAttribute("data-testid")).toBe(
                kOverflowPanelTestId,
            );
            // Beside the page, in the container that carries the page zoom, not in the page:
            // nothing it does can reach what Bloom saves.
            expect(panel.parentElement?.id).toBe("page-scaling-container");
            expect(page.contains(panel)).toBe(false);
        });

        it("says which box of the page it is about, because it is not inside one", () => {
            const page = makePage([
                { text: "short" },
                { text: "more than fits", overfull: true },
            ]);

            updateOverflowPanels(page);

            expect(panels()[0].getAttribute("data-overflow-panel-box")).toBe(
                "1",
            );
            expect(panels()[0].getAttribute("data-overflow-panel-lang")).toBe(
                "en",
            );
        });
    });

    describe("the offer to make pages", () => {
        it("offers when the box is where a run of text ends and the subscription allows it", async () => {
            const page = makePage([{ text: "more than fits", overfull: true }]);

            updateOverflowPanels(page);
            await flushRender();

            expect(hasCreatePagesButton(box(page))).toBe(true);
            expect(getCreatePagesButtonLabel(box(page))).toContain(
                kCreatePagesButtonEnglish,
            );
            expect(offerButton()?.getAttribute("aria-disabled")).toBe("false");
            // The button wears the drawing of text flowing on, above its words.
            expect(
                offerButton()?.querySelector(
                    `[data-testid="${kFlowDrawingTestId}"]`,
                ),
            ).not.toBe(null);
        });

        it("offers it disabled, with the subscription badge, when the tier does not cover it", async () => {
            featureStatus = {
                enabled: false,
                visible: true,
                localizedTier: "Pro",
            };
            const page = makePage([{ text: "more than fits", overfull: true }]);

            updateOverflowPanels(page);
            await flushRender();

            expect(
                hasCreatePagesButton(box(page)),
                "The author has to see what the feature would do for them.",
            ).toBe(true);
            expect(offerButton()?.getAttribute("aria-disabled")).toBe("true");
            // The badge is the wrapper's, which is how Bloom marks every affordance a
            // subscription would unlock.
            expect(panels()[0].querySelector("img[src*='badge']")).not.toBe(
                null,
            );

            offerButton()?.click();

            expect(
                createPagesCalls,
                "A disabled offer must not be takeable.",
            ).toEqual([]);
        });

        it("says nothing about the offer when the flow-text feature is off", async () => {
            featureStatus = {
                enabled: false,
                visible: false,
                localizedTier: "Pro",
            };
            const page = makePage([{ text: "more than fits", overfull: true }]);

            updateOverflowPanels(page);
            await flushRender();

            expect(hasCreatePagesButton(box(page))).toBe(false);
            expect(panels()[0].textContent).toContain(kWarning);
        });

        it("clicking the offer is what takes it", async () => {
            const page = makePage([{ text: "more than fits", overfull: true }]);
            updateOverflowPanels(page);
            await flushRender();

            offerButton()?.click();

            expect(createPagesCalls).toEqual([box(page)]);
        });
    });

    describe("a layout the reader scrolls", () => {
        it("says the scrolling is fine rather than warning", async () => {
            const page = makePage(
                [{ text: "more than fits", overfull: true }],
                "Device16x9Portrait",
            );

            updateOverflowPanels(page);
            await flushRender();

            const panel = panels()[0];
            expect(panel.textContent).toContain(kScrollingIsFine);
            expect(panel.textContent).not.toContain(kWarning);
            // Nothing is wrong here, so the panel leads with the drawing of text flowing on
            // rather than with the warning icon.
            expect(panel.querySelector("img[src*='Attention']")).toBe(null);
            expect(
                panel.querySelector(`[data-testid="${kFlowDrawingTestId}"]`),
            ).not.toBe(null);
        });

        it("still offers to make pages, as something the author may want", async () => {
            const page = makePage(
                [{ text: "more than fits", overfull: true }],
                "Device16x9Portrait",
            );

            updateOverflowPanels(page);
            await flushRender();

            expect(panels()[0].textContent).toContain(kIfYouWant);
            expect(hasCreatePagesButton(box(page))).toBe(true);
        });

        it("says nothing at all about a box whose text fits", () => {
            const page = makePage([{ text: "short" }], "Device16x9Portrait");

            updateOverflowPanels(page);

            expect(panels().length).toBe(0);
        });
    });
});
