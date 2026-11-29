// Run the suite on a machine that is busy, the way the nightly CI runner is.
//
// A race that the runner loses every few nights and a developer's machine never loses is a race
// about contention: Bloom's own async work (a save, a thumbnail, a page load) gets pushed back
// behind something else. Throttling the renderer does not reproduce that. It slows the controls the
// test drives as much as the work under test, so the test dies at a disabled button long before
// the step that races. scripts/run-under-load.mjs instead keeps every core busy with other work
// while the test runs at normal speed, and sets BLOOM_E2E_SLOW so that the waits in
// playwright.config.ts stretch to match: the UI stays drivable and the app's own work moves around.
//
// The variable only stretches the deadlines that playwright.config.ts sets (the test's timeout,
// expect's, each action's and each navigation's). A wait that names its own `timeout` keeps it;
// use slowed() for a new one that should stretch too.

export const kSlowVariable = "BLOOM_E2E_SLOW";

/**
 * The factor BLOOM_E2E_SLOW=1 means. With every core of a 12-core machine busy,
 * workspace-tabs.spec.ts took about 2.5 times as long as on the idle machine; 3 leaves some room.
 */
const kDefaultSlowFactor = 3;

/**
 * How much longer than usual a run's waits may take: 1 when BLOOM_E2E_SLOW is unset or "0", 3 for
 * "1", and the number itself for any other number from 1 to 20. Throws on a value it cannot read,
 * so a typo fails the run instead of quietly running with the normal deadlines.
 */
export function slowFactor(): number {
    const value = process.env[kSlowVariable]?.trim();
    if (!value || value === "0") return 1;
    if (value === "1") return kDefaultSlowFactor;
    const factor = Number(value);
    if (Number.isFinite(factor) && factor >= 1 && factor <= 20) return factor;
    throw new Error(
        `${kSlowVariable} must be 0, 1 or a factor from 1 to 20 to multiply the suite's ` +
            `timeouts by. It is "${process.env[kSlowVariable]}".`,
    );
}

/** A timeout of `ms` stretched by the factor BLOOM_E2E_SLOW asks for. */
export function slowed(ms: number): number {
    return Math.round(ms * slowFactor());
}
