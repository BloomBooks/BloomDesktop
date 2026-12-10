#!/usr/bin/env node

const { spawnSync } = require("child_process");
const path = require("path");

const suiteName = process.argv[2];
const passthroughArgs = process.argv.slice(3);

const suiteCommands = {
    // This suite builds its own pages from the compiled book CSS, so it does
    // not need a running Bloom. The canvas suite runs in src/BloomE2E.
    "inline-images": [
        "test",
        "--config",
        "./bookEdit/inline-images-e2e/playwright.config.ts",
        "--reporter=line",
    ],
};

const printUsage = () => {
    const suites = Object.keys(suiteCommands).join(", ");
    console.error(`Usage: pnpm e2e <suite> [playwright args]`);
    console.error(`Available suites: ${suites}`);
};

const run = async () => {
    if (!suiteName || !suiteCommands[suiteName]) {
        printUsage();
        process.exit(1);
    }

    const playwrightPackageJsonPath = require.resolve(
        "playwright/package.json",
    );
    const playwrightCliPath = path.join(
        path.dirname(playwrightPackageJsonPath),
        "cli.js",
    );

    const playwrightArgs = [...suiteCommands[suiteName], ...passthroughArgs];

    const result = spawnSync(
        process.execPath,
        [playwrightCliPath, ...playwrightArgs],
        {
            stdio: "inherit",
        },
    );

    if (result.error) {
        console.error(result.error.message);
        process.exit(1);
    }

    if (typeof result.status === "number") {
        process.exit(result.status);
    }

    process.exit(1);
};

void run();
