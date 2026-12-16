// Show Invisibles: while Ctrl+Shift+Space is held down in a text box, Bloom replaces each invisible
// character in the box (word joiner, zero width non-joiner, no-break space and the rest) with a
// symbol of its own, drawn in Bloom's SymChar font, and opens a bubble that names each kind of
// invisible character once. Letting go of any key puts the characters back
// (src/BloomBrowserUI/bookEdit/js/showInvisibles.ts, wired up in bloomEditing.ts).
//
// The keys are pressed for real, through Playwright's keyboard, because the box's keydown and keyup
// handlers are what the feature is; inserting text or sending events would not reach them.

import { expect, type Locator, type Page } from "@playwright/test";
import { editablePageFrame } from "./bookMaking";
import { slowed } from "../fixtures/slowMode";

/** One invisible character, as Show Invisibles shows it in a text box. */
export interface IShownInvisible {
    /** The kind of character, as Bloom names it, e.g. "Word Joiner". */
    name: string;
    /** The symbol that stands for it while the keys are held, e.g. "\uE078". */
    symbol: string;
    /** The font family the symbol is drawn in. */
    fontFamily: string;
}

/**
 * Hold Ctrl+Shift+Space down in a text box, as a person does to see the invisible characters in it.
 * The keys stay down until releaseShowInvisibles. `box` must have the focus, e.g. from clickInGroup.
 * Returns once the box shows at least one symbol for an invisible character, so the caller should
 * hold the keys only in a box that has some.
 */
export async function holdShowInvisibles(
    page: Page,
    box: Locator,
): Promise<void> {
    await expect(
        box,
        "Show Invisibles acts on the box that has the focus; click in the box first.",
    ).toBeFocused();
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.down("Space");
    await expect(
        invisiblesIn(box).first(),
        "Holding Ctrl+Shift+Space in the box showed no symbol for any invisible character.",
    ).toBeAttached({ timeout: slowed(15000) });
}

/**
 * Let go of the Space key that holdShowInvisibles holds down, with Ctrl and Shift still held, and
 * then of Ctrl and Shift. Letting go of any one key is meant to hide the symbols, so this checks
 * that they are gone before it lets go of the other two. Returns once the box shows no symbol for
 * an invisible character any more.
 */
export async function releaseShowInvisibles(
    page: Page,
    box: Locator,
): Promise<void> {
    await page.keyboard.up("Space");
    try {
        await expect(
            invisiblesIn(box),
            "Letting go of Space, with Ctrl and Shift still held, left the symbols for invisible characters in the box.",
        ).toHaveCount(0, { timeout: slowed(15000) });
    } finally {
        await page.keyboard.up("Shift");
        await page.keyboard.up("Control");
    }
}

/** The symbols for invisible characters that a text box shows now, in document order. */
export async function getShownInvisibles(
    box: Locator,
): Promise<IShownInvisible[]> {
    return invisiblesIn(box).evaluateAll((spans) =>
        spans.map((span) => ({
            name: span.getAttribute("data-name-of-invisible") ?? "",
            symbol: span.textContent ?? "",
            fontFamily: getComputedStyle(span).fontFamily,
        })),
    );
}

/**
 * Whether the page being edited has loaded the font that Show Invisibles draws its symbols in. A
 * symbol in a font that never loaded is drawn in a fallback font, which has no glyph for it.
 */
export async function isShowInvisiblesFontLoaded(page: Page): Promise<boolean> {
    return editablePageFrame(page).evaluate(async () => {
        await document.fonts.ready;
        return Array.from(document.fonts).some(
            (face) =>
                face.family.replace(/["']/g, "") === "SymChar" &&
                face.status === "loaded",
        );
    });
}

/**
 * The names in the bubbles that Show Invisibles opens on the page being edited, one per kind of
 * invisible character, as they show now. Bloom closes them two seconds after the last key or mouse
 * activity, so read them straight after holdShowInvisibles.
 */
export async function getShownInvisibleNames(page: Page): Promise<string[]> {
    const frame = editablePageFrame(page);
    const bubbles = frame.locator(".qtip:visible");
    return (await bubbles.allInnerTexts()).map((text) => text.trim());
}

function invisiblesIn(box: Locator): Locator {
    return box.locator("span.invisibles");
}
