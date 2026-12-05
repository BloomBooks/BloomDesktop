// BLOOM_E2E_SLOW stretches the suite's deadlines for a run on a machine kept busy on purpose, so
// the UI stays drivable while Bloom's own work gets pushed around. scripts/run-under-load.mjs sets
// it; "Running on a busy machine" in ../README.md says when to use which factor.
//
// It stretches the deadlines that playwright.config.ts sets (the test's timeout, expect's, each
// action's and each navigation's), and every deadline that is written as slowed(ms). A wait that
// names its own `timeout` as a bare number keeps it. The fixtures and helpers write every deadline
// through slowed(), and `pnpm typecheck` runs scripts/checkTimeouts.mjs, which fails on a bare one
// there.

const kSlowVariable = "BLOOM_E2E_SLOW";

/**
 * The factor BLOOM_E2E_SLOW=1 means. With every core of a 12-core machine busy,
 * workspace-tabs.spec.ts took about 2.5 times as long as on the idle machine; 3 leaves some room.
 * Confined to 4 busy cores of a 32-core machine (run-under-load.mjs's default), it took 28 to 56
 * seconds, against 9 to 10 on the same 4 cores idle.
 */
const kDefaultSlowFactor = 3;

/**
 * How much longer than usual a run's waits may take: 1 when BLOOM_E2E_SLOW is unset or "0", 3 for
 * "1", and the number itself for any other number from 1 to 20. Throws on a value it cannot read,
 * so a typo fails the run instead of quietly running with the normal deadlines.
 */
function slowFactor(): number {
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
