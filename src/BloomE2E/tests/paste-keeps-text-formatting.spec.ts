// Formatted text keeps the formatting that Bloom supports when it is pasted into a text box, and
// keeps it once the page is saved.
//
// Within Bloom, a word given bold, italic, underline, superscript and a color with the selection
// toolbar keeps all of them when it is copied or cut, and pasted on the same page or on another
// page. A copy or cut here goes onto Bloom's own clipboard (helpers/clipboard.ts): a cut is the
// same copy, followed by Delete, which is what the browser's own cut does to the text. Ctrl+X
// itself has a test of its own (undo-cut-and-underline.spec.ts, Test Case ID 380).
//
// From another program, what reaches Bloom is the HTML that the program puts on the clipboard,
// which CKEditor's paste filter (lib/ckeditor/config.js) and Bloom's own paste handling
// (BloomField.ts) then trim. The case has a sample document for each of LibreOffice, Google Docs
// and Word, and each sample lists what should survive a paste and what Bloom does not support.
// The test pastes the HTML that each program puts on the clipboard for its sample, and checks
// each thing that the sample says should work. The text of the lines that the sample lists as not
// supported must still arrive, but their formatting is not checked.
//
// Automates the manual test "Paste Keeps Text Formatting" (Test Case ID 296).

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    copyFromSelection,
    copyToClipboard,
    pasteFromClipboard,
} from "../helpers/clipboard";
import { cssColorToHex } from "../helpers/cssValues";
import { moveCaretToEnd, pressKey } from "../helpers/keys";
import {
    chooseSelectionTextColor,
    selectTextIn,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-keeps-formatting", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";

/** How one character of a text box is drawn, measured from the page (computed styles). */
interface ICharacterFormatting {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    superscript: boolean;
    /** The text color, as "#rrggbb". */
    color: string;
}

/**
 * How the first character of each copy of `text` in `box` is drawn, in the order in which the
 * copies come; with an `offset`, the character that many characters into each copy. The box's
 * text is read across its runs, so a copy may span several runs or share one with the text around
 * it. A no-break space counts as a space.
 */
async function formattingOfEachCopy(
    box: Locator,
    text: string,
    offset = 0,
): Promise<ICharacterFormatting[]> {
    const raw = await box.evaluate(
        (boxElement, { wanted, offset }) => {
            const nodes: { node: Text; start: number }[] = [];
            let whole = "";
            const walker = document.createTreeWalker(
                boxElement,
                NodeFilter.SHOW_TEXT,
            );
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                nodes.push({ node: node as Text, start: whole.length });
                whole += (node.textContent ?? "").replace(/\u00a0/g, " ");
            }
            const found: {
                fontWeight: string;
                fontStyle: string;
                underline: boolean;
                superscript: boolean;
                color: string;
            }[] = [];
            for (
                let at = whole.indexOf(wanted);
                at >= 0;
                at = whole.indexOf(wanted, at + wanted.length)
            ) {
                const holder = nodes
                    .filter((n) => n.start <= at + offset)
                    .pop()!;
                const run = holder.node.parentElement!;
                const style = getComputedStyle(run);
                // An underline or a superscript belongs to the element that asks for it, and covers
                // everything inside it: look at each element out to the box.
                let underline = false;
                let superscript = false;
                for (
                    let e: Element | null = run;
                    e && boxElement.contains(e);
                    e = e.parentElement
                ) {
                    const eStyle = getComputedStyle(e);
                    if (eStyle.textDecorationLine.includes("underline"))
                        underline = true;
                    if (eStyle.verticalAlign === "super") superscript = true;
                }
                found.push({
                    fontWeight: style.fontWeight,
                    fontStyle: style.fontStyle,
                    underline,
                    superscript,
                    color: style.color,
                });
            }
            return found;
        },
        { wanted: text, offset },
    );
    return raw.map((r) => ({
        bold: parseInt(r.fontWeight, 10) >= 600,
        italic: r.fontStyle === "italic",
        underline: r.underline,
        superscript: r.superscript,
        color: cssColorToHex(r.color),
    }));
}

/** The box's text, with no-break spaces as spaces, for a check that some text arrived. */
async function boxText(box: Locator): Promise<string> {
    return (await box.innerText()).replace(/\u00a0/g, " ");
}

/** The text of each paragraph of the box that is not empty, trimmed, with no-break spaces as spaces. */
async function paragraphTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) =>
        Array.from(element.querySelectorAll("p"))
            .map((p) => p.innerText.replace(/\u00a0/g, " ").trim())
            .filter((text) => text !== ""),
    );
}

// ---------------------------------------------------------------------------------------------
// Within Bloom

/**
 * The word that is formatted, copied and cut. It differs from run to run, so that a paste can only
 * bring it if this run's copy worked.
 */
const WORD = `Word${Date.now().toString(36)}`;
/** A color from the selection toolbar's text palette. */
const RED = "#ff1616";
const FORMATTED: ICharacterFormatting = {
    bold: true,
    italic: true,
    underline: true,
    superscript: true,
    color: RED,
};

/** Select the first copy of WORD in `box`, put it on Bloom's clipboard and delete it, as a cut does. */
async function cutWord(box: Locator): Promise<void> {
    const page = box.page();
    await selectTextIn(page, box, WORD);
    await copyFromSelection(page);
    await pressKey(page, "Delete");
}

test("text formatted in Bloom keeps its formatting when copied or cut and pasted, on the same page or another [Test Case ID 296]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await step("Make a book with two pages of text", async () => {
        // The first page is the template's own, whose text box lies below a picture, so that the
        // selection toolbar above it is clear of the controls above the page.
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 2);
    });
    const [firstPage, secondPage] = await getContentPages(page);

    const expectCopies = async (box: Locator, count: number, where: string) =>
        expect
            .poll(() => formattingOfEachCopy(box, WORD), {
                message: `${where}: there should be ${count} copies of the word, each with all its formatting`,
                timeout: slowed(15000),
            })
            .toEqual(Array(count).fill(FORMATTED));

    await step(
        "Type some words and make one bold, italic, underlined, superscript and red",
        async () => {
            await goToPage(page, firstPage.id);
            await typeInGroup(page, GROUP, L1, `Keep ${WORD} here.`);
            const box = await clickInGroup(page, GROUP, L1);
            // Sanity check: the word starts with none of the formatting that it is about to get.
            const [plain] = await formattingOfEachCopy(box, WORD);
            expect(plain).toMatchObject({
                bold: false,
                italic: false,
                underline: false,
                superscript: false,
            });
            expect(plain.color).not.toBe(RED);

            await selectTextIn(page, box, WORD);
            await toggleSelectionFormatting(page, "bold");
            await toggleSelectionFormatting(page, "italic");
            await toggleSelectionFormatting(page, "underline");
            await toggleSelectionFormatting(page, "superscript");
            await chooseSelectionTextColor(page, RED);
            await expectCopies(box, 1, "the box where the word was formatted");
            // Only the word was formatted, not the words around it.
            expect(await formattingOfEachCopy(box, "Keep")).toEqual([plain]);
            expect(await formattingOfEachCopy(box, "here")).toEqual([plain]);
        },
    );

    await step("Copy the word and paste it on the same page", async () => {
        const box = await clickInGroup(page, GROUP, L1);
        await selectTextIn(page, box, WORD);
        await copyFromSelection(page);
        await moveCaretToEnd(box);
        await pasteFromClipboard(page);
        await expectCopies(box, 2, "the first page, after the copy");
    });

    await step("Paste the copied word on another page", async () => {
        await goToPage(page, secondPage.id);
        const box = await clickInGroup(page, GROUP, L1);
        // Sanity check: the box is empty, so whatever it holds next came from the paste.
        await expect(box).toHaveText("", { useInnerText: true });
        await pasteFromClipboard(page);
        await expectCopies(box, 1, "the second page, after the paste");
        // Leaving the page waits until the page has saved itself. The steps below cut this copy,
        // so its formatting is checked once saved here.
        await goToPage(page, firstPage.id);
        await goToPage(page, secondPage.id);
        await expectCopies(
            await clickInGroup(page, GROUP, L1),
            1,
            "the second page, shown again after the paste",
        );
    });

    await step("Cut the word and paste it on the same page", async () => {
        const box = await clickInGroup(page, GROUP, L1);
        await cutWord(box);
        await expectCopies(box, 0, "the second page, after the cut");
        await typeInGroup(page, GROUP, L1, "After the cut: ");
        await moveCaretToEnd(box);
        await pasteFromClipboard(page);
        await expectCopies(box, 1, "the second page, after the paste");
    });

    await step("Cut the word and paste it on another page", async () => {
        const secondBox = await clickInGroup(page, GROUP, L1);
        await cutWord(secondBox);
        await expectCopies(secondBox, 0, "the second page, after the cut");
        await goToPage(page, firstPage.id);
        const firstBox = await clickInGroup(page, GROUP, L1);
        await moveCaretToEnd(firstBox);
        await pasteFromClipboard(page);
        await expectCopies(firstBox, 3, "the first page, after the paste");
    });

    await step(
        "The formatting is still there after leaving each page and coming back",
        async () => {
            // Leaving a page waits until the page has saved itself.
            await goToPage(page, secondPage.id);
            await expectCopies(
                await clickInGroup(page, GROUP, L1),
                0,
                "the second page, shown again",
            );
            await goToPage(page, firstPage.id);
            await expectCopies(
                await clickInGroup(page, GROUP, L1),
                3,
                "the first page, shown again",
            );
        },
    );
});

// ---------------------------------------------------------------------------------------------
// From another program

/** One thing that a sample says should survive a paste. */
interface IFormattingCheck {
    /** A line of the sample, unique in it, that holds the formatted text. */
    line: string;
    /** The text in `line` that is formatted. */
    formatted: string;
    /** Text in `line` after the formatted text, which is not formatted. */
    plain: string;
    /** The formatting that `formatted` has and `plain` does not. */
    has: "bold" | "italic" | "underline" | "superscript" | "red";
}

interface ISample {
    program: string;
    text: string;
    html: string;
    /** The formatting that the sample says should survive. */
    checks: IFormattingCheck[];
    /**
     * Patterns that some paragraph of the box must match whole: list items that the sample says
     * should paste, which arrive as text with their bullet or number in front.
     */
    listParagraphs: RegExp[];
    /** Lines that the sample says Bloom does not support: their text must arrive, nothing more. */
    unsupportedLines: string[];
}

const RED_IN_SAMPLES = "#ff0000";

const SUPERSCRIPT_CHECK: IFormattingCheck = {
    line: "The number here7 is superscript",
    formatted: "7",
    plain: " is superscript",
    has: "superscript",
};
const BOLD_CHECK: IFormattingCheck = {
    line: "The word is bold but this is not.",
    formatted: "bold",
    plain: " but this is not.",
    has: "bold",
};
const ITALIC_CHECK: IFormattingCheck = {
    line: "The word is italics but this is not.",
    formatted: "italics",
    plain: " but this is not.",
    has: "italic",
};
const UNDERLINE_CHECK: IFormattingCheck = {
    line: "The word is underlined but this is not",
    formatted: "underlined",
    plain: " but this is not",
    has: "underline",
};
const RED_CHECK: IFormattingCheck = {
    line: "The word is red but this is not.",
    formatted: "red",
    plain: " but this is not.",
    has: "red",
};
const BULLETS_AS_TEXT = [/^·\s*Bulleted List 1$/, /^·\s*Bulleted List 2$/];
const NUMBERS_AS_TEXT = [/^1\.\s*Numbered List$/, /^2\.\s*Numbered List$/];

/**
 * What Word puts on the clipboard for its sample (Word Doc for pasting into Bloom.docx): an HTML
 * document whose paragraphs are <p class=MsoNormal>, each ending in an empty <o:p>. A list item's
 * bullet or number is text in a span that Word marks mso-list:Ignore, between conditional comments.
 */
const WORD_LINES = [
    "The following should paste correctly into Bloom",
    "The number here7 is superscript",
    "The word is bold but this is not.",
    "The word is italics but this is not.",
    "The word is underlined but this is not.",
    "·\tBulleted List 1",
    "·\tBulleted List 2",
    "1.\tNumbered List",
    "2.\tNumbered List",
    "The word is red but this is not.",
    "The following are not supported for pasting as of Bloom 6.5",
    "The word is large but this is not.",
];
const wordListItem = (
    marker: string,
    markerFont: string,
    text: string,
    position: "First" | "Middle" | "Last",
    list: number,
) =>
    `<p class=MsoListParagraphCxSp${position} style='text-indent:-.25in;mso-list:l${list} level1 lfo${list + 1}'>` +
    `<![if !supportLists]><span style='${markerFont}'><span style='mso-list:Ignore'>${marker}` +
    `<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span>` +
    `<![endif]>${text}<o:p></o:p></p>\r\n`;
const WORD_HTML =
    '<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    'xmlns:w="urn:schemas-microsoft-com:office:word" xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" ' +
    'xmlns="http://www.w3.org/TR/REC-html40">\r\n<head>\r\n' +
    '<meta http-equiv=Content-Type content="text/html; charset=utf-8">\r\n' +
    '<meta name=ProgId content=Word.Document>\r\n<meta name=Generator content="Microsoft Word 15">\r\n' +
    "<style>\r\n<!--\r\n p.MsoNormal, li.MsoNormal, div.MsoNormal\r\n" +
    "\t{margin-top:0in;margin-right:0in;margin-bottom:8.0pt;margin-left:0in;\r\n" +
    '\tline-height:107%;font-size:11.0pt;font-family:"Calibri",sans-serif;}\r\n' +
    "p.MsoListParagraphCxSpFirst, p.MsoListParagraphCxSpMiddle, p.MsoListParagraphCxSpLast\r\n" +
    "\t{margin-top:0in;margin-right:0in;margin-bottom:0in;margin-left:.5in;\r\n" +
    '\tline-height:107%;font-size:11.0pt;font-family:"Calibri",sans-serif;}\r\n-->\r\n</style>\r\n' +
    "</head>\r\n<body lang=EN-US style='tab-interval:.5in;word-wrap:break-word'>\r\n<!--StartFragment-->\r\n" +
    "<p class=MsoNormal>The following should paste correctly into Bloom<o:p></o:p></p>\r\n" +
    "<p class=MsoNormal>The number here<sup>7</sup> is superscript<o:p></o:p></p>\r\n" +
    "<p class=MsoNormal>The word is <b>bold</b> but this is not.<o:p></o:p></p>\r\n" +
    "<p class=MsoNormal>The word is <i>italics</i> but this is not.<o:p></o:p></p>\r\n" +
    "<p class=MsoNormal>The word is <u>underlined</u> but this is not.<o:p></o:p></p>\r\n" +
    wordListItem("·", "font-family:Symbol", "Bulleted List 1", "First", 0) +
    wordListItem("·", "font-family:Symbol", "Bulleted List 2", "Last", 0) +
    wordListItem("1.", "", "Numbered List", "First", 1) +
    wordListItem("2.", "", "Numbered List", "Last", 1) +
    "<p class=MsoNormal>The word is <span style='color:red'>red</span> but this is not.<o:p></o:p></p>\r\n" +
    "<p class=MsoNormal>The following are not supported for pasting as of Bloom 6.5<o:p></o:p></p>\r\n" +
    "<p class=MsoNormal>The word is <span style='font-size:20.0pt;line-height:107%'>large</span> but this is not.<o:p></o:p></p>\r\n" +
    "<!--EndFragment-->\r\n</body>\r\n</html>";

/**
 * What LibreOffice Writer puts on the clipboard for its sample (Libre Office for pasting into
 * Bloom.odt): an HTML 4 document with <b>, <i>, <u> and <sup> for the formatting, real lists, and
 * <font> for a size or a color.
 */
const LIBRE_OFFICE_LINES = [
    "The following should paste correctly into Bloom",
    "The number here7 is superscript",
    "The word is bold but this is not.",
    "The word is italics but this is not.",
    "The word is underlined but this is not",
    "The following are not supported for pasting as of Bloom 5.6",
    "Bulleted List 1",
    "Bulleted List 2",
    "Numbered List",
    "Numbered List",
    "The word is large but this is not.",
    "The word is red but this is not.",
];
const libreParagraph = (content: string) =>
    `<p style="line-height: 100%; margin-bottom: 0in">${content}</p>\n`;
const libreListItem = (content: string) =>
    `\t<li><p style="line-height: 100%; margin-bottom: 0in">${content}</p></li>\n`;
const LIBRE_OFFICE_HTML =
    '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.0 Transitional//EN">\n<html><head>' +
    '<meta http-equiv="content-type" content="text/html; charset=utf-8"/><title></title>' +
    '<meta name="generator" content="LibreOffice 24.2.7.2 (Windows)"/>' +
    '<style type="text/css">@page { size: 8.5in 11in; margin: 0.79in } ' +
    "p { line-height: 115%; margin-bottom: 0.1in; background: transparent }</style></head>" +
    '<body lang="en-US" link="#000080" vlink="#800000" dir="ltr">' +
    libreParagraph("The following should paste correctly into Bloom") +
    libreParagraph("The number here<sup>7</sup> is superscript") +
    libreParagraph("The word is <b>bold</b> but this is not.") +
    libreParagraph("The word is <i>italics</i> but this is not.") +
    libreParagraph("The word is <u>underlined</u> but this is not") +
    libreParagraph(
        "The following are not supported for pasting as of Bloom 5.6",
    ) +
    "<ul>\n" +
    libreListItem("Bulleted List 1") +
    libreListItem("Bulleted List 2") +
    "</ul>\n<ol>\n" +
    libreListItem("Numbered List") +
    libreListItem("Numbered List") +
    "</ol>\n" +
    libreParagraph(
        'The word is <font size="5" style="font-size: 20pt">large</font> but this is not.',
    ) +
    libreParagraph(
        'The word is <font color="#ff0000">red</font> but this is not.',
    ) +
    "</body></html>";

/**
 * What Google Docs puts on the clipboard for its sample (the Google Doc for pasting into Bloom):
 * everything inside one <b style="font-weight:normal">, with each run a <span> whose style gives
 * all of its formatting (font-weight:700 for bold, vertical-align:super, color and so on). Its
 * first two lists are text with the bullet or number typed in front; the last is a real list.
 */
const GOOGLE_RUN_STYLE =
    "font-size:11pt;font-family:Arial,sans-serif;background-color:transparent;font-variant:normal;" +
    "vertical-align:baseline;white-space:pre;white-space:pre-wrap;";
const googleRun = (
    text: string,
    {
        weight = 400,
        style = "normal",
        decoration = "none",
        color = "#000000",
        extra = "",
    }: {
        weight?: number;
        style?: string;
        decoration?: string;
        color?: string;
        extra?: string;
    } = {},
) =>
    `<span style="${GOOGLE_RUN_STYLE.replace("vertical-align:baseline;", extra || "vertical-align:baseline;")}` +
    `color:${color};font-weight:${weight};font-style:${style};text-decoration:${decoration};">${text}</span>`;
const GOOGLE_PARAGRAPH_STYLE =
    "line-height:1.38;margin-top:0pt;margin-bottom:0pt;";
const googleParagraph = (...runs: string[]) =>
    `<p dir="ltr" style="${GOOGLE_PARAGRAPH_STYLE}">${runs.join("")}</p>`;
const googleListItem = (text: string) =>
    `<li dir="ltr" style="list-style-type:disc;font-size:11pt;font-family:Arial,sans-serif;color:#000000;` +
    `background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;` +
    `vertical-align:baseline;white-space:pre;" aria-level="1"><p dir="ltr" style="${GOOGLE_PARAGRAPH_STYLE}" ` +
    `role="presentation">${googleRun(text)}</p></li>`;
const GOOGLE_LINES = [
    "The following should paste correctly into Bloom",
    "·       Bulleted List 1",
    "·       Bulleted List 2",
    "1.       Numbered List",
    "2.       Numbered List",
    "The word is red but this is not.",
    "The following are not supported for pasting from Google Docs as of Bloom 6.5:",
    "The number here7 is superscript",
    "The word is bold but this is not.",
    "The word is italics but this is not.",
    "The word is underlined but this is not.",
    "The word is large but this is not.",
    "True bulleted list 1",
    "True bulleted list 2",
];
const GOOGLE_DOCS_HTML =
    '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-6f1c2a3b-7fff-4d5e-8a9b-0c1d2e3f4a5b">' +
    googleParagraph(
        googleRun("The following should paste correctly into Bloom", {
            weight: 700,
        }),
    ) +
    googleParagraph(googleRun("·       Bulleted List 1")) +
    googleParagraph(googleRun("·       Bulleted List 2")) +
    googleParagraph(googleRun("1.       Numbered List")) +
    googleParagraph(googleRun("2.       Numbered List")) +
    googleParagraph(
        googleRun("The word is "),
        googleRun("red", { color: "#ff0000" }),
        googleRun(" but this is not."),
    ) +
    googleParagraph(
        googleRun(
            "The following are not supported for pasting from Google Docs as of Bloom 6.5:",
            { weight: 700 },
        ),
    ) +
    googleParagraph(
        googleRun("The number here"),
        googleRun("7", { extra: "vertical-align:super;font-size:0.6em;" }),
        googleRun(" is superscript"),
    ) +
    googleParagraph(
        googleRun("The word is "),
        googleRun("bold", { weight: 700 }),
        googleRun(" but this is not."),
    ) +
    googleParagraph(
        googleRun("The word is "),
        googleRun("italics", { style: "italic" }),
        googleRun(" but this is not."),
    ) +
    googleParagraph(
        googleRun("The word is "),
        googleRun("underlined", { decoration: "underline" }),
        googleRun(" but this is not."),
    ) +
    googleParagraph(
        googleRun("The word is "),
        googleRun("large", {
            extra: "vertical-align:baseline;font-size:20pt;",
        }),
        googleRun(" but this is not."),
    ) +
    '<ul style="margin-top:0;margin-bottom:0;padding-inline-start:48px;">' +
    googleListItem("True bulleted list 1") +
    googleListItem("True bulleted list 2") +
    "</ul></b>";

const SAMPLES: ISample[] = [
    {
        program: "LibreOffice",
        text: LIBRE_OFFICE_LINES.join("\r\n"),
        html: LIBRE_OFFICE_HTML,
        checks: [SUPERSCRIPT_CHECK, BOLD_CHECK, ITALIC_CHECK, UNDERLINE_CHECK],
        listParagraphs: [],
        unsupportedLines: [
            "Bulleted List 1",
            "Bulleted List 2",
            "Numbered List",
            "The word is large but this is not.",
            "The word is red but this is not.",
        ],
    },
    {
        program: "Google Docs",
        text: GOOGLE_LINES.join("\n"),
        html: GOOGLE_DOCS_HTML,
        checks: [RED_CHECK],
        listParagraphs: [...BULLETS_AS_TEXT, ...NUMBERS_AS_TEXT],
        unsupportedLines: [
            "The number here7 is superscript",
            "The word is bold but this is not.",
            "The word is italics but this is not.",
            "The word is underlined but this is not.",
            "The word is large but this is not.",
            "True bulleted list 1",
            "True bulleted list 2",
        ],
    },
    {
        program: "Word",
        text: WORD_LINES.join("\r\n") + "\r\n",
        html: WORD_HTML,
        checks: [
            SUPERSCRIPT_CHECK,
            BOLD_CHECK,
            ITALIC_CHECK,
            { ...UNDERLINE_CHECK, line: UNDERLINE_CHECK.line + "." },
            RED_CHECK,
        ],
        listParagraphs: [...BULLETS_AS_TEXT, ...NUMBERS_AS_TEXT],
        unsupportedLines: ["The word is large but this is not."],
    },
];

/**
 * Whether `text`, where it comes in `line` in the box, has the formatting `has`. `line` is unique in
 * the sample, so its first copy in the box is the one meant. Throws when the box does not hold it.
 */
async function lineTextHas(
    box: Locator,
    line: string,
    text: string,
    has: IFormattingCheck["has"],
): Promise<boolean> {
    const at = line.indexOf(text);
    if (at < 0) throw new Error(`"${line}" does not hold "${text}".`);
    const [formatting] = await formattingOfEachCopy(box, line, at);
    if (!formatting)
        throw new Error(
            `The box does not hold the line "${line}". It holds: ${await boxText(box)}`,
        );
    if (has === "red") return formatting.color === RED_IN_SAMPLES;
    return formatting[has];
}

/** Check that the box holds everything that `sample` says should survive its paste. */
async function expectSampleSurvived(
    box: Locator,
    sample: ISample,
    when: string,
): Promise<void> {
    for (const check of sample.checks) {
        expect(
            await lineTextHas(box, check.line, check.formatted, check.has),
            `${when}: "${check.formatted}" in "${check.line}" should be ${check.has}`,
        ).toBe(true);
        expect(
            await lineTextHas(box, check.line, check.plain, check.has),
            `${when}: "${check.plain.trim()}" in "${check.line}" should not be ${check.has}`,
        ).toBe(false);
    }
    const paragraphs = await paragraphTexts(box);
    for (const pattern of sample.listParagraphs)
        expect(
            paragraphs.some((p) => pattern.test(p)),
            `${when}: some paragraph should be the list item ${pattern}, with its marker as text; the paragraphs are ${JSON.stringify(paragraphs)}`,
        ).toBe(true);
    const text = await boxText(box);
    for (const line of sample.unsupportedLines)
        expect(
            text,
            `${when}: the text of "${line}" should arrive, though its formatting may not`,
        ).toContain(line);
}

for (const sample of SAMPLES) {
    test(`text pasted from ${sample.program} keeps the formatting that its sample says should work [Test Case ID 296]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(300000));
        await step("Make a book with two pages of text", async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 1);
            await addPage(page, "Just Text", 2);
        });
        const [textPage, otherPage] = await getContentPages(page);
        await goToPage(page, textPage.id);

        await step(`Paste the ${sample.program} sample`, async () => {
            const box = await clickInGroup(page, GROUP, L1);
            await copyToClipboard(page, {
                text: sample.text,
                html: sample.html,
            });
            await pasteFromClipboard(page);
            const lastLine = sample.unsupportedLines.at(-1)!;
            await expect(box, "The paste did not arrive.").toContainText(
                lastLine,
                { timeout: slowed(15000), useInnerText: true },
            );
            await expectSampleSurvived(box, sample, "after the paste");
        });

        await step(
            "The formatting is still there after leaving the page and coming back",
            async () => {
                // Leaving the page waits until the page has saved itself.
                await goToPage(page, otherPage.id);
                await goToPage(page, textPage.id);
                await expectSampleSurvived(
                    await clickInGroup(page, GROUP, L1),
                    sample,
                    "after the page was saved and shown again",
                );
            },
        );
    });
}
