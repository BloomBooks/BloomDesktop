// The fixture fails the worker's setup when Bloom, as it starts, reports a problem that a person
// would have seen as a dialog (failOnStartupWouldBeDialogProblems; BL-17392).
// BLOOM_E2E_REPORT_STARTUP_PROBLEM=1 makes Bloom report one (Program.ReportStartupProblemIfAnE2eTestAsked).

import { test } from "../fixtures/bloomTest";

// What Bloom reports when BLOOM_E2E_REPORT_STARTUP_PROBLEM is 1 (Program.cs).
const kStartupProblemMessage = "Test of a problem reported while Bloom starts.";

test.use({
    collectionSpec: { name: "would-be-dialog-startup", languages: ["en"] },
    bloomEnvironment: { BLOOM_E2E_REPORT_STARTUP_PROBLEM: "1" },
});

// test.fail() below accepts any failure, so this makes the test fail outright unless the failure is
// the fixture's startup check naming Bloom's problem.
// eslint-disable-next-line no-empty-pattern
test.afterEach(({}, testInfo) => {
    const errors = testInfo.errors.map((e) => e.message ?? "").join("\n");
    if (
        !errors.includes("While Bloom started") ||
        !errors.includes(kStartupProblemMessage)
    )
        testInfo.expectedStatus = "passed";
});

test.fail(
    "a would-be dialog reported while Bloom starts fails the worker's setup",
    async ({ bloomApp }) => {
        throw new Error(
            `The bloomApp fixture started Bloom (pid ${bloomApp.bloomPid}) without failing on the problem Bloom reported as it started.`,
        );
    },
);
