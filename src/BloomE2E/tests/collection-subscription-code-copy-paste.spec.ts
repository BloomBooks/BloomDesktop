// Journey test: the Copy and Paste buttons beside the Subscription Code box on the Subscription
// page of the Collection Settings dialog. In a collection that Bloom opened on a saved enterprise
// code, Copy puts that code on the clipboard, and Paste puts a code from the clipboard back into
// the box, without the spaces and line break that copying from an email brings along, and the page
// then shows the code's tier. Bloom 5.0 crashed on that Copy and ignored that Paste (BL-9793).

import { expect, test } from "../fixtures/bloomTest";
import { copyToClipboard, getClipboard } from "../helpers/clipboard";
import {
    cancelCollectionSettings,
    clickSubscriptionCodeButton,
    getSubscriptionPage,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    showCollectionSettingsPage,
    typeSubscriptionCode,
} from "../helpers/collectionSettings";
import { setUiStateViaApi } from "../helpers/uiLanguage";

// BL-9793 crashed only once Bloom had restarted on a saved code, so the collection starts on one.
test.use({
    collectionSpec: {
        name: "subscription-code-copy-paste",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test("the Subscription page's Copy and Paste buttons copy and paste an enterprise code [Test Case ID 124]", async ({
    bloomApp,
    step,
}) => {
    // The page's tab and tier are found by their English names, and a fresh Bloom's UI language
    // follows the operating system's. Changing it reopens the project, which replaces the shell
    // page, so the page is read from bloomApp afterwards.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Subscription");
    await expect
        .poll(() => getSubscriptionPage(page), {
            message:
                "Sanity check: the page should show the collection's saved code and its tier",
        })
        .toEqual({
            code: kEnterpriseSubscriptionCode,
            tier: "Enterprise",
            communityInvitation: false,
        });

    await step("Copy puts the saved code on the clipboard", async () => {
        await copyToClipboard(page, { text: "something else" });

        await clickSubscriptionCodeButton(page, "Copy");

        await expect
            .poll(async () => (await getClipboard(page)).text, {
                message: "Copy should have put the box's code on the clipboard",
            })
            .toBe(kEnterpriseSubscriptionCode);
    });

    await step(
        "Paste puts a code from the clipboard into the box, trimmed",
        async () => {
            await typeSubscriptionCode(page, "");
            // The page keeps describing the old code until Bloom answers about the new one.
            await expect
                .poll(async () => (await getSubscriptionPage(page)).tier, {
                    message:
                        "Sanity check: with the box empty, the page should show no tier",
                })
                .toBeUndefined();
            // As a code copied out of an email arrives: with spaces around it and a line break.
            await copyToClipboard(page, {
                text: `  ${kEnterpriseSubscriptionCode}\r\n`,
            });

            await clickSubscriptionCodeButton(page, "Paste");

            await expect
                .poll(() => getSubscriptionPage(page), {
                    message:
                        "Paste should have put the trimmed code in the box, and the page should show its tier",
                })
                .toEqual({
                    code: kEnterpriseSubscriptionCode,
                    tier: "Enterprise",
                    communityInvitation: false,
                });
        },
    );

    await cancelCollectionSettings(page);
});
