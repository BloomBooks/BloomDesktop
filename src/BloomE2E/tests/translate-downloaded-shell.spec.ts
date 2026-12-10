// Translating a shell book downloaded from Bloom Library into three languages, and reading the
// translation in the BloomPUB preview one language at a time. Automates the manual test
// "Translate Downloaded Shell" (Test Case ID 130).
//
// The case has the tester make a book from "The Moon and the Cap", a shell with English and French
// text, in a collection whose Language 1 is Hindi, Language 2 English and Language 3 Tamil. The
// test uses the same shell from bloomlibrary.org (https://bloomlibrary.org/book/ZiorQwOY0B), so
// it needs bloomlibrary.org to be reachable. A person downloads it with the website's "Download
// into Bloom Editor" button, a trip through the system browser that a test cannot drive; the test
// copies the book's files the way Bloom's download does (helpers/bloomLibraryDownload.ts) and makes
// its book from that copy.
//
// On the first content page it puts Hindi in the Hindi box, then shows English, whose box already
// holds the shell's English text, then shows Tamil and puts Tamil in its box. At each stage it
// checks which boxes show and which languages the Hindi box's source bubble offers: a source
// bubble leaves out every language whose box the page already shows (BloomSourceBubbles.tsx), so
// English leaves the bubble once its box shows. Then, on the BloomPUB screen, the three languages
// are listed under Text Languages, checked and greyed out (a book must carry the languages it
// shows); the preview shows the page in all three; and choosing Tamil in bloom-player's language
// chooser leaves the picture and the Tamil text alone on the page.

import { expect, test } from "../fixtures/bloomTest";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import { readSavedTextBoxTexts } from "../helpers/bookHtml";
import {
    expectLanguagesShownInGroup,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
    pasteTextInGroup,
    setContentLanguages,
} from "../helpers/bookMaking";
import {
    choosePreviewLanguage,
    expectLanguageRowsInAnyOrder,
    getLanguagesInBook,
    getPreviewLanguageTags,
    getShownPreviewTexts,
    openPublishDestination,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import {
    getShownBoxesTopToBottom,
    getSourceBubble,
} from "../helpers/sourceBubbles";
import { switchTab } from "../helpers/workspace";
import type { Locator, Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

const kHindi = "hi";
const kEnglish = "en";
const kTamil = "ta";
const kFrench = "fr";

test.use({
    collectionSpec: {
        name: "translate-downloaded-shell",
        languages: [kHindi, kEnglish, kTamil],
    },
});

/** "The Moon and the Cap" on bloomlibrary.org, with English and French text. */
const kBookId = "ZiorQwOY0B";

/** The text box of each of the shell's content pages; each page has one, below its picture. */
const kGroup = ".bloom-translationGroup.bloom-trailingElement";

/** What the case pastes into the Hindi and Tamil boxes of page 1. */
const kHindiText = "गरमा गरम समोसे की खुशबू आते ही समझ गया कि मदन हलवाई";
const kTamilText =
    "ராஜாவே நேர்ல வந்து சமாதானம் சொல்லியும் அவுங்களுக்குள்ள சண்ட முடியவே இல்ல";

/** The languages the Hindi box's source bubble offers, sorted, with the text of each. */
async function bubbleOfHindiBox(page: Page): Promise<Record<string, string>> {
    const bubble = await getSourceBubble(page, kGroup, kHindi);
    expect(bubble.shown, "The Hindi box shows no source bubble.").toBe(true);
    return Object.fromEntries(bubble.texts.map((t) => [t.lang, t.text]));
}

/**
 * The width in pixels of the picture that a BloomPUB preview's picture container shows, once it has
 * loaded, or 0 when the container shows none or its file does not load. bloom-player shows a lone
 * picture as the container's background image, and any other as an <img> inside it.
 */
async function getPictureWidth(canvas: Locator): Promise<number> {
    return canvas.evaluate(async (element) => {
        const img = element.querySelector("img");
        const background = getComputedStyle(element).backgroundImage;
        const url =
            img?.currentSrc ||
            /url\(["']?(.*?)["']?\)/.exec(background)?.[1] ||
            "";
        if (!url) return 0;
        const picture = new Image();
        picture.src = url;
        try {
            await picture.decode();
        } catch {
            return 0;
        }
        return picture.naturalWidth;
    });
}

/** `text` with each run of white space made one space, as the saved book and the bubble differ. */
function squeezed(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

test("a shell downloaded from Bloom Library can be translated into three languages, and the BloomPUB preview shows each [Test Case ID 130]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const downloaded = await step(
        "Download The Moon and the Cap from Bloom Library into the collection",
        async () => {
            let folder = "";
            await bloomApp.restart(async () => {
                folder = await downloadBookFromBloomLibrary(
                    kBookId,
                    bloomApp.collectionDir,
                );
            });
            return folder;
        },
    );
    if (!downloaded) throw new Error("The book was not downloaded.");
    const page = bloomApp.page;

    const made = await step("Make a book from it", async () => {
        const book = await makeBookFromBookInCollection(page, downloaded);
        return { book, contentPages: await getContentPages(page) };
    });
    if (!made) throw new Error("No book was made from the download.");
    const { book } = made;
    const firstPage = made.contentPages[0];
    expect(firstPage, "The book has no content page.").toBeTruthy();

    // The shell's own text on page 1, as the new book saved it before any translation.
    const shellTexts = await readSavedTextBoxTexts(
        page,
        book,
        firstPage.id,
        kGroup,
    );
    expect(
        shellTexts[kEnglish],
        `Sanity check: page 1 of the shell should have English text. It has ${JSON.stringify(shellTexts)}.`,
    ).toBeTruthy();
    expect(
        shellTexts[kFrench],
        `Sanity check: page 1 of the shell should have French text. It has ${JSON.stringify(shellTexts)}.`,
    ).toBeTruthy();
    for (const language of [kHindi, kTamil])
        expect(
            shellTexts[language] ?? "",
            `Sanity check: the shell should have no ${language} text on page 1.`,
        ).toBe("");

    await step(
        "Page 1 shows the Hindi box, and its bubble offers English and French",
        async () => {
            await goToPage(page, firstPage.id);
            await expectLanguagesShownInGroup(
                page,
                kGroup,
                [kHindi],
                "A new book from the shell should show only Language 1, Hindi.",
            );
            const bubble = await bubbleOfHindiBox(page);
            expect(
                Object.keys(bubble).sort(),
                "The Hindi box's source bubble should offer the shell's two languages.",
            ).toEqual([kEnglish, kFrench]);
            expect(squeezed(bubble[kEnglish])).toBe(shellTexts[kEnglish]);
            expect(squeezed(bubble[kFrench])).toBe(shellTexts[kFrench]);
        },
    );

    await step("Paste the Hindi text into the Hindi box", async () => {
        await pasteTextInGroup(page, kGroup, kHindi, kHindiText);
    });

    await step(
        "Show English: its box holds the shell's English, and English leaves the bubble",
        async () => {
            await setContentLanguages(page, [kHindi, kEnglish]);
            await expectLanguagesShownInGroup(
                page,
                kGroup,
                [kHindi, kEnglish],
                "With English shown, page 1 should show the Hindi and English boxes.",
            );
            const boxes = await getShownBoxesTopToBottom(page, kGroup);
            expect(
                boxes.map((box) => box.lang),
                "The English box should be below the Hindi box.",
            ).toEqual([kHindi, kEnglish]);
            expect(squeezed(boxes[0].text)).toBe(kHindiText);
            expect(squeezed(boxes[1].text)).toBe(shellTexts[kEnglish]);
            const bubble = await bubbleOfHindiBox(page);
            expect(
                Object.keys(bubble),
                "With the English box showing, the bubble should offer only French.",
            ).toEqual([kFrench]);
        },
    );

    await step(
        "Show Tamil, and paste the Tamil text into its box",
        async () => {
            await setContentLanguages(page, [kHindi, kEnglish, kTamil]);
            await expectLanguagesShownInGroup(
                page,
                kGroup,
                [kHindi, kEnglish, kTamil],
                "With Tamil shown, page 1 should show the Hindi, English and Tamil boxes.",
            );
            const bubble = await bubbleOfHindiBox(page);
            expect(
                Object.keys(bubble),
                "With Tamil shown too, the bubble should still offer only French.",
            ).toEqual([kFrench]);
            await pasteTextInGroup(page, kGroup, kTamil, kTamilText);
            const boxes = await getShownBoxesTopToBottom(page, kGroup);
            expect(
                boxes.map((box) => box.lang),
                "The Tamil box should be below the English box.",
            ).toEqual([kHindi, kEnglish, kTamil]);
            expect(boxes.map((box) => squeezed(box.text))).toEqual([
                kHindiText,
                shellTexts[kEnglish],
                kTamilText,
            ]);
        },
    );

    await step(
        "The book saved the translations beside the shell's own text",
        async () => {
            // Leaving the page saves it.
            await switchTab(page, "publish");
            const saved = await readSavedTextBoxTexts(
                page,
                book,
                firstPage.id,
                kGroup,
            );
            expect(saved[kHindi]).toBe(kHindiText);
            expect(saved[kTamil]).toBe(kTamilText);
            expect(saved[kEnglish]).toBe(shellTexts[kEnglish]);
            expect(saved[kFrench]).toBe(shellTexts[kFrench]);
        },
    );

    const player = await step(
        "The BloomPUB screen lists the three languages, checked and greyed out",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            // The list names each language as Bloom does; the collection gives Hindi and Tamil no
            // names of its own, so take the names from Bloom rather than guess them.
            const names = Object.fromEntries(
                (await getLanguagesInBook(page)).map((l) => [l.code, l.name]),
            );
            for (const language of [kHindi, kEnglish, kTamil, kFrench])
                expect(
                    names[language],
                    `Bloom should report ${language} among the book's languages; it reports ${JSON.stringify(names)}.`,
                ).toBeTruthy();
            // The languages the book shows are checked and greyed out, since a publication must
            // carry them. Hindi and Tamil are on page 1 only, so they are incomplete
            // translations. French, which the book does not show, is left to the person.
            await expectLanguageRowsInAnyOrder(
                page,
                "text",
                [
                    {
                        name: names[kHindi],
                        incomplete: true,
                        checked: true,
                        disabled: true,
                    },
                    {
                        name: names[kEnglish],
                        incomplete: false,
                        checked: true,
                        disabled: true,
                    },
                    {
                        name: names[kTamil],
                        incomplete: true,
                        checked: true,
                        disabled: true,
                    },
                    {
                        name: names[kFrench],
                        incomplete: false,
                        checked: false,
                        disabled: false,
                    },
                ],
                "Each language the book shows should be listed, checked and greyed out",
            );
            return showBloomPubPreview(page);
        },
    );
    if (!player) throw new Error("The BloomPUB preview never showed.");

    await step("The preview shows page 1 in all three languages", async () => {
        const previewPage = await showPreviewPage(player, firstPage.id);
        await expect
            .poll(() => getShownPreviewTexts(previewPage), {
                timeout: slowed(30000),
                message:
                    "The preview's page 1 should show the three languages' texts.",
            })
            .toEqual([
                { lang: kHindi, text: kHindiText },
                { lang: kEnglish, text: shellTexts[kEnglish] },
                { lang: kTamil, text: kTamilText },
            ]);
        expect(
            await getPreviewLanguageTags(player),
            "bloom-player's language chooser should offer the three languages the book carries.",
        ).toEqual([kEnglish, kHindi, kTamil].sort());
    });

    await step(
        "Choosing Tamil in the preview leaves the picture and the Tamil text",
        async () => {
            await choosePreviewLanguage(player, kTamil);
            const previewPage = await showPreviewPage(player, firstPage.id);
            await expect
                .poll(() => getShownPreviewTexts(previewPage), {
                    timeout: slowed(30000),
                    message:
                        "With Tamil chosen, page 1 should show only the Tamil text.",
                })
                .toEqual([{ lang: kTamil, text: kTamilText }]);
            const canvas = previewPage
                .locator(".bloom-canvas, .bloom-imageContainer")
                .first();
            await expect(
                canvas,
                "With Tamil chosen, page 1 should still show its picture.",
            ).toBeVisible();
            expect(
                await getPictureWidth(canvas),
                "With Tamil chosen, page 1's picture should be one that loads.",
            ).toBeGreaterThan(0);
        },
    );
});
