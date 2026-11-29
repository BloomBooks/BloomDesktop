// Each style keeps its own settings: Characters and Paragraph settings made in the Format dialog go
// to the box's current style, so switching the box to another style shows that style's settings,
// and switching back brings the first style's settings back. Covered for Normal, for Heading 1,
// and for two styles the user creates, each made from the settings the box had at the time.
// Automates the manual test "Test Format Style Settings" (Test Case ID 359).
//
// The book is Basic Book in one language. Its first "Just Text" page has one box with one line,
// which the first tests format and switch between styles. A second "Just Text" page, added once
// every style exists, has one box of three paragraphs that starts in Normal and is then moved to
// each of the other styles in turn.
//
// The tests are serial: each starts from the state the one before it left behind.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    applyStyleById,
    chooseAlignment,
    chooseFontSize,
    chooseIndent,
    chooseTextColor,
    closeFormatDialog,
    createStyle,
    getStyleIdShown,
    getTextBoxFormatting,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
    toggleEmphasis,
    type Alignment,
    type FormatDialogTab,
    type Indent,
} from "../helpers/formatDialog";
import { getLinesShownOf } from "../helpers/textBoxScrollBars";

const L1 = "en";

test.use({
    collectionSpec: { name: "format-style-settings", languages: [L1] },
});

test.describe.configure({ mode: "serial" });

const GROUP = ".bloom-translationGroup";

// Styles are named by their ids, which the markup and the Format dialog's menu both use, so that
// nothing depends on the UI language the menu shows the names in.
const NORMAL = "normal";
const HEADING_1 = "Heading1";
/** The first style the test creates: 24pt, blue, centered. */
const SOMETHING = "Something";
/** The second style the test creates: 20pt, bold, italic, orange, indented, aligned left. */
const SOMETHING_ELSE = "SomethingElse";

// Colors from the text color picker's palette (bloomPalette.ts).
const BLACK = "#000000";
const RED = "#ff1616";
const GREEN = "#007f37";
const BLUE = "#004aad";
const ORANGE = "#ff914d";

/** What a test checks of a box's formatting. */
interface IStyleLook {
    style: string;
    fontSizePt: number;
    color: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    alignment: Alignment;
    /**
     * The first-line indent of every paragraph in the box, as the Paragraph tab names it, when they
     * all agree; otherwise each paragraph's CSS text-indent, so that it matches neither name.
     */
    indent: Indent | string;
}

/**
 * The Paragraph tab's name for the first-line indent of every paragraph in the one box on the
 * page being shown: "none" when every paragraph starts at the margin, "indented" when every one
 * starts more than a pixel further in. Anything else (paragraphs that differ, a negative, hanging
 * indent) comes back as the paragraphs' CSS values, which match neither name.
 */
async function indentOfEveryParagraph(page: Page): Promise<string> {
    const indents = await editablePageFrame(page).evaluate(
        (groupSelector) =>
            Array.from(
                document.querySelectorAll(
                    `.bloom-page ${groupSelector} .bloom-editable`,
                ),
            )
                .filter((box) => getComputedStyle(box).display !== "none")
                .flatMap((box) => Array.from(box.querySelectorAll("p")))
                .map((p) => getComputedStyle(p).textIndent),
        GROUP,
    );
    const values = indents.map((i) => parseFloat(i));
    if (values.length > 0 && values.every((v) => v === 0)) return "none";
    // The Paragraph tab shows "indented" only for more than a pixel (StyleEditor.getFormatValues).
    if (values.length > 0 && values.every((v) => Math.trunc(v) > 1))
        return "indented";
    return `[${indents.join(", ")}]`;
}

/** A box in `style` with Bloom's defaults, except for what `look` says. */
function plain(
    style: string,
    fontSizePt: number,
    color: string,
    look: Partial<IStyleLook> = {},
): IStyleLook {
    return {
        style,
        fontSizePt,
        color,
        bold: false,
        italic: false,
        underline: false,
        alignment: "left",
        indent: "none",
        ...look,
    };
}

/** The one content page's box in Heading 1, which the test never changes. */
const HEADING_1_LOOK = plain(HEADING_1, 16, BLACK);
/** Normal once the second test has made it green and taken its underline off. */
const NORMAL_LOOK = plain(NORMAL, 12, GREEN);
const SOMETHING_LOOK = plain(SOMETHING, 24, BLUE, { alignment: "center" });
const SOMETHING_ELSE_LOOK = plain(SOMETHING_ELSE, 20, ORANGE, {
    bold: true,
    italic: true,
    indent: "indented",
});

/** The book's two content pages, once the tests have made them. */
let firstPageId: string;
let secondPageId: string;

/** How the one box on the page being shown is formatted, as drawn. */
async function boxLook(page: Page): Promise<IStyleLook> {
    const boxes = await getTextBoxFormatting(page);
    // Sanity check: a "Just Text" page in a one-language book shows one box.
    expect(boxes.map((b) => b.lang)).toEqual([L1]);
    const box = boxes[0];
    return {
        style: box.style,
        fontSizePt: box.fontSizePt,
        color: box.color,
        bold: box.bold,
        italic: box.italic,
        underline: box.underline,
        alignment: box.alignment,
        indent: await indentOfEveryParagraph(page),
    };
}

/** Wait until the one box on the page being shown is formatted as `look` says. */
async function expectBoxToLook(
    page: Page,
    look: IStyleLook,
    what: string,
): Promise<void> {
    await expect
        .poll(() => boxLook(page), { timeout: 15000, message: what })
        .toEqual(look);
}

/** expectBoxToLook, leaving the font size out of the comparison. */
async function expectBoxToLookApartFromSize(
    page: Page,
    look: IStyleLook,
    what: string,
): Promise<void> {
    const { fontSizePt: _wanted, ...rest } = look;
    await expect
        .poll(
            async () => {
                const { fontSizePt: _shown, ...shown } = await boxLook(page);
                return shown;
            },
            { timeout: 15000, message: what },
        )
        .toEqual(rest);
}

/** Open the Format dialog on the box of the page being shown, on the tab wanted. */
async function openFormatDialogOnBox(
    page: Page,
    tab: FormatDialogTab,
): Promise<void> {
    await clickInGroup(page, GROUP, L1);
    await scrollFormatGearIntoView(page);
    await openFormatDialog(page);
    await showFormatDialogTab(page, tab);
}

/** Move the box of the page being shown to another existing style, and close the dialog. */
async function switchBoxTo(page: Page, styleId: string): Promise<void> {
    await openFormatDialogOnBox(page, "styleName");
    await applyStyleById(page, styleId);
    await closeFormatDialog(page);
}

/**
 * For each line of text in the one box on the page being shown, the room the line leaves on its
 * left and on its right inside its paragraph, in CSS pixels of the page frame. A centered line
 * leaves the same room on both sides.
 */
function roomBesideEachLine(
    page: Page,
): Promise<{ text: string; left: number; right: number }[]> {
    return editablePageFrame(page).evaluate((groupSelector) => {
        const box = Array.from(
            document.querySelectorAll(
                `.bloom-page ${groupSelector} .bloom-editable`,
            ),
        ).find((b) => getComputedStyle(b).display !== "none");
        if (!box) return [];
        const lines: { text: string; left: number; right: number }[] = [];
        for (const paragraph of Array.from(box.querySelectorAll("p"))) {
            const style = getComputedStyle(paragraph);
            const rect = paragraph.getBoundingClientRect();
            const contentLeft = rect.left + parseFloat(style.paddingLeft);
            const contentRight = rect.right - parseFloat(style.paddingRight);
            // The paragraph's text, one rectangle per line (a range gives one per line box).
            const range = document.createRange();
            range.selectNodeContents(paragraph);
            const byLine = new Map<number, { left: number; right: number }>();
            for (const r of Array.from(range.getClientRects())) {
                if (r.width === 0) continue;
                const middle = Math.round(r.top + r.height / 2);
                const line = byLine.get(middle);
                byLine.set(middle, {
                    left: Math.min(line?.left ?? r.left, r.left),
                    right: Math.max(line?.right ?? r.right, r.right),
                });
            }
            for (const line of byLine.values())
                lines.push({
                    text: paragraph.textContent ?? "",
                    left: Math.round(line.left - contentLeft),
                    right: Math.round(contentRight - line.right),
                });
        }
        return lines;
    }, GROUP);
}

test.describe("Test Format Style Settings", () => {
    test("Normal's underline and red do not reach a box switched to Heading 1 [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await makeBookFromTemplate(page, "Basic Book");
        firstPageId = await addPageAndGetId(page, "Just Text");
        await goToPage(page, firstPageId);
        await typeInGroup(page, GROUP, L1, "Something to format.");
        await expectBoxToLook(
            page,
            plain(NORMAL, 12, BLACK),
            "A new box should be Normal: black, 12pt, with no emphasis.",
        );

        await openFormatDialogOnBox(page, "styleName");
        expect(await getStyleIdShown(page)).toBe(NORMAL);
        await showFormatDialogTab(page, "characters");
        expect(await toggleEmphasis(page, "underline")).toBe(true);
        await chooseTextColor(page, RED);
        await expectBoxToLook(
            page,
            plain(NORMAL, 12, RED, { underline: true }),
            "Underline and red, chosen for Normal, should show on the box.",
        );

        await showFormatDialogTab(page, "styleName");
        await applyStyleById(page, HEADING_1);
        await closeFormatDialog(page);

        await expectBoxToLook(
            page,
            HEADING_1_LOOK,
            "In Heading 1 the box should be neither underlined nor red.",
        );
    });

    test("back in Normal the box is red and underlined again; green with no underline shows at once; a new style made from it takes 24pt, blue and centered [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await goToPage(page, firstPageId);
        await openFormatDialogOnBox(page, "styleName");
        expect(await getStyleIdShown(page)).toBe(HEADING_1);
        await applyStyleById(page, NORMAL);
        // From here until the box takes a size of its own, its size is not checked: the box keeps
        // Heading 1's 16pt in Normal (BL-17240). The manual test checks only color and underline
        // here.
        await expectBoxToLookApartFromSize(
            page,
            plain(NORMAL, 12, RED, { underline: true }),
            "Back in Normal, the box should be red and underlined again.",
        );

        // The manual test makes these changes, and the new style below, without closing the
        // dialog in between.
        await showFormatDialogTab(page, "characters");
        await chooseTextColor(page, GREEN);
        expect(await toggleEmphasis(page, "underline")).toBe(false);
        await expectBoxToLookApartFromSize(
            page,
            NORMAL_LOOK,
            "With the Format dialog still open, the box should be green and no longer underlined.",
        );

        // Still in the same dialog: a new style made from the box.
        await showFormatDialogTab(page, "styleName");
        await createStyle(page, SOMETHING);
        // The new style starts from the box's settings, which were Normal's.
        await expectBoxToLookApartFromSize(
            page,
            { ...NORMAL_LOOK, style: SOMETHING },
            "A new style should start with the settings of the box it was made on.",
        );

        await showFormatDialogTab(page, "characters");
        await chooseFontSize(page, 24);
        await chooseTextColor(page, BLUE);
        await showFormatDialogTab(page, "paragraph");
        await chooseAlignment(page, "center");
        await closeFormatDialog(page);

        await expectBoxToLook(
            page,
            SOMETHING_LOOK,
            `The box should follow the new style "${SOMETHING}".`,
        );
    });

    test("a second new style takes 20pt, bold, italic, orange, indented and aligned left [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await goToPage(page, firstPageId);
        await openFormatDialogOnBox(page, "styleName");
        expect(await getStyleIdShown(page)).toBe(SOMETHING);
        await createStyle(page, SOMETHING_ELSE);
        await expectBoxToLook(
            page,
            { ...SOMETHING_LOOK, style: SOMETHING_ELSE },
            "A new style should start with the settings of the box it was made on.",
        );

        await showFormatDialogTab(page, "characters");
        await chooseFontSize(page, 20);
        expect(await toggleEmphasis(page, "bold")).toBe(true);
        expect(await toggleEmphasis(page, "italic")).toBe(true);
        await chooseTextColor(page, ORANGE);
        await showFormatDialogTab(page, "paragraph");
        await chooseIndent(page, "indented");
        await chooseAlignment(page, "left");
        await closeFormatDialog(page);

        await expectBoxToLook(
            page,
            SOMETHING_ELSE_LOOK,
            `The box should follow the new style "${SOMETHING_ELSE}".`,
        );
    });

    test("a new page's box is Normal as the test left it: green, 12pt, defaults otherwise [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await goToPage(page, firstPageId);
        secondPageId = await addPageAndGetId(page, "Just Text");
        expect((await getContentPages(page)).map((p) => p.id)).toEqual([
            firstPageId,
            secondPageId,
        ]);
        await goToPage(page, secondPageId);
        await typeInGroup(
            page,
            GROUP,
            L1,
            "The first line.\nA second line.\nAnd a third line.",
        );

        await expectBoxToLook(
            page,
            NORMAL_LOOK,
            "A new box should be in Normal, green at 12pt, with no other change.",
        );
    });

    test("the first new style makes the lines blue, 24pt, and each line centered [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await goToPage(page, secondPageId);
        await switchBoxTo(page, SOMETHING);

        await expectBoxToLook(
            page,
            SOMETHING_LOOK,
            `The box should take the style "${SOMETHING}".`,
        );
        // The manual test allows for text that does not fit; this text does, so every line
        // shows and the overflow case does not arise.
        const box = editablePageFrame(page)
            .locator(`.bloom-page ${GROUP} .bloom-editable[lang="${L1}"]`)
            .first();
        const lines = await getLinesShownOf(box);
        expect(lines.linesShown, "Every line should show in the box.").toBe(
            lines.lines,
        );
        const room = await roomBesideEachLine(page);
        expect(room, "The box should have its three lines.").toHaveLength(3);
        for (const line of room) {
            expect(
                Math.abs(line.left - line.right),
                `"${line.text}" should be centered: it leaves ${line.left}px on its left and ${line.right}px on its right.`,
            ).toBeLessThanOrEqual(2);
            expect(
                line.left,
                `"${line.text}" should be narrower than its box, so that centering shows.`,
            ).toBeGreaterThan(10);
        }
    });

    test("the second new style makes the lines orange, 20pt, with the first line indented [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await goToPage(page, secondPageId);
        await switchBoxTo(page, SOMETHING_ELSE);

        await expectBoxToLook(
            page,
            SOMETHING_ELSE_LOOK,
            `The box should take the style "${SOMETHING_ELSE}".`,
        );
    });

    test("Heading 1 makes the lines black, 16pt, with no indent [Test Case ID 359]", async ({
        page,
    }) => {
        test.setTimeout(600000);
        await goToPage(page, secondPageId);
        await switchBoxTo(page, HEADING_1);

        await expectBoxToLook(
            page,
            HEADING_1_LOOK,
            "The box should take Heading 1, which the test never changed.",
        );
    });
});
