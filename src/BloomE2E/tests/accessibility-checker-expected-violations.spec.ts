// The Bloom Accessibility Checker's "Ace by DAISY Automated Checks" tab runs Ace by DAISY on the
// book's ePUB and shows Ace's report. For a book that Bloom made, the only serious trouble that
// report should find is a picture with no description: Ace files that as a critical violation of
// WCAG 2.0 A (its rule "image-alt"). Anything else it finds in the ePUB Bloom makes is to be no
// worse than serious; BL-11704 lists the ones the team lives with.
//
// Automates the manual test "Expected Accessibility Violations" (Test Case ID 251).
//
// Ace by DAISY is a Node.js program that a person installs separately. The test installs a pinned
// version where only the tests use it (aceByDaisyEnvironment) and restarts Bloom so that npm,
// through which Bloom finds Ace, names that copy.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    aceByDaisyEnvironment,
    getAceByDaisyImages,
    getAceByDaisyReport,
    getAceByDaisySummary,
    getAceByDaisyViolations,
    holdAceReportsFolder,
    kAceByDaisyVersion,
    openAccessibilityChecker,
    openAceByDaisyTab,
} from "../helpers/accessibilityChecker";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { openEpubPublishScreen } from "../helpers/epubPublish";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import { enableToolForBook } from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "ace-expected-violations",
        languages: ["en"],
        // Publishing an ePUB needs a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);
/** The cover's picture, which the test leaves without a description. */
const UNDESCRIBED_PICTURE = Path.join(IMAGES, "bird.png");
/** The content page's picture, which the test describes. */
const DESCRIBED_PICTURE = Path.join(IMAGES, "blue-square.png");
const DESCRIPTION = "A blue square.";

/** Ace's rule for a picture with no alternative text, which is how Bloom's ePUB marks a picture
 * that has no description. */
const IMAGE_ALT = "image-alt";

/** Lets other test runs on this computer use the Ace by DAISY reports folder again. */
let releaseAceReportsFolder: (() => void) | undefined;
test.afterEach(() => {
    releaseAceReportsFolder?.();
    releaseAceReportsFolder = undefined;
});

test("Ace by DAISY finds only missing image descriptions critical in Bloom's ePUB [Test Case ID 251]", async ({
    bloomApp,
    step,
}) => {
    // Installing Ace the first time takes a few minutes, and Ace takes up to a minute a try.
    test.setTimeout(slowed(1200000));

    const environment = (await step(
        `Install Ace by DAISY ${kAceByDaisyVersion} for this test, unless an earlier run did`,
        () => aceByDaisyEnvironment(),
    ))!;

    // The publish helpers read the ePUB screen in English. The UI language is a user setting, so
    // it lasts through the restart below.
    await step("Show Bloom in English", () =>
        setUiStateViaApi(bloomApp, "en", false),
    );

    const page = (await step(
        "Start Bloom where npm finds that Ace by DAISY",
        () => bloomApp.restart(undefined, { environment }),
    ))!;

    const pictures = (await step(
        "Make a book with a picture on its cover that has no description, and a picture on a content page that has one",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await enableToolForBook(page, bookFolder, "imageDescription");
            const cover = (await getPages(page))[0];
            const [contentPage] = await getContentPages(page);
            expect(
                cover.isContentPage,
                "test setup: the first page is the cover",
            ).toBe(false);

            await goToPage(page, cover.id);
            await chooseImageFile(page, UNDESCRIBED_PICTURE);
            const undescribed = (await getImagePlacement(page)).fileName;

            await goToPage(page, contentPage.id);
            await chooseImageFile(page, DESCRIBED_PICTURE);
            const described = (await getImagePlacement(page)).fileName;
            await openImageDescriptionTool(page);
            await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);
            return { undescribed, described };
        },
    ))!;

    const checker = (await step(
        "Open the Accessibility Checker from the ePUB screen",
        async () => {
            await openEpubPublishScreen(page);
            return openAccessibilityChecker(page);
        },
    ))!;

    releaseAceReportsFolder = (await step(
        "Wait until no other test run on this computer uses the Ace by DAISY reports folder",
        () => holdAceReportsFolder(),
    ))!;

    const report = (await step(
        "Choose the Ace by DAISY Automated Checks tab and wait for Ace's report",
        async () => {
            const status = await openAceByDaisyTab(checker);
            expect(
                status,
                "Bloom should run Ace by DAISY and answer with its report",
            ).toBe(200);
            return getAceByDaisyReport(checker);
        },
    ))!;

    const violations = (await step("Read the report's violations", () =>
        getAceByDaisyViolations(report),
    ))!;
    // Shown in the test's output, so that a reader can see what Ace finds besides the pictures
    // without opening the report.
    console.log(
        `Ace by DAISY ${kAceByDaisyVersion} found: ${JSON.stringify(
            violations.map(({ rule, impact, ruleset, file }) => ({
                rule,
                impact,
                ruleset,
                file,
            })),
        )}`,
    );

    await step(
        "The picture without a description is a critical WCAG 2.0 A violation, and the described one is not",
        async () => {
            const missingDescriptions = violations.filter(
                (violation) => violation.rule === IMAGE_ALT,
            );
            expect(
                missingDescriptions.map((violation) =>
                    violation.html.includes(pictures.undescribed),
                ),
                `Ace should report the cover's picture (${pictures.undescribed}), which has no description, and only it, as having no alternative text. It reported: ${JSON.stringify(missingDescriptions)}`,
            ).toEqual([true]);
            expect(
                missingDescriptions.map(({ impact, ruleset }) => ({
                    impact,
                    ruleset,
                })),
                "Ace should file the missing description as a critical violation of WCAG 2.0 A",
            ).toEqual([{ impact: "critical", ruleset: "wcag2a" }]);

            // Ace's silence about the described picture means something only if the ePUB has it.
            const images = await getAceByDaisyImages(report);
            const altsOf = (fileName: string) =>
                images
                    .filter((image) => image.src.split("/").pop() === fileName)
                    .map((image) => image.alt);
            expect(
                altsOf(pictures.described),
                `Ace should find the content page's picture (${pictures.described}) in the ePUB once, with its description as its alternative text. It found these pictures: ${JSON.stringify(images)}`,
            ).toEqual([DESCRIPTION]);
            expect(
                altsOf(pictures.undescribed),
                `Ace should find the cover's picture (${pictures.undescribed}) in the ePUB once, with no alternative text. It found these pictures: ${JSON.stringify(images)}`,
            ).toEqual([undefined]);
            expect(
                violations.filter((violation) =>
                    violation.html.includes(pictures.described),
                ),
                `Ace should find nothing wrong with the content page's picture (${pictures.described}), which has a description`,
            ).toEqual([]);

            const summary = await getAceByDaisySummary(report);
            expect(
                summary["WCAG 2.0 A"]?.critical,
                `the report's summary should count the missing description as a critical WCAG 2.0 A violation. It showed: ${JSON.stringify(summary)}`,
            ).toBe(1);
        },
    );

    await step("Nothing else in the report is critical", async () => {
        expect(
            violations.filter(
                (violation) =>
                    violation.rule !== IMAGE_ALT &&
                    violation.impact === "critical",
            ),
            "Ace should find nothing critical in Bloom's ePUB but the missing image description",
        ).toEqual([]);
        const summary = await getAceByDaisySummary(report);
        expect(
            summary["Total"]?.critical,
            `the report's summary should have no critical violation but the missing description. It showed: ${JSON.stringify(summary)}`,
        ).toBe(1);
    });
});
