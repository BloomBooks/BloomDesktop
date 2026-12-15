// The Bloom Accessibility Checker's "Ace by DAISY Automated Checks" tab runs Ace by DAISY, a
// Node.js program a person installs separately, on the book's ePUB. On a computer without it, the
// tab must tell the person how to install it, rather than show a meaningless error (BL-11696,
// where it showed the raw JSON of a failed request).
//
// Automates the manual test "Ace Not Installed Message" (Test Case ID 250): the user gets a
// helpful message if Ace by DAISY is not installed.
//
// Bloom finds Ace through npm, which it looks for on its PATH (AccessibilityCheckApi.
// FindAceByDaisyOrTellUser). So the test restarts Bloom with a PATH that has no Node.js on it,
// which is how Bloom sees a computer where Ace was never installed, whatever this machine has.

import { expect, test } from "../fixtures/bloomTest";
import {
    openAccessibilityChecker,
    openAceByDaisyTab,
    pathWithoutNodeJs,
    waitForAceByDaisyLog,
} from "../helpers/accessibilityChecker";
import { getUiString } from "../helpers/api";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { openEpubPublishScreen } from "../helpers/epubPublish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "ace-not-installed",
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Where Bloom's instructions send a person to install Ace by DAISY on Windows. */
const ACE_INSTRUCTIONS_URL =
    "https://inclusivepublishing.org/toolbox/accessibility-checker/getting-started/";

test("the Ace by DAISY tab says how to install Ace when it is not installed [Test Case ID 250]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));

    // The publish helpers and the log lines this test reads are in English. The UI language is
    // a user setting, so it lasts through the restart below.
    await step("Show Bloom in English", () =>
        setUiStateViaApi(bloomApp, "en", false),
    );

    const page = (await step(
        "Start Bloom on a computer without Node.js, and so without Ace by DAISY",
        () =>
            bloomApp.restart(undefined, {
                path: pathWithoutNodeJs(),
            }),
    ))!;

    await step("Make a book", () => makeBookFromTemplate(page, "Basic Book"));

    const checker = (await step(
        "Open the Accessibility Checker from the ePUB screen",
        async () => {
            await openEpubPublishScreen(page);
            return openAccessibilityChecker(page);
        },
    ))!;

    const findingAce = await getUiString(
        checker,
        "AccessibilityCheck.FindingAce",
        "Finding Ace by DAISY on this computer...",
    );

    const log = (await step(
        "Choose the Ace by DAISY Automated Checks tab",
        async () => {
            const status = await openAceByDaisyTab(checker);
            // Any other failure the tab shows as the raw error of the request, which is what
            // BL-11696 was.
            expect(
                status,
                "Bloom should answer that it could not run Ace, having said why in the tab's log.",
            ).toBe(417);
            return waitForAceByDaisyLog(checker, (line) =>
                line.links.includes(ACE_INSTRUCTIONS_URL),
            );
        },
    ))!;

    await step(
        "The tab says it is looking for Ace, that it found no npm, and how to install Ace",
        async () => {
            expect(
                log[0]?.text,
                "The tab should first say that it is looking for Ace by DAISY.",
            ).toBe(findingAce);
            const notFound = log.find(
                (line) => line.text === "Could not find npm.",
            );
            expect(
                notFound?.severity,
                `The tab should say, as an error, that it could not find npm. It showed: ${JSON.stringify(log)}`,
            ).toBe("error");
            // What Windows' own "where" said when it found no npm, in the language of Windows
            // ("INFO: Could not find files for the given pattern(s)." in English).
            const whatWindowsSaid = log
                .slice(1, log.indexOf(notFound!))
                .filter(
                    (line) => line.severity === "error" && line.text !== "",
                );
            expect(
                whatWindowsSaid,
                `Before that, the tab should show, as an error, what Windows said when it looked for npm. It showed: ${JSON.stringify(log)}`,
            ).not.toEqual([]);
            const instructions = log.filter((line) =>
                line.links.includes(ACE_INSTRUCTIONS_URL),
            );
            expect(
                instructions.map((line) => line.text),
                "The tab should have one line that links to the instructions for installing Ace by DAISY.",
            ).toEqual([
                "Please follow these instructions to install the Ace by DAISY system on this computer.",
            ]);
            expect(
                log.indexOf(instructions[0]),
                "The instructions should come after the error that says why they are needed.",
            ).toBeGreaterThan(log.indexOf(notFound!));
            // The tab adds the raw error of a failed request to the log once Bloom has answered,
            // which it has by now (openAceByDaisyTab waited for the answer).
            expect(
                log.filter((line) =>
                    line.text.includes("The API call to Ace By Daisy failed"),
                ),
                "The tab should not show the raw error of a failed request (BL-11696).",
            ).toEqual([]);
        },
    );
});
