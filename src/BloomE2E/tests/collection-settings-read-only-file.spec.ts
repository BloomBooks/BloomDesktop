// BL-8532: a person whose .bloomCollection file Windows will not let Bloom write (read-only, or
// locked by another program) presses OK in Collection Settings. Bloom cannot save, and it should
// tell them why, naming the file, instead of reporting a generic error about its own API call.

import * as fs from "fs";
import * as path from "path";
import { expect, test } from "../fixtures/bloomTest";
import { openCollectionSettings } from "../helpers/collectionSettings";
import { realClick } from "../helpers/realClick";

test.use({
    collectionSpec: { name: "read-only-settings", languages: ["en"] },
});

test("OK in Collection Settings with a read-only collection file says which file Bloom could not save", async ({
    page,
    bloomApp,
}) => {
    const settingsFileName = fs
        .readdirSync(bloomApp.collectionDir)
        .find((f) => f.endsWith(".bloomCollection"));
    expect(
        settingsFileName,
        "the collection has no .bloomCollection file",
    ).toBeDefined();
    const settingsPath = path.join(bloomApp.collectionDir, settingsFileName!);

    fs.chmodSync(settingsPath, 0o444);
    try {
        await openCollectionSettings(page);
        const dialog = page
            .getByRole("dialog")
            .filter({ has: page.locator("#collectionSettingsHelpButton") });
        await realClick(dialog.getByRole("button", { name: /^OK$/i }));

        // Whatever Bloom reports should come within a few seconds of OK.
        let problems: string[] = [];
        await expect
            .poll(
                () => {
                    problems = problems.concat(bloomApp.takeNonFatalProblems());
                    return problems.length;
                },
                { message: "Bloom reported nothing after a failed save" },
            )
            .toBeGreaterThan(0);
        await page.waitForTimeout(2000);
        problems = problems.concat(bloomApp.takeNonFatalProblems());

        expect(
            problems,
            "Bloom should explain the failed save itself, not report a generic API or JavaScript error",
        ).not.toContain("Error in /bloom/api/collection/settings");
        expect(problems).not.toContain("A JavaScript error occurred");
        expect(
            problems.some((p) => p.includes(settingsFileName!)),
            `no message names ${settingsFileName}: ${JSON.stringify(problems)}`,
        ).toBe(true);
    } finally {
        fs.chmodSync(settingsPath, 0o666);
    }
});
