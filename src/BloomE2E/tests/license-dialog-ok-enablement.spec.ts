// The Copyright and License dialog's OK button is enabled only while the fields it needs are filled
// in. Automates the manual test "License Dialog OK Enablement" (Test Case ID 650): "License Dialog:
// OK only enabled when minimum License dialog fields filled."
//
// What the dialog needs, as CopyrightPanel.tsx and LicensePanel.tsx check it: a copyright year of
// four digits, a copyright holder that is more than spaces, and, when the license is "Other", a
// license statement that is more than spaces. Every other license needs nothing typed. The test
// takes each of those away in turn, checks that OK goes disabled, puts it back, and checks that OK
// is enabled again, so a dialog whose OK is stuck either way fails.
//
// The test closes the dialog with Cancel: what OK saves is tested by the copyright cases.

import { expect, test } from "../fixtures/bloomTest";
import type { Locator, Page } from "@playwright/test";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { copyrightAndLicenseDialog } from "../helpers/copyrightAndLicense";
import {
    goToCreditsPage,
    openCopyrightDialogFromCreditsPage,
} from "../helpers/creditsPage";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "license-dialog-ok-enablement", languages: ["en"] },
});

const HOLDER = "Heron Creek Storytellers";
const YEAR = "2024";
const CUSTOM_LICENSE = "May be copied freely by the schools of Heron Creek";

// The License tab's words for a book, as LicensePanel.tsx has them.
const kCreativeCommons = "Everyone is allowed to:";
const kOther = "Other";

function dialog(page: Page): Locator {
    return copyrightAndLicenseDialog(page);
}

function okButton(page: Page): Locator {
    return dialog(page).getByRole("button", { name: "OK", exact: true });
}

function yearField(page: Page): Locator {
    return dialog(page).getByLabel("Copyright Year");
}

function holderField(page: Page): Locator {
    return dialog(page).getByLabel("Copyright Holder");
}

function licenseRadio(page: Page, name: string): Locator {
    return dialog(page).getByRole("radio", { name, exact: true });
}

/** The "Other" license's statement box, which has no label of its own, only the advice above it. */
function customLicenseField(page: Page): Locator {
    return dialog(page)
        .locator("div")
        .filter({ hasText: /^Avoid writing a custom license/ })
        .filter({ has: page.getByRole("textbox") })
        .first()
        .getByRole("textbox");
}

/** Type `value` into `field`, replacing what it held, and wait until it holds it. */
async function setField(field: Locator, value: string): Promise<void> {
    await field.fill(value);
    await expect(field).toHaveValue(value);
}

async function expectOk(
    page: Page,
    enabled: boolean,
    message: string,
): Promise<void> {
    if (enabled) await expect(okButton(page), message).toBeEnabled();
    else await expect(okButton(page), message).toBeDisabled();
}

test("the Copyright and License dialog enables OK only while its required fields are filled [Test Case ID 650]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    // The dialog's fields and license choices are found by their English wording, and a freshly
    // launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    await makeBookFromTemplate(page, "Basic Book");
    await goToCreditsPage(page);
    await openCopyrightDialogFromCreditsPage(page);

    await step(
        "Open the dialog on a new book, which has no copyright holder",
        async () => {
            await expect(
                holderField(page),
                "A new Basic Book already has a copyright holder, so the dialog cannot show OK disabled for want of one",
            ).toHaveValue("");
            await expectOk(
                page,
                false,
                "OK is enabled on a new book that has no copyright holder",
            );
        },
    );

    await step("Type a copyright year and holder", async () => {
        await setField(yearField(page), YEAR);
        await setField(holderField(page), HOLDER);
        await expectOk(
            page,
            true,
            "OK stays disabled with a four-digit year, a copyright holder and the default license",
        );
    });

    await step(
        "Make the copyright holder only spaces, then put it back",
        async () => {
            await setField(holderField(page), "   ");
            await expectOk(
                page,
                false,
                "OK is enabled with a copyright holder of only spaces",
            );
            await setField(holderField(page), HOLDER);
            await expectOk(
                page,
                true,
                "OK did not come back on when the copyright holder was filled in again",
            );
        },
    );

    await step("Empty the copyright holder, then put it back", async () => {
        await setField(holderField(page), "");
        await expectOk(page, false, "OK is enabled with no copyright holder");
        await setField(holderField(page), HOLDER);
        await expectOk(
            page,
            true,
            "OK did not come back on when the copyright holder was filled in again",
        );
    });

    await step("Empty the copyright year, then put it back", async () => {
        await setField(yearField(page), "");
        await expectOk(page, false, "OK is enabled with no copyright year");
        await setField(yearField(page), YEAR);
        await expectOk(
            page,
            true,
            "OK did not come back on when the copyright year was filled in again",
        );
    });

    await step(
        "Give a copyright year of two digits, then of five, then of four",
        async () => {
            await setField(yearField(page), "24");
            await expectOk(
                page,
                false,
                "OK is enabled with a copyright year of two digits",
            );
            await setField(yearField(page), "20245");
            await expectOk(
                page,
                false,
                "OK is enabled with a copyright year of five digits",
            );
            await setField(yearField(page), YEAR);
            await expectOk(
                page,
                true,
                "OK did not come back on when the copyright year had four digits again",
            );
        },
    );

    await step(
        'Choose the "Other" license, with no license statement',
        async () => {
            await dialog(page)
                .getByRole("tab", { name: /license/i })
                .click();
            await licenseRadio(page, kOther).check();
            await expect(licenseRadio(page, kOther)).toBeChecked();
            await expect(customLicenseField(page)).toHaveValue("");
            await expectOk(
                page,
                false,
                'OK is enabled with the "Other" license and no license statement',
            );
        },
    );

    await step(
        "Type a license statement, then make it only spaces",
        async () => {
            await setField(customLicenseField(page), CUSTOM_LICENSE);
            await expectOk(
                page,
                true,
                'OK stays disabled with the "Other" license and a license statement',
            );
            await setField(customLicenseField(page), "   ");
            await expectOk(
                page,
                false,
                'OK is enabled with the "Other" license and a license statement of only spaces',
            );
        },
    );

    await step(
        "Choose a Creative Commons license, which needs nothing typed",
        async () => {
            await licenseRadio(page, kCreativeCommons).check();
            await expect(licenseRadio(page, kCreativeCommons)).toBeChecked();
            await expectOk(
                page,
                true,
                "OK stays disabled after choosing a Creative Commons license in place of an empty custom one",
            );
        },
    );

    await step(
        "Empty the copyright holder while on the License tab",
        async () => {
            // The copyright fields live on the other tab; whether OK may be clicked does not depend on
            // which tab is showing.
            await dialog(page)
                .getByRole("tab", { name: /copyright/i })
                .click();
            await setField(holderField(page), "");
            await dialog(page)
                .getByRole("tab", { name: /license/i })
                .click();
            await expect(licenseRadio(page, kCreativeCommons)).toBeChecked();
            await expectOk(
                page,
                false,
                "OK is enabled on the License tab while the Copyright tab has no copyright holder",
            );
        },
    );

    await dialog(page)
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
    await expect(dialog(page)).toHaveCount(0, { timeout: slowed(30000) });
});
