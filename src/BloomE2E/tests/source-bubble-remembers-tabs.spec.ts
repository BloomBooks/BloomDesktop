// Which languages a source bubble puts first. Bloom remembers the two source languages a person
// chose last in source bubbles (LastSourceLanguageViewed and LastSourceLanguageViewed2 in the user
// settings), puts those two first as the bubble's tabs, on every page and after a restart, and
// puts the collection's Language 2 first until someone has chosen (SmartOrderSourceTabs in
// BloomSourceBubbles.tsx). Each language in a bubble has a copy button, which puts its text on the
// clipboard.
//
// Automates the manual test "Source Tabs" (Test Case ID 755).
//
// The case has the tester make a derivative of an Open Bible Story in a collection whose
// Language 2 is German, then choose Hausa and then Swahili in the source bubble of page 1. The test
// does the same with "01.The Creation" (https://bloomlibrary.org/book/ZG2HCrCvtn), an Open Bible
// Story whose pages have French, Hausa, Swahili ("swh"), German, English and Spanish text, so the
// test needs bloomlibrary.org to be reachable. A person downloads the book with the website's
// "Download into Bloom Editor" button, a trip through the system browser that a test cannot drive;
// the test copies the book's files the way Bloom's download does (helpers/bloomLibraryDownload.ts)
// and makes its book from that copy. The collection's Language 1 is Tok Pisin, which the book has
// no text in, so every language of the book is in the bubble.
//
// The case starts by deleting Bloom's user settings, so that Bloom has remembered no source
// language yet. Every Bloom the fixture launches starts with a user settings folder of its own that
// is empty, and the restart keeps it, as a real restart keeps the user's settings.
//
// Bloom shows the first two languages of a bubble as tabs and puts the rest in a dropdown beside
// them. With six languages, Hausa and Swahili start in the dropdown, so the test chooses them from
// there, as a person does.

import { expect, test } from "../fixtures/bloomTest";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import { copyToClipboard, getClipboard } from "../helpers/clipboard";
import {
    editBook,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
} from "../helpers/bookMaking";
import {
    chooseSourceBubbleLanguage,
    clickSourceBubbleCopyButton,
    getSourceBubble,
    getSourceBubbleTabs,
    getSourceBubbleText,
} from "../helpers/sourceBubbles";
import { readSavedUserSetting } from "../helpers/userSettings";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

/** Language 1 is one the book has no text in; Language 2 is German, as the case says. */
const kVernacular = "tpi";
const kLanguage2 = "de";

test.use({
    collectionSpec: {
        name: "source-bubble-remembers-tabs",
        languages: [kVernacular, kLanguage2],
    },
});

/** "01.The Creation", an Open Bible Story on bloomlibrary.org. */
const kBookId = "ZG2HCrCvtn";

const kHausa = "ha";
const kSwahili = "swh";

/** The beginning of the Swahili text of the book's first two pages, to be sure of the page. */
const kSwahiliStarts = ["Hivi ndivyo mwanzo", "Ndipo Mungu akasema"];

const kGroup = ".bloom-translationGroup";

/**
 * Show the source bubble of the page's text box, the way a person does by clicking in the box, and
 * check that the page is the one the test means.
 */
async function showBubble(page: Page, pageIndex: number): Promise<void> {
    const bubble = await getSourceBubble(page, kGroup, kVernacular);
    expect(bubble.shown, `Page ${pageIndex + 1} shows no source bubble.`).toBe(
        true,
    );
    const swahili = bubble.texts.find((text) => text.lang === kSwahili);
    expect(
        swahili?.text.startsWith(kSwahiliStarts[pageIndex]),
        `The bubble's Swahili text is not page ${pageIndex + 1}'s; it is "${swahili?.text}".`,
    ).toBe(true);
}

/**
 * Check that the bubble has its two tabs, that they start with these languages, and that it shows
 * the first one's text alone. Bloom may still be rebuilding the bubble, so this keeps looking until
 * the bubble is as expected or the time is up.
 */
async function expectTabs(
    page: Page,
    first: string[],
    says: string,
): Promise<void> {
    await expect(async () => {
        const tabs = await getSourceBubbleTabs(page, kGroup);
        const shows = `${says} The bubble's tabs are ${JSON.stringify(tabs.tabs)}, with ${JSON.stringify(tabs.dropdown)} in the dropdown, and it shows ${JSON.stringify(tabs.showing)}.`;
        // With six languages, Bloom shows two as tabs and puts the rest in the dropdown.
        expect(tabs.tabs.length, shows).toBe(2);
        expect(tabs.tabs.slice(0, first.length), shows).toEqual(first);
        expect(tabs.showing, shows).toEqual([first[0]]);
    }).toPass({ timeout: slowed(15000) });
}

test("the source bubble remembers the last two languages chosen, across pages and a restart [Test Case ID 755]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const downloaded = await step(
        "Download an Open Bible Story from Bloom Library into the collection",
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
    let page = bloomApp.page;

    const made = await step("Make a derivative of it", async () => {
        await switchTab(page, "collection");
        const book = await makeBookFromBookInCollection(page, downloaded);
        return { book, contentPages: await getContentPages(page) };
    });
    if (!made) throw new Error("No book was made from the download.");
    const { book, contentPages } = made;
    expect(
        contentPages.length,
        "The book has fewer than two content pages.",
    ).toBeGreaterThanOrEqual(2);

    await step("Go to page 1: German, Language 2, is chosen", async () => {
        await goToPage(page, contentPages[0].id);
        await showBubble(page, 0);
        await expectTabs(
            page,
            [kLanguage2],
            "Page 1, before any language was chosen: German should be the first tab, and showing.",
        );
        const tabs = await getSourceBubbleTabs(page, kGroup);
        expect(
            [...tabs.tabs, ...tabs.dropdown].sort(),
            "The bubble does not offer the book's six languages.",
        ).toEqual(["de", "en", "es", "fr", "ha", "swh"]);
        expect(
            tabs.dropdown,
            `Hausa and Swahili should start in the bubble's dropdown; it holds ${JSON.stringify(tabs.dropdown)}.`,
        ).toEqual(expect.arrayContaining([kHausa, kSwahili]));
    });

    await step("Choose Hausa and then Swahili in the bubble", async () => {
        await chooseSourceBubbleLanguage(page, kGroup, kHausa);
        await expectTabs(
            page,
            [kHausa, kLanguage2],
            "Page 1, after choosing Hausa: Hausa and then German should be the tabs, with Hausa showing.",
        );
        await chooseSourceBubbleLanguage(page, kGroup, kSwahili);
        await expectTabs(
            page,
            [kSwahili, kHausa],
            "Page 1, after choosing Swahili: Swahili and then Hausa should be the tabs, with Swahili showing.",
        );
    });

    await step("Go to the next page: Swahili and then Hausa", async () => {
        await goToPage(page, contentPages[1].id);
        await showBubble(page, 1);
        await expectTabs(
            page,
            [kSwahili, kHausa],
            "Page 2: Swahili and then Hausa should be the tabs, with Swahili showing.",
        );
    });

    await step("Check that Bloom saved the two languages", async () => {
        await expect
            .poll(
                async () => [
                    await readSavedUserSetting(
                        bloomApp.userSettingsDir,
                        "LastSourceLanguageViewed",
                    ),
                    await readSavedUserSetting(
                        bloomApp.userSettingsDir,
                        "LastSourceLanguageViewed2",
                    ),
                ],
                {
                    timeout: slowed(15000),
                    message:
                        "Bloom's user settings do not hold Swahili and then Hausa as the source languages viewed last.",
                },
            )
            .toEqual([kSwahili, kHausa]);
    });

    const restarted = await step(
        "Restart Bloom and go back into the book",
        async () => {
            const restarted = await bloomApp.restart();
            await editBook(restarted, book);
            return restarted;
        },
    );
    if (!restarted) throw new Error("Bloom was not restarted.");
    page = restarted;

    for (const [index, contentPage] of contentPages.slice(0, 2).entries()) {
        await step(
            `After the restart, page ${index + 1}: Swahili and then Hausa`,
            async () => {
                await goToPage(page, contentPage.id);
                await showBubble(page, index);
                await expectTabs(
                    page,
                    [kSwahili, kHausa],
                    `After the restart, page ${index + 1}: Swahili and then Hausa should be the tabs, with Swahili showing.`,
                );
            },
        );
    }

    await step(
        "Click the copy button: the Swahili text goes onto the clipboard",
        async () => {
            // The clipboard holds something else first, so that the copy is seen to replace it.
            await copyToClipboard(page, { text: "Not the source text." });
            const swahili = await getSourceBubbleText(page, kGroup, kSwahili);
            await clickSourceBubbleCopyButton(page, kGroup, kSwahili);
            await expect
                .poll(
                    async () =>
                        ((await getClipboard(page)).text ?? "")
                            .replace(/\s+/g, " ")
                            .trim(),
                    {
                        timeout: slowed(15000),
                        message:
                            "The copy button did not put the bubble's Swahili text on the clipboard.",
                    },
                )
                .toBe(swahili);
        },
    );
});
