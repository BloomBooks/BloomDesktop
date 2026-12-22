// Dragging the splitter between a page's picture and its text snaps it to the fixed fractions
// (¼, ⅓, ½, ⅔, ¾), to the split that fits the picture, and to the split of the previous page;
// elsewhere it moves in whole percents, and in tenths of a percent with no snapping while Ctrl
// is held. A double-click on the splitter takes the previous page's split. The snaps are made by
// makeSnaps and snapTo in lib/split-pane/split-pane.ts.
//
// Automates "Page Division Snap Points" (Test Case ID 289), on a horizontal division (a portrait
// page with the picture above the text) and on a vertical one (a landscape page with the picture
// beside the text).
//
// The page sizes are chosen so that no snap hides another: on an A5 page the "Square" snap falls
// on ⅔ and hides it (Square comes before the fixed fractions in makeSnaps). On a 16x9 portrait
// page and a Letter landscape page, Square and "Fit image" (for bird.png) lie between fractions.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { chooseImageFile } from "../helpers/images";
import { setPageSize } from "../helpers/pageSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "page-division-snap-points", languages: ["en"] },
});

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

// The split that the first page gets, by a Ctrl drag. It is away from every other snap of the
// second page, so that "Matches previous page" has a place of its own.
const kPreviousPagePercent = 42.4;

/** What the splitter shows and where it stands, in the percent that a person sees. */
interface ISplitterState {
    /** The lines of the splitter's label (data-splitter-label), trimmed. */
    label: string[];
    snapped: boolean;
    /** The share of the page that the first section (top or left) takes, from the splitter's style. */
    percent: number;
}

function splitPane(page: Page): Locator {
    return editablePageFrame(page).locator(".split-pane").first();
}

function splitter(page: Page): Locator {
    return splitPane(page).locator(":scope > .split-pane-divider");
}

async function readSplitter(page: Page): Promise<ISplitterState> {
    return splitter(page).evaluate((divider) => {
        const horizontal = divider.classList.contains("horizontal-divider");
        // The style holds the size of the second section: "bottom: 75%" or "right: 75%".
        const style = divider.getAttribute("style") ?? "";
        const match = style.match(
            horizontal ? /bottom:\s*([0-9.]+)%/ : /right:\s*([0-9.]+)%/,
        );
        return {
            label: (divider.getAttribute("data-splitter-label") ?? "")
                .split("\n")
                .map((line) => line.trim()),
            snapped: divider.classList.contains("snapped"),
            // Origami's own stylesheet puts a splitter with no size in its style at 50%.
            percent: match ? 100 - parseFloat(match[1]) : 50,
        };
    });
}

/**
 * Hold the mouse down on the splitter, the way a person starts to drag it. `moveTo` moves it so
 * that the line between the sections would be at `percent` of the pane (the percent the person
 * sees, from the top or the left), and returns what the splitter then shows; `release` lets go.
 */
async function grabSplitter(page: Page, withCtrl = false) {
    const pane = splitPane(page);
    await pane.scrollIntoViewIfNeeded({ timeout: slowed(30000) });
    const horizontal = await pane.evaluate((p) =>
        p.classList.contains("horizontal-percent"),
    );
    const paneBox = await pane.boundingBox();
    const box = await splitter(page).boundingBox();
    if (!paneBox || !box) throw new Error("The splitter is not drawn.");
    const start = horizontal ? paneBox.y : paneBox.x;
    const span = horizontal ? paneBox.height : paneBox.width;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    // Where the mouse is held, relative to the line between the sections, so that a move puts
    // the line itself where it is asked for.
    const line = start + ((await readSplitter(page)).percent / 100) * span;
    const grabOffset = (horizontal ? y : x) - line;
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (withCtrl) await page.keyboard.down("Control");
    return {
        moveTo: async (percent: number): Promise<ISplitterState> => {
            const at = start + (percent / 100) * span + grabOffset;
            await page.mouse.move(horizontal ? x : at, horizontal ? at : y, {
                steps: 4,
            });
            return readSplitter(page);
        },
        release: async (): Promise<void> => {
            await page.mouse.up();
            if (withCtrl) await page.keyboard.up("Control");
        },
    };
}

/** Drag the splitter to `percent` and let go; returns what it showed just before it was let go. */
async function dragSplitterTo(
    page: Page,
    percent: number,
    withCtrl = false,
): Promise<ISplitterState> {
    const grab = await grabSplitter(page, withCtrl);
    const shown = await grab.moveTo(percent);
    await grab.release();
    return shown;
}

/**
 * Drag the splitter to `percent` with Ctrl held, and check that it did not snap, that it showed
 * its place in tenths of a percent, and that it stayed where it was let go. The mouse moves in
 * whole pixels, so the place is `percent` to within a pixel (about 0.15% of these pages). Returns
 * the split, as the page now holds it.
 */
async function dragSplitterPreciselyTo(
    page: Page,
    percent: number,
    what: string,
): Promise<number> {
    const shown = await dragSplitterTo(page, percent, true);
    const split = (await readSplitter(page)).percent;
    expect(shown.snapped, `${what}: with Ctrl held, it should not snap.`).toBe(
        false,
    );
    expect(
        shown.label,
        `${what}: with Ctrl held, it should show its place in tenths of a percent.`,
    ).toEqual([`${Math.round(split * 10) / 10}%`]);
    expect(shown.label[0]).toMatch(/^\d+\.\d%$/);
    expect(
        Math.abs(split - percent),
        `${what}: it should stay where the Ctrl drag left it, about ${percent}%, and not move to a snap or a whole percent; it is at ${split}%.`,
    ).toBeLessThan(0.25);
    return split;
}

/**
 * Drag the splitter across the page, half a percent at a time, until its label names the snap
 * `name`, and let go there. Fails, listing what the label said on the way, when no place does.
 */
async function dragSplitterToNamedSnap(
    page: Page,
    name: string,
): Promise<ISplitterState> {
    const grab = await grabSplitter(page);
    const seen: string[] = [];
    try {
        for (let percent = 15; percent <= 85; percent += 0.5) {
            const shown = await grab.moveTo(percent);
            if (shown.label[0] === name) return shown;
            seen.push(`${percent}: ${shown.label.join(" / ")}`);
        }
    } finally {
        await grab.release();
    }
    throw new Error(
        `Dragging the splitter from 15% to 85% of the page never snapped to "${name}". ` +
            `It showed: ${seen.join("; ")}`,
    );
}

/**
 * How far the picture falls short of filling its picture area, as the larger of the two shares
 * (across and down) of the area that it leaves empty. 0 when the picture fills the area exactly.
 */
async function pictureGapInItsArea(page: Page): Promise<number> {
    return editablePageFrame(page)
        .locator(".bloom-canvas")
        .first()
        .evaluate((canvas) => {
            const picture = canvas.querySelector(".bloom-backgroundImage");
            if (!picture)
                throw new Error("The picture area has no background picture.");
            const area = canvas.getBoundingClientRect();
            const box = picture.getBoundingClientRect();
            return Math.max(
                Math.abs(area.width - box.width) / area.width,
                Math.abs(area.height - box.height) / area.height,
            );
        });
}

const kFractions = [
    { symbol: "¼", percent: 25, shown: "25%" },
    { symbol: "⅓", percent: 100 / 3, shown: "33.3%" },
    { symbol: "½", percent: 50, shown: "50%" },
    { symbol: "⅔", percent: 200 / 3, shown: "66.7%" },
    { symbol: "¾", percent: 75, shown: "75%" },
];

for (const { division, pageSize, template } of [
    {
        division: "horizontal division of a portrait page",
        pageSize: "Device16x9Portrait",
        template: "Basic Text & Image",
    },
    {
        division: "vertical division of a landscape page",
        pageSize: "LetterLandscape",
        template: "Image on Left",
    },
]) {
    test(`the page division snaps, moves in whole percents and in tenths with Ctrl, and matches the previous page on a ${division} [Test Case ID 289]`, async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await setPageSize(page, pageSize);
        await addPage(page, template, 2);
        const [previousPage, thisPage] = await getContentPages(page);

        // Give the first page a split of its own, in tenths of a percent with Ctrl.
        await goToPage(page, previousPage.id);
        const previousSplit = await dragSplitterPreciselyTo(
            page,
            kPreviousPagePercent,
            "The first page's splitter",
        );
        const previousSplitShown = `${Math.round(previousSplit * 10) / 10}%`;

        await goToPage(page, thisPage.id);
        await chooseImageFile(page, fixtureImage("bird.png"));

        // Verify: snap points at 25%, 33%, 50%, 66.7% and 75%.
        for (const fraction of kFractions) {
            // Aim a little short of the snap, as a hand would. (Short, because on the landscape
            // page the Square snap, which wins over the fractions, reaches down to 75.5%.)
            const shown = await dragSplitterTo(page, fraction.percent - 0.5);
            expect(
                shown,
                `Dragging the splitter near ${fraction.shown} should snap to ${fraction.symbol}.`,
            ).toMatchObject({
                label: [fraction.symbol, fraction.shown],
                snapped: true,
            });
            expect((await readSplitter(page)).percent).toBeCloseTo(
                fraction.percent,
                3,
            );
        }

        // Verify: away from the snaps, the percentage is a whole number.
        const loose = await dragSplitterTo(page, 45.4);
        expect(loose.snapped).toBe(false);
        expect(
            loose.label,
            "Away from every snap, the splitter should show a whole percent.",
        ).toEqual(["45%"]);
        expect((await readSplitter(page)).percent).toBe(45);

        // Verify: with Ctrl the percentage is in tenths, and a place inside a snap's reach
        // (¼ here) does not snap.
        await dragSplitterPreciselyTo(
            page,
            25.6,
            "The splitter beside the ¼ snap",
        );

        // Verify: a snap point that fits the picture.
        // At ½ the picture's area has another shape than the picture, which leaves a gap.
        await dragSplitterTo(page, 50 - 0.5);
        await expect
            .poll(() => pictureGapInItsArea(page), {
                message:
                    "At ½ the picture should not fill its area, or Fit image would have nothing to do.",
            })
            .toBeGreaterThan(0.05);
        const fit = await dragSplitterToNamedSnap(page, "Fit image");
        expect(fit.snapped).toBe(true);
        // Within 1.5%: the picture's area is a few pixels off the picture's shape even then
        // (2.5 pixels of about 300 on the portrait page).
        await expect
            .poll(() => pictureGapInItsArea(page), {
                message:
                    "Once the splitter snaps to Fit image, the picture should fill its area across and down.",
            })
            .toBeLessThanOrEqual(0.015);

        // Verify: a snap point that matches the previous page.
        const matched = await dragSplitterToNamedSnap(
            page,
            "🠈 Matches previous page",
        );
        expect(matched.label[1]).toBe(previousSplitShown);
        expect((await readSplitter(page)).percent).toBeCloseTo(
            previousSplit,
            2,
        );

        // Test double-click to match the previous page's split.
        await dragSplitterTo(page, 25 - 0.5);
        expect((await readSplitter(page)).percent).toBeCloseTo(25, 3);
        await splitter(page).dblclick();
        await expect
            .poll(async () => (await readSplitter(page)).percent, {
                message:
                    "A double-click on the splitter should give the page the previous page's split.",
            })
            .toBeCloseTo(previousSplit, 2);
        // A double-click names the snap but, unlike a drag, does not show the percent
        // (mousedblclickHandler in split-pane.ts).
        expect((await readSplitter(page)).label).toEqual([
            "🠈 Matches previous page",
        ]);
    });
}
