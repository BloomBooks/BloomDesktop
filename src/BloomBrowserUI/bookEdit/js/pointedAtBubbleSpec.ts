import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import $ from "jquery";
import "../../lib/jquery.qtip.js"; // puts qtip into $.fn
import BloomHintBubbles from "./BloomHintBubbles";
import bloomQtipUtils from "./bloomQtipUtils";
import BloomSourceBubbles from "../sourceBubbles/BloomSourceBubbles";

// Which bubble is in front where bubbles overlap (BL-17547). jsdom has no layout, so these check
// which bubble has the class that qtipOverrides.less puts in front of the others.
describe("the bubble the user points at", () => {
    beforeEach(async () => {
        document.body.innerHTML = `
            <div id="page-scaling-container">
                <div class="bloom-translationGroup" id="withLink"></div>
                <div class="bloom-translationGroup" id="withoutLink"></div>
                <div class="bloom-translationGroup" id="withSource"></div>
            </div>`;
        await makeHintBubble("withLink", "<a href='#'>padlock</a>", true);
        await makeHintBubble("withoutLink", "Just a hint", false);
    });
    afterEach(() => {
        $(".bloom-translationGroup").qtip("destroy");
        document.body.innerHTML = "";
    });

    async function makeHintBubble(
        id: string,
        content: string,
        hasLink: boolean,
    ) {
        (
            BloomHintBubbles as unknown as {
                makeHintBubbleCore: (
                    target: JQuery,
                    whatToSay: string,
                    shouldShowAlways: boolean,
                    additionalClasses: string,
                    bubbleContainsALink: boolean,
                ) => void;
            }
        ).makeHintBubbleCore($(`#${id}`), content, true, "", hasLink);
        await waitForBubble(id);
    }

    // qtip makes a bubble a moment after it is asked to.
    const waitForBubble = (id: string) =>
        vi.waitFor(() => expect(bubbleOf(id)).toBeTruthy());

    const bubbleOf = (id: string) =>
        document.getElementById($(`#${id}`).attr("aria-describedby") ?? "")!;

    const pointAt = (element: Element) => $(element).trigger("mouseenter");

    const bubblesInFront = () =>
        Array.from(document.querySelectorAll(".pointed-at-tooltip"));

    it("comes to the front when it has something to click, from its box or from the bubble", () => {
        expect(bubblesInFront()).toEqual([]);

        pointAt(document.getElementById("withLink")!);
        expect(bubblesInFront()).toEqual([bubbleOf("withLink")]);

        pointAt(document.getElementById("withoutLink")!);
        expect(bubblesInFront()).toEqual([]);

        pointAt(bubbleOf("withLink"));
        expect(bubblesInFront()).toEqual([bubbleOf("withLink")]);

        pointAt(bubbleOf("withoutLink"));
        expect(bubblesInFront()).toEqual([]);
    });

    it("follows the box's new bubble when it gets one in place of the old", async () => {
        $("#withoutLink").qtip("destroy");
        await makeHintBubble("withoutLink", "<a href='#'>A link now</a>", true);
        pointAt(document.getElementById("withLink")!);

        pointAt(document.getElementById("withoutLink")!);
        expect(bubblesInFront()).toEqual([bubbleOf("withoutLink")]);
    });

    it("stays in front while the pointer is over it, though a box gets the focus", () => {
        const bubble = bubbleOf("withLink");
        pointAt(bubble);
        // jsdom has no pointer, so nothing matches :hover there.
        const hover = vi.spyOn(bubble, "matches").mockReturnValue(true);
        // What BloomField does when a box gets the focus.
        bloomQtipUtils.takeBubbleFromFront();
        expect(bubblesInFront()).toEqual([bubble]);

        hover.mockReturnValue(false);
        bloomQtipUtils.takeBubbleFromFront();
        expect(bubblesInFront()).toEqual([]);
    });

    it("gives way to a source bubble", async () => {
        const source = $(
            "<div><nav><ul><li id='fr'><a class='sourceTextTab' href='#fr'>français</a></li></ul></nav><div class='source-text' lang='fr'><p>Bonjour</p></div></div>",
        );
        BloomSourceBubbles.MakeSourceBubblesIntoQtips(
            document.getElementById("withSource")!,
            source,
            undefined,
            false,
            true,
        );
        await waitForBubble("withSource");
        pointAt(document.getElementById("withLink")!);
        expect(bubblesInFront()).toEqual([bubbleOf("withLink")]);

        pointAt(bubbleOf("withSource"));
        expect(bubblesInFront()).toEqual([]);
    });
});
