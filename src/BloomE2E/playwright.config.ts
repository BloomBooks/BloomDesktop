import { defineConfig } from "@playwright/test";
import { kInstalledExeVariable } from "./fixtures/installedExe";
import { slowed } from "./fixtures/slowMode";

// Timeouts here are generous on purpose. Every number below is set by how long real things take,
// not by taste:
//
//  - Launching Bloom.exe and waiting for its server takes tens of seconds, and the WebView2 shell
//    takes tens more to mount. That happens once per worker, inside the fixture, so it counts
//    against the first test's timeout unless the timeout is large.
//  - Switching a workspace tab reloads a whole webview, which on a loaded machine is slow enough
//    that a 30-second wait has been a source of spurious failures elsewhere in this repo.
//
// A test that takes longer than these numbers is stuck, not slow. BLOOM_E2E_SLOW multiplies all of
// them, for a run on a machine kept busy on purpose (fixtures/slowMode.ts).
export default defineConfig({
    testDir: "./tests",

    // A *.manual.ts file is a test that needs a person (to press real keys, say), so it can never
    // pass unattended. It is collected only when PLAYWRIGHT_INCLUDE_MANUAL is set, as in the
    // component tester, so a normal run, and the nightly report, never counts it as skipped.
    //
    // A *.installed.ts file is a test of an installed Bloom, such as one that updates itself. When
    // BLOOM_E2E_INSTALLED_EXE names an installed Bloom, the run collects those files and no others,
    // because helpers that the other tests use look for a process named Bloom.exe and for its log
    // in SIL\Bloom, and an installed alpha has neither.
    testMatch: testFiles(),

    // One Bloom at a time. Several Bloom instances would race for the candidate HTTP ports and for
    // the settings each one writes, and the machine cannot usefully run two WebView2 shells at
    // once anyway.
    workers: 1,
    fullyParallel: false,

    // A local run never retries: a retry relaunches Bloom and hides exactly the flakiness we want
    // to see, so a developer's run and preflight see every failure. Only the nightly retries, once,
    // with --retries=1 on its command line (.github/workflows/nightly.yml), so that the night is red
    // only for a test that fails both times; its report lists every test that passed only on its
    // retry, and each one gets a "Nightly Failure" card like a failure. If a test is unreliable,
    // fix the test or file automation debt.
    retries: 0,

    // Per test. The first test in a file also pays for launching Bloom.
    //
    // CI runs also limit a whole run with --global-timeout (nightly.yml and bot-verify.yml).
    timeout: slowed(180000),

    expect: {
        // expect.poll / toPass loops that wait on Bloom's own state.
        timeout: slowed(30000),
    },

    use: {
        // The first navigation after launch regularly exceeds Playwright's 30s default.
        navigationTimeout: slowed(120000),
        actionTimeout: slowed(30000),
        // We attach to Bloom's embedded WebView2, so nothing here launches a browser; these two
        // are for the tracing/screenshot machinery only.
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
    },

    // The slow-steps reporter is on in every run, CI included: it prints one short list at the
    // end and nothing at all when no step was slow, and a step that has started taking seconds is
    // exactly the thing that otherwise goes unnoticed while the test still passes.
    reporter: process.env.CI
        ? [["list"], ["html", { open: "never" }], ["./reporters/slowSteps.ts"]]
        : [["list"], ["./reporters/slowSteps.ts"]],

    // Fail a CI run that was pushed with a stray test.only.
    forbidOnly: !!process.env.CI,

    // Writes api-timeline.txt beside each failed test's trace.zip: the Bloom API calls that the
    // trace recorded, in the order they started.
    globalTeardown: "./fixtures/apiTimelineTeardown.ts",
});

/** The files that hold this run's tests; the comments at testMatch say why. */
function testFiles(): string[] {
    if (process.env[kInstalledExeVariable]) return ["**/*.installed.ts"];
    if (process.env.PLAYWRIGHT_INCLUDE_MANUAL === "1")
        return ["**/*.spec.ts", "**/*.manual.ts"];
    return ["**/*.spec.ts"];
}
