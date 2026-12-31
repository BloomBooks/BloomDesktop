// Once Bloom has filed a problem report, the Report a Problem dialog shows a link to the new issue
// on YouTrack, and a click on that link opens it in the system browser at once. Automates the
// manual test "YouTrack Link Opens Browser" (Test Case ID 741): "Verify that clicking on the
// Youtrack link in the Report a Problem dialog opens a browser tab immediately on the new issue."
//
// The case files a real (fake) report on Bloom's YouTrack and then deletes it. The test files
// nothing: it answers the dialog's own request to Bloom, problemReport/submit, with the answer that
// Bloom gives once YouTrack has made an issue (ProblemReportApi: `{ issueLink }`), naming an issue
// that does not exist. So the request never reaches Bloom, and Bloom sends nothing anywhere. What
// the test checks is the dialog's side: that it shows the link that Bloom answered with, and that a
// click on it has Bloom hand that address to the system browser. A test cannot read the system
// browser, so it reads the address from Bloom's log (helpers/externalLinks.ts). Whether YouTrack
// then shows the issue is not checked.
//
// The system browser takes the foreground, so the test runs only where Bloom may take it: on CI,
// or with BLOOM_E2E_DONT_DISTURB=0.

import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { getAddressesStartedOutsideBloom } from "../helpers/externalLinks";
import { withReportAProblemDialog } from "../helpers/problemReport";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "report-problem-issue-link", languages: ["en"] },
});

// An address in the form that Bloom makes for a new issue, for an issue that YouTrack does not
// have, so that the browser that the click opens shows nobody's real report.
const kIssueLink =
    "https://issues.bloomlibrary.org/youtrack/issue/BL-E2E-TC741";

test("The new issue's link in Report a Problem opens the issue in the browser [Test Case ID 741]", async ({
    bloomApp,
    page,
    problemDialogWatcher,
    step,
}) => {
    test.skip(
        launchWithDontDisturb(),
        "The system browser takes the foreground, so this runs only where Bloom may take it: " +
            "on CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );

    await withReportAProblemDialog(
        page,
        problemDialogWatcher,
        async (dialog) => {
            const submitRequests: string[] = [];
            await step(
                "Submit a report, with Bloom's answer standing in for YouTrack",
                async () => {
                    await dialog.route(
                        // Any address that names the request, so that no form of it gets past to Bloom.
                        /\/bloom\/api\/problemReport\/submit/i,
                        async (route) => {
                            submitRequests.push(route.request().url());
                            await route.fulfill({
                                json: { issueLink: kIssueLink },
                            });
                        },
                    );
                    await dialog
                        .locator(
                            ".problem-dialog .what_were_you_doing textarea",
                        )
                        .first()
                        .fill("TC-741 e2e: a report that is never sent");
                    await dialog
                        .locator(".problem-dialog .email input")
                        .fill("tc741-e2e@example.com");
                    await dialog
                        .getByTestId("ReportProblemDialog.SubmitButton")
                        .click();
                    await expect
                        .poll(() => submitRequests.length, {
                            message:
                                "Submit never asked Bloom for problemReport/submit, so the " +
                                "dialog did not try to file the report",
                        })
                        .toBe(1);
                },
            );

            const link = dialog.locator(
                `.problem-dialog a[href="${kIssueLink}"]`,
            );
            await step("Check that the dialog shows the new issue's link", () =>
                expect(
                    link,
                    "the link to the new issue, once the report was filed",
                ).toHaveText(kIssueLink),
            );

            await step(
                "Click the link; Bloom opens the issue in the system browser",
                async () => {
                    const startedBefore =
                        getAddressesStartedOutsideBloom(bloomApp).length;
                    await link.click();
                    await expect
                        .poll(
                            () =>
                                getAddressesStartedOutsideBloom(bloomApp).slice(
                                    startedBefore,
                                ),
                            {
                                // "Immediately": Bloom starts the browser as it handles the click.
                                timeout: slowed(10000),
                                message: `the issue's link did not have Bloom open ${kIssueLink} in the system browser`,
                            },
                        )
                        .toEqual([kIssueLink]);
                },
            );
        },
    );
});
