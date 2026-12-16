// The help menu's web commands ask Bloom to open a website in the system browser, which a test
// cannot see. Under --e2e, Bloom records each such request instead of starting the browser, and a
// test reads the record over e2e/startedOutsideBloom (helpers/startedOutsideBloom.ts). This checks
// that a command chosen in the real menu reaches that record, with the address that the menu asks
// for, and that nothing else was asked to open on the way.

import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    forgetStartedOutsideBloom,
    getStartedOutsideBloom,
} from "../helpers/startedOutsideBloom";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "help-menu-web", languages: ["en"] },
});

// Each web command of the help menu with a fixed address: its localization id, its English
// label, and the address that HelpMenu.tsx asks Bloom to open.
const kWebCommands: [string, string, string][] = [
    [
        "HelpMenu.OnlineHelpMenuItem",
        "More Help (Web)",
        "https://docs.bloomlibrary.org",
    ],
    [
        "HelpMenu.ReleaseNotesWebMenuItem",
        "Release Notes (Web)",
        "https://docs.bloomlibrary.org/Release-Notes",
    ],
];

test("the help menu's web commands are recorded as addresses Bloom asked to open, without starting a browser", async ({
    page,
}) => {
    await forgetStartedOutsideBloom(page);

    for (const [key, english, address] of kWebCommands) {
        const label = await getUiString(page, key, english);
        await page.locator("#helpMenuButton").click();
        const entry = page.getByRole("menuitem", { name: label, exact: true });
        await entry.click();
        await expect(
            entry,
            `the help menu stayed open after ${english}`,
        ).toBeHidden();

        await expect
            .poll(async () => await getStartedOutsideBloom(page), {
                timeout: slowed(15000),
                message: `${english} did not ask Bloom to open ${address}`,
            })
            .toEqual([
                {
                    method: "SafeStartInFront",
                    target: address,
                    arguments: null,
                },
            ]);
        await forgetStartedOutsideBloom(page);
    }
});
