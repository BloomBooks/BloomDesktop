// Drive the Edit tab's "Change Layout" mode, which is Bloom's own name for origami: the page's
// sections, the "+" buttons that split them, and the list of types an empty section offers.
//
// The sections are in the page's own iframe. The toggle is in the bar of controls above that frame,
// in the Edit tab's own document.
//
// The type list is found by each link's `data-i18n` key rather than by the word it shows, because
// origami localizes those words.

import { expect, type Locator, type Page } from "@playwright/test";
import {
    abovePageControls,
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    waitForEditablePage,
    type IBookPage,
} from "./bookMaking";
import { waitForTableAttached } from "./tables";
import { slowed } from "../fixtures/slowMode";

/** The types origami offers an empty section, by the i18n key each link carries. */
const TYPE_KEY = {
    image: "EditTab.CustomPage.Image",
    canvas: "EditTab.CustomPage.Canvas",
    video: "EditTab.CustomPage.Video",
    text: "EditTab.CustomPage.Text",
    widget: "EditTab.CustomPage.HtmlWidget",
    table: "EditTab.CustomPage.Table",
} as const;

/** A type a section can be made into. */
export type SectionType = keyof typeof TYPE_KEY;

/** Which edge to split a section from, as origami's own "+" buttons are named. */
export type SplitEdge = "left" | "right" | "top" | "bottom";

/**
 * The Change Layout switch with its label, which the Edit tab draws above a page that allows a
 * custom layout, in the bar of controls above the page frame.
 */
export function changeLayoutSwitch(page: Page): Locator {
    return abovePageControls(page).locator(".change-layout-mode-toggle");
}

/** Whether the bar of controls above the page is showing the Change Layout switch. */
export async function isChangeLayoutSwitchShowing(
    page: Page,
): Promise<boolean> {
    return changeLayoutSwitch(page).isVisible();
}

/** True when the page being edited is in Change Layout mode. */
export async function isChangeLayoutMode(page: Page): Promise<boolean> {
    return (
        (await editablePageFrame(page)
            .locator(".marginBox.origami-layout-mode")
            .count()) > 0
    );
}

/**
 * Turn Change Layout mode on or off, by clicking the same label a person clicks, and wait until the
 * page has rebuilt itself accordingly. Does nothing when it is already the way asked.
 *
 * Leaving the mode is what makes origami write its changes into the page, so a test that changed
 * the layout has to come back out before asking what the page holds.
 */
export async function setChangeLayoutMode(
    page: Page,
    on: boolean,
): Promise<void> {
    if ((await isChangeLayoutMode(page)) === on) return;
    // The switch's root is the label element that holds the switch and its words.
    const label = changeLayoutSwitch(page);
    if ((await label.count()) === 0)
        throw new Error(
            "The Edit tab is not offering a Change Layout switch, so this page does not allow a " +
                "custom layout. Origami is only offered for a page whose template is a customPage.",
        );
    // Leaving the mode is not finished when the mode is off. Origami saves the page and asks
    // Bloom to rebuild it, and until that rebuild lands the page is the one
    // layout mode left behind: its text boxes have had contentEditable taken off them (see
    // setupLayoutMode in origami.ts), so anything typed goes nowhere and anything measured is
    // about to be replaced. The rebuilt page is a new element, so mark the current one, in a
    // property that is not markup and so cannot be saved into the book, and wait for a page
    // element that does not carry the mark. (A text box is not a usable signal: a page whose
    // sections are all pictures or videos has none.) With all pages showing, the rebuilt page comes in a
    // new iframe that takes over the name "page" (see loadPageIntoFrame in pageFrame.ts), so the
    // frame is looked up again each time rather than held.
    const pageElement = () =>
        editablePageFrame(page).locator(".bloom-page").first();
    if (!on)
        await pageElement().evaluate((el) => {
            (
                el as unknown as { __e2eBeforeLeavingLayoutMode: boolean }
            ).__e2eBeforeLeavingLayoutMode = true;
        });
    await label.click();
    await expect
        .poll(async () => isChangeLayoutMode(page), {
            timeout: slowed(30000),
            message:
                `Clicking the Change Layout switch did not turn the mode ` +
                `${on ? "on" : "off"}.`,
        })
        .toBe(on);
    if (!on) {
        await expect
            .poll(
                async () =>
                    pageElement()
                        .evaluate(
                            (el) =>
                                !(
                                    el as unknown as {
                                        __e2eBeforeLeavingLayoutMode?: boolean;
                                    }
                                ).__e2eBeforeLeavingLayoutMode,
                        )
                        .catch(() => false),
                {
                    timeout: slowed(60000),
                    message:
                        "Bloom did not rebuild the page after Change Layout mode was turned off.",
                },
            )
            .toBe(true);
        await waitForEditablePage(page);
    }
}

/**
 * Every section of the page being edited, in document order. Origami's own name for one of these is
 * a split-pane component.
 */
export function sections(page: Page): Locator {
    return editablePageFrame(page).locator(".split-pane-component-inner");
}

/**
 * The types the section at `sectionIndex` is offering. Empty for a section that already holds
 * something, because origami takes the list away as soon as it does.
 */
export async function getSectionTypesOffered(
    page: Page,
    sectionIndex = 0,
): Promise<SectionType[]> {
    const keys = await sections(page)
        .nth(sectionIndex)
        .locator(".selector-links a[data-i18n]")
        .evaluateAll((links) =>
            links.map((link) => link.getAttribute("data-i18n") ?? ""),
        );
    return (Object.keys(TYPE_KEY) as SectionType[]).filter((type) =>
        keys.includes(TYPE_KEY[type]),
    );
}

/**
 * The index of the first section that is offering its list of types, which is the first section
 * with nothing in it yet. Requires Change Layout mode. Throws when every section already holds
 * something; the error says how many sections the page has.
 */
export async function findEmptySection(page: Page): Promise<number> {
    const count = await sections(page).count();
    for (let index = 0; index < count; index++)
        if ((await getSectionTypesOffered(page, index)).length > 0)
            return index;
    throw new Error(
        `None of the page's ${count} sections is empty: none offers a list of types. ` +
            `Is the page in Change Layout mode?`,
    );
}

/**
 * What the Table entry of a section's type chooser looks like. The entry has three possible
 * states, and they mean different things (see createTableSelector in origami.ts): missing
 * altogether when the table feature is not visible, dimmed and badged when it is visible but
 * the collection's subscription tier is below the one tables need, and an ordinary link when
 * tables can be made.
 */
export interface ITableSectionTypeOffer {
    /** True when the word "Table" is in the section's list of types at all. */
    offered: boolean;
    /** True when the entry is dimmed and carries the subscription badge. */
    needsSubscription: boolean;
    /** The entry's opacity, which is what the dimming amounts to. 1 when it is not dimmed. */
    opacity: number;
}

/** The Table entry, and its badge, inside one section's list of types. */
function tableTypeEntry(page: Page, sectionIndex: number): Locator {
    return sections(page)
        .nth(sectionIndex)
        .locator(`.selector-links a[data-i18n="${TYPE_KEY.table}"]`);
}

/**
 * Read the state of the Table entry in the section at `sectionIndex`. Requires Change Layout mode
 * and a section with nothing in it yet, which is the only state in which origami offers the list.
 */
export async function getTableSectionTypeOffer(
    page: Page,
    sectionIndex = 0,
): Promise<ITableSectionTypeOffer> {
    const link = tableTypeEntry(page, sectionIndex);
    if ((await link.count()) === 0)
        return { offered: false, needsSubscription: false, opacity: 1 };
    const state = await link.first().evaluate((element) => ({
        // The class origami puts on the entry when the tier is too low, and the badge beside it.
        dimmed: element.classList.contains("origami-featureNeedsSubscription"),
        opacity: Number.parseFloat(getComputedStyle(element).opacity),
        badges:
            element.parentElement?.querySelectorAll(".subscription-badge")
                .length ?? 0,
    }));
    return {
        offered: true,
        needsSubscription: state.dimmed && state.badges > 0,
        opacity: state.opacity,
    };
}

/**
 * Click the Table entry in the section at `sectionIndex` without expecting the section to become a
 * table. That is what a person gets below the tier tables need: the entry is dimmed and clicking
 * it only explains itself. Use chooseSectionType when the click should actually make a table.
 */
export async function clickTableSectionType(
    page: Page,
    sectionIndex = 0,
): Promise<void> {
    const link = tableTypeEntry(page, sectionIndex);
    if ((await link.count()) === 0)
        throw new Error(
            `Section ${sectionIndex} does not offer the "table" type at all, so there is ` +
                `nothing to click. It offers: ` +
                `${(await getSectionTypesOffered(page, sectionIndex)).join(", ") || "(nothing)"}.`,
        );
    await link.first().click();
}

/**
 * Make the section at `sectionIndex` hold `type`, by clicking that word in its list of types, and
 * wait until the list has gone.
 *
 * Requires Change Layout mode, and a section with nothing in it yet: that is the only state in
 * which origami offers the list.
 */
export async function chooseSectionType(
    page: Page,
    type: SectionType,
    sectionIndex = 0,
): Promise<void> {
    const section = sections(page).nth(sectionIndex);
    const link = section.locator(
        `.selector-links a[data-i18n="${TYPE_KEY[type]}"]`,
    );
    if ((await link.count()) === 0) {
        const offered = await getSectionTypesOffered(page, sectionIndex);
        throw new Error(
            `Section ${sectionIndex} does not offer the "${type}" type. It offers: ` +
                `${offered.join(", ") || "(nothing, so it already holds something)"}.`,
        );
    }
    await link.click();
    await expect(
        section.locator(".selector-links"),
        `Choosing the "${type}" type left the list of types in place, so origami did not take it.`,
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/**
 * Split the section at `sectionIndex` in two, by pressing the "+" on one of its edges, and wait
 * until the page has more sections than it had.
 *
 * Requires Change Layout mode. Which edge decides where the new, empty section goes.
 */
export async function splitSection(
    page: Page,
    edge: SplitEdge,
    sectionIndex = 0,
): Promise<void> {
    const before = await sections(page).count();
    const section = sections(page).nth(sectionIndex);
    // The "+" buttons are drawn only while the pointer is over the section they belong to, so
    // bring it there first, which is also what a person does.
    await section.hover({ timeout: slowed(30000) });
    const button = section
        .locator(`.origami-controls a.button.add-${edge}`)
        .first();
    await button.waitFor({ state: "visible", timeout: slowed(30000) });
    await button.click();
    await expect
        .poll(async () => sections(page).count(), {
            timeout: slowed(30000),
            message:
                `Pressing the "+" on the ${edge} edge did not split section ` +
                `${sectionIndex}.`,
        })
        .toBeGreaterThan(before);
}

/**
 * Add a page made from Bloom's "Custom" template, show it, and make its one empty section a text
 * box through Change Layout, the way a person sets up a custom page. Returns the new page.
 */
export async function addCustomTextPage(page: Page): Promise<IBookPage> {
    const before = new Set((await getContentPages(page)).map((p) => p.id));
    await addPage(page, "Custom");
    const added = (await getContentPages(page)).find((p) => !before.has(p.id));
    if (!added)
        throw new Error("Adding a Custom page did not add a content page.");
    await goToPage(page, added.id);
    await setChangeLayoutMode(page, true);
    await chooseSectionType(page, "text");
    await setChangeLayoutMode(page, false);
    return added;
}

/**
 * Add a section of `type` on the `edge` side of the section at `sectionIndex`, the way a person
 * does in Change Layout: turn the mode on, split that section from that edge, choose the type for
 * the empty half, and turn the mode off. The page must allow a custom layout, such as one added
 * with addPage(page, "Just Text"), and have no empty section yet.
 */
export async function addSectionInChangeLayout(
    page: Page,
    edge: SplitEdge,
    type: SectionType,
    sectionIndex = 0,
): Promise<void> {
    await setChangeLayoutMode(page, true);
    await splitSection(page, edge, sectionIndex);
    // Origami offers the list of types only for a section with nothing in it yet.
    await chooseSectionType(page, type, await findEmptySection(page));
    await setChangeLayoutMode(page, false);
}

/**
 * Add a table beside what the page being edited already holds, on its `edge` side (above it by
 * default), with addSectionInChangeLayout. Returns once the page has been rebuilt and the table
 * is ready to use.
 */
export async function addTableInChangeLayout(
    page: Page,
    edge: SplitEdge = "top",
    sectionIndex = 0,
): Promise<void> {
    await addSectionInChangeLayout(page, edge, "table", sectionIndex);
    await waitForTableAttached(page);
}

/** What a section holds, as origami's type list names it, or "empty" for a section with no type yet. */
export type SectionContent = SectionType | "empty";

/** One section of the page being edited: what it holds and where it is drawn. */
export interface ISectionDescription {
    content: SectionContent;
    /** Where the section is drawn, in the coordinates that Playwright's mouse uses. */
    rect: { x: number; y: number; width: number; height: number };
    /** The file name in the src of the section's picture, when it holds a picture or a canvas. */
    imageFile?: string;
    /** The section's text, when it holds a text box. */
    text?: string;
}

/**
 * Every section of the page being edited, in document order, with what each holds and where it is
 * drawn. The content is read from the element origami put in the section (see the click handlers
 * of createTypeSelectors in origami.ts), so it does not depend on Change Layout mode. A Canvas
 * section is a bloom-canvas that carries the Canvas tool's id; an Image section is one that does
 * not.
 */
export async function describeSections(
    page: Page,
): Promise<ISectionDescription[]> {
    const all = sections(page);
    const count = await all.count();
    const result: ISectionDescription[] = [];
    for (let index = 0; index < count; index++) {
        const section = all.nth(index);
        const found = await section.evaluate((inner) => {
            const child = (selector: string) =>
                inner.querySelector(`:scope > ${selector}`);
            const canvas = child(".bloom-canvas");
            let content = "empty";
            if (canvas?.getAttribute("data-tool-id") === "canvas")
                content = "canvas";
            else if (canvas) content = "image";
            else if (child(".bloom-videoContainer")) content = "video";
            else if (child(".bloom-widgetContainer")) content = "widget";
            else if (child(".bloom-table")) content = "table";
            else if (child(".bloom-translationGroup")) content = "text";
            const src = canvas?.querySelector("img")?.getAttribute("src");
            const editable = child(".bloom-translationGroup")?.querySelector(
                ".bloom-editable.bloom-visibility-code-on",
            ) as HTMLElement | null;
            return {
                content,
                imageFile: src
                    ? decodeURIComponent(src.split("?")[0].split("/").pop()!)
                    : undefined,
                text: editable ? editable.innerText.trim() : undefined,
            };
        });
        const rect = await section.boundingBox();
        if (!rect)
            throw new Error(
                `Section ${index} of ${count} is not drawn, so there is no place to report for it.`,
            );
        result.push({
            ...found,
            content: found.content as SectionContent,
            rect,
        });
    }
    return result;
}

/**
 * The splits of the page being edited, in document order, each written the way readBook writes a
 * saved page's `layout`: the orientation and the size origami has recorded on each half. So what
 * this returns after a splitter is dragged is what the saved page's `layout` should hold.
 */
export async function getSplitLayout(page: Page): Promise<string[]> {
    return editablePageFrame(page)
        .locator(".split-pane")
        .evaluateAll((splits) =>
            splits.map((split) => {
                const horizontal =
                    split.classList.contains("horizontal-percent");
                const sizeOf = (position: string) =>
                    split
                        .querySelector(
                            `:scope > .split-pane-component.position-${position}`,
                        )
                        ?.getAttribute("style") ?? "";
                return horizontal
                    ? `horizontal ${sizeOf("top")} | ${sizeOf("bottom")}`
                    : `vertical ${sizeOf("left")} | ${sizeOf("right")}`;
            }),
        );
}

/**
 * Drag the splitter of the split that `section` is one half of, by `dx` and `dy` pixels, the way a
 * person drags it with the mouse. Origami draws that splitter as a split-pane-divider beside the
 * section (getSplitPaneDividerHtml in origami.ts); a horizontal split's splitter moves up and down
 * and a vertical split's left and right. Returns once the mouse is up; the caller measures what moved.
 */
export async function dragSplitterOf(
    page: Page,
    section: Locator,
    dx: number,
    dy: number,
): Promise<void> {
    const divider = section.locator(
        "xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' split-pane-component ')][1]" +
            "/../div[contains(concat(' ', normalize-space(@class), ' '), ' split-pane-divider ')]",
    );
    if ((await divider.count()) !== 1)
        throw new Error(
            `Expected the section to be one half of a split with one splitter, but found ` +
                `${await divider.count()} splitters beside it.`,
        );
    await divider.scrollIntoViewIfNeeded({ timeout: slowed(30000) });
    const box = await divider.boundingBox();
    if (!box) throw new Error("The splitter beside the section is not drawn.");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 12 });
    await page.mouse.up();
}
