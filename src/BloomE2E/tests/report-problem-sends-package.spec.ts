// Test Case ID 42, "Report Problem Sends Package": a person reports a problem from Help > Report a
// Problem, looks at what Bloom will send behind Learn More, copies it, goes back, describes the
// problem with the book included, and submits. The case then checks the new issue on Bloom's
// YouTrack (email, name, description, screenshot, the book) and the email that the reporter gets.
//
// What an online report sends, it sends only after filing a real issue on Bloom's YouTrack, so the
// test submits with Bloom offline (helpers/offlineProblemReport.ts). Bloom then builds the same
// package from the same parts (ProblemReportApi.SubmitToYouTrack: the diagnostic information, the
// screenshot and the zipped book) and offers it as a zip to email, which the test opens and checks.
// The issue on YouTrack, and the email that YouTrack sends the reporter, stay manual.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate, typeInGroup } from "../helpers/bookMaking";
import { readZip } from "../helpers/bulkBloomPub";
import { copyFromSelection } from "../helpers/clipboard";
import {
    submitReportOffline,
    withBloomOfflineForReports,
} from "../helpers/offlineProblemReport";
import {
    closeReportDialog,
    waitForReportDialogPage,
} from "../helpers/problemDialogs";
import { showReportDiagnosticInfo } from "../helpers/problemReport";
import { withRegistration, type IRegistration } from "../helpers/registration";
import { chooseReportAProblemFromHelpMenu } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "report-problem-package", languages: ["en"] },
});

// A registration that nobody makes, so finding its names in the report shows that the report took
// them from this Bloom's registration.
const kReporter: IRegistration = {
    firstName: "Packard",
    surname: "Reportwell",
    email: "packard.reportwell@example.com",
    organization: "Bloom E2E",
    usingFor: "Testing",
};

// The email typed in the dialog, which differs from the registered one so that the report shows
// which of the two it sends, and how report.txt writes it.
const kTypedEmail = "tc42.typed@example.com";
const kTypedEmailInReport = "example/com tc42/typed";

const kBookText = "TC-42 e2e: the text of the book that goes with the report";

/** The width and height that a PNG file's header gives, or undefined when it is no PNG. */
function pngSize(
    content: Buffer,
): { width: number; height: number } | undefined {
    const signature = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    if (content.length < 24 || !content.subarray(0, 8).equals(signature))
        return undefined;
    return {
        width: content.readUInt32BE(16),
        height: content.readUInt32BE(20),
    };
}

const normalized = (text: string) => text.replace(/\s+/g, " ").trim();

test("Report a Problem sends the description, reporter, screenshot and book [Test Case ID 42]", async ({
    bloomApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(300000));
    await withBloomOfflineForReports(bloomApp, async (offline) => {
        const page = offline.page;
        await test.step("make a book and type in it", async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bloom-translationGroup", "en", kBookText);
        });

        await withRegistration(page, kReporter, async () => {
            const resumeWatcher = await problemDialogWatcher.pause();
            try {
                const dialog =
                    await test.step("open Help > Report a Problem", async () => {
                        await chooseReportAProblemFromHelpMenu(page);
                        return waitForReportDialogPage(page);
                    });
                await expect(
                    dialog.getByTestId("Common.Cancel"),
                    "the dialog should offer Cancel before Learn More",
                ).toBeVisible();

                const diagnosticInfo =
                    await test.step("Learn More shows what Bloom will send, with no Cancel or Close", async () => {
                        const info = await showReportDiagnosticInfo(dialog);
                        await expect(
                            dialog.getByTestId("Common.BackButton"),
                        ).toBeVisible();
                        for (const button of ["Common.Cancel", "Common.Close"])
                            await expect(
                                dialog.getByTestId(button),
                                `the Learn More screen should have no ${button} button`,
                            ).toHaveCount(0);
                        return info;
                    });

                await test.step("select and copy the information", async () => {
                    await dialog.locator(".problem-dialog #report").click();
                    await dialog.keyboard.press("Control+A");
                    const copied = await copyFromSelection(dialog);
                    expect(
                        normalized(copied.text ?? ""),
                        "the copy should hold the information that Learn More shows",
                    ).toContain(normalized(diagnosticInfo));
                });

                await test.step("go back to the report", async () => {
                    await dialog.getByTestId("Common.BackButton").click();
                    await expect(
                        dialog
                            .locator(
                                ".problem-dialog .what_were_you_doing textarea",
                            )
                            .first(),
                    ).toBeVisible();
                    await expect(
                        dialog.locator(".problem-dialog .includeBook input"),
                        "the report should include the book, ticked",
                    ).toBeChecked();
                });

                const description = `TC-42 e2e: a report with its package ${Date.now()}`;
                const zipPath =
                    await test.step("describe the problem and submit; Bloom offers the package as a zip", () =>
                        submitReportOffline(
                            offline,
                            dialog,
                            description,
                            kTypedEmail,
                        ));

                await test.step("the package holds the report, the screenshot and the book", async () => {
                    const entries = readZip(fs.readFileSync(zipPath));
                    const names = entries.map((e) => e.name).join(", ");

                    const report = entries.find((e) => e.name === "report.txt");
                    expect(
                        report,
                        `the zip should hold report.txt; it holds ${names}`,
                    ).toBeDefined();
                    const reportText = report!.content.toString("utf8");
                    expect(
                        reportText,
                        "the report should hold the description",
                    ).toContain(description);
                    // Surname first, then the email typed in the dialog, in the form that YouTrack
                    // turns back into the address (ProblemReportApi.GetObfuscatedEmail):
                    // "<host> <user>" with every "." as "/".
                    expect(
                        reportText,
                        "the report should name the registered reporter and the email typed in the dialog",
                    ).toContain(
                        `Error Report from ${kReporter.surname}, ${kReporter.firstName} (${kTypedEmailInReport})`,
                    );

                    const screenshot = entries.find((e) =>
                        e.name.toLowerCase().endsWith(".png"),
                    );
                    expect(
                        screenshot,
                        `the zip should hold the screenshot; it holds ${names}`,
                    ).toBeDefined();
                    const size = pngSize(screenshot!.content);
                    expect(
                        size,
                        `${screenshot!.name} should be a PNG picture`,
                    ).toBeDefined();
                    expect(
                        size!.width,
                        "the screenshot should have a width",
                    ).toBeGreaterThan(100);
                    expect(
                        size!.height,
                        "the screenshot should have a height",
                    ).toBeGreaterThan(100);

                    const bookZip = entries.find((e) =>
                        e.name.endsWith(".BloomProblemBook"),
                    );
                    expect(
                        bookZip,
                        `the zip should hold the zipped book; it holds ${names}`,
                    ).toBeDefined();
                    const bookEntries = readZip(bookZip!.content);
                    const bookNames = bookEntries.map((e) => e.name);
                    // The book's folder is named after the title typed above, so the book is found
                    // by its text: an .htm in a folder of the zip.
                    const bookHtml = bookEntries.find(
                        (e) =>
                            /^[^/]+\/[^/]+\.htm$/.test(e.name) &&
                            e.content.toString("utf8").includes(kBookText),
                    );
                    expect(
                        bookHtml,
                        `the zipped book should hold the book as typed, in its folder; it holds ${bookNames.join(", ")}`,
                    ).toBeDefined();
                    // What Bloom needs to open the file as a collection (ProblemReportApi.UnpackProblemBook).
                    expect(
                        bookNames,
                        "the zipped book should hold BloomProblemBook.json",
                    ).toContain("BloomProblemBook.json");
                    expect(
                        bookNames.some(
                            (name) =>
                                name.endsWith(".bloomCollection") &&
                                !name.includes("/"),
                        ),
                        `the zipped book should hold its collection's settings; it holds ${bookNames.join(", ")}`,
                    ).toBe(true);
                });

                await test.step("close the dialog", () =>
                    closeReportDialog(page, dialog));
            } finally {
                resumeWatcher();
            }
        });
    });
});
