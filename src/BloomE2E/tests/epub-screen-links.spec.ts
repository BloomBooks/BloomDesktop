// Every link on the Publish tab's ePUB screen opens what it is about, and leaves the screen as it
// was. Automates the manual test "Click ePUB Preview Links" (Test Case ID 159): "Click every link
// in the ePUB preview screen."
//
// The screen has three kinds of link (ePUBPublishScreen.tsx, ePUBHelpGroup.tsx,
// ePUBSettingsGroup.tsx):
// - Help links ("About ePUBs", "Publish tab tasks overview", and "Some Bloom features" in the notes
//   beside Save...). Each must open Bloom's help file at a topic that exists and is about what the
//   link says (helpers/helpWindow.ts reads the Windows help viewer).
// - Links to the docs website ("About ePUB Readers & Bloom", and "see our research and
//   recommendations" in the notes). Bloom hands such an address to the system browser, which no test
//   can read, so the test reads the address that Bloom handed over from Bloom's log
//   (helpers/externalLinks.ts). Whether the website then shows the page is not checked.
// - Links that open a window of Bloom's ("Accessibility Checker", "Book Metadata"). Each must open
//   its window.
// After each click, Bloom's window must still show the ePUB screen: a link that took Bloom's own
// window to its address would leave the person with no way back.
//
// The help window and the system browser take the foreground, so the test runs only where Bloom
// may take it: on CI, or with BLOOM_E2E_DONT_DISTURB=0.

import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { openAccessibilityChecker } from "../helpers/accessibilityChecker";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    bookMetadataField,
    clickBookMetadataOk,
    expectEpubScreenStillShown,
    getEpubScreenLink,
    openBookMetadataDialog,
    openEpubPublishScreen,
} from "../helpers/epubPublish";
import { getAddressesStartedOutsideBloom } from "../helpers/externalLinks";
import { openHelpAndReadTopic } from "../helpers/helpWindow";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "epub-screen-links",
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    // The test reads Bloom's log, which this Bloom must not share with any other.
    tempFolderName: "epub-screen-links-temp",
});

/** A link of the ePUB screen, by the localization key of its text and that text in English. */
interface IScreenLink {
    l10nKey: string;
    english: string;
    /** Whether the link is the part in square brackets of a sentence (PWithLink.tsx). */
    inSentence: boolean;
}

/** The help links, each with what the title of the topic that it opens must name. */
const kHelpLinks: (IScreenLink & { about: RegExp })[] = [
    {
        l10nKey: "PublishTab.Epub.Help.AboutEpubs",
        english: "About ePUBs",
        inSentence: false,
        about: /ePUB/i,
    },
    {
        l10nKey: "PublishTab.TasksOverview",
        english: "Publish tab tasks overview",
        inSentence: false,
        about: /Publish/i,
    },
    {
        l10nKey: "PublishTab.Epub.FeatureLimitations",
        english:
            "[Some Bloom features] are not supported by most or all ePUB readers.",
        inSentence: true,
        about: /ePUB/i,
    },
];

/** The links to the docs website, each with the address that it must hand to the system browser. */
const kWebsiteLinks: (IScreenLink & { address: string })[] = [
    {
        l10nKey: "PublishTab.Epub.AboutReaders",
        english: "About ePUB Readers & Bloom",
        inSentence: false,
        address: "https://docs.bloomlibrary.org/ePUB-notes/",
    },
    {
        l10nKey: "PublishTab.Epub.ReaderRecommendations",
        english:
            "Most ePUB readers are very low quality ([see our research and recommendations]).",
        inSentence: true,
        address: "https://docs.bloomlibrary.org/ePUB-notes/",
    },
];

test("Every link of the ePUB screen opens what it is about [Test Case ID 159]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.skip(
        launchWithDontDisturb(),
        "Bloom's help window and the system browser take the foreground, so this runs only " +
            "where Bloom may take it: on CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );
    const pid = bloomApp.bloomPid;

    await makeBookFromTemplate(page, "Basic Book");
    await switchTab(page, "publish");
    await openEpubPublishScreen(page);
    const screenUrl = page.url();

    for (const link of kHelpLinks) {
        await step(`Help link "${link.english}"`, async () => {
            const what = `the ePUB screen's "${link.english}" link`;
            const anchor = await getEpubScreenLink(
                page,
                link.l10nKey,
                link.english,
                link.inSentence,
            );
            await expect(anchor, `${what} is showing`).toBeVisible();
            const shown = await openHelpAndReadTopic(
                pid,
                () => anchor.click(),
                what,
            );
            expect(shown.helpFile, `the help file that ${what} opened`).toBe(
                "Bloom.chm",
            );
            expect(
                shown.title,
                `the title of the topic that ${what} opened (${shown.topic})`,
            ).toMatch(link.about);
            await expectEpubScreenStillShown(
                page,
                screenUrl,
                `after a click on ${what}`,
            );
        });
    }

    for (const link of kWebsiteLinks) {
        await step(`Website link "${link.english}"`, async () => {
            const what = `the ePUB screen's "${link.english}" link`;
            const anchor = await getEpubScreenLink(
                page,
                link.l10nKey,
                link.english,
                link.inSentence,
            );
            await expect(anchor, `${what} is showing`).toBeVisible();
            const startedBefore =
                getAddressesStartedOutsideBloom(bloomApp).length;
            await anchor.click();
            await expect
                .poll(
                    () =>
                        getAddressesStartedOutsideBloom(bloomApp).slice(
                            startedBefore,
                        ),
                    {
                        timeout: slowed(30000),
                        message: `${what} did not have Bloom open ${link.address} in the system browser`,
                    },
                )
                .toEqual([link.address]);
            await expectEpubScreenStillShown(
                page,
                screenUrl,
                `after a click on ${what}`,
            );
        });
    }

    await step('"Book Metadata" link', async () => {
        await openBookMetadataDialog(page);
        await expect(
            bookMetadataField(page, "summary"),
            "the Book Metadata dialog shows the book's summary box",
        ).toBeVisible();
        await clickBookMetadataOk(page);
        await expectEpubScreenStillShown(
            page,
            screenUrl,
            'after the "Book Metadata" dialog closed',
        );
    });

    // Last, since the checker's window stays open until Bloom closes.
    await step('"Accessibility Checker" link', async () => {
        const checker = await openAccessibilityChecker(page);
        expect(
            await checker.getByRole("tab").count(),
            "the Accessibility Checker shows its tabs",
        ).toBeGreaterThan(0);
        await expectEpubScreenStillShown(
            page,
            screenUrl,
            'after a click on the "Accessibility Checker" link',
        );
    });
});
