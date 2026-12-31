// Publish > Apps in a collection without a subscription, and after one is added. Automates the part
// of the manual test "Bloom Apps using stand-alone RAB" (Test Case ID 799) that runs on any
// machine: the Apps screen asks for a subscription until the collection has one, and then shows
// which of Prepare's five steps are already done on this computer.
//
// The case's first steps (Apps hidden until App Builder is turned on in Advanced Program Settings)
// no longer apply: App Builder stopped being experimental in 6.5 (BL-16731), so Apps is always
// offered and is gated only by the subscription tier.
//
// Which of Prepare's steps are done depends on the computer (whether Reading App Builder, its JDK
// and Android SDK are installed, whether a signing key exists), so the test checks that the
// screen shows what publish/rab/status says, and only the last step, the collection's own app
// project, has a fixed answer. The rest of the case (Prepare, Customize, Build and the app on a
// phone) installs Reading App Builder and needs a phone, and stays manual; see AUTOMATION-DEBT.md,
// "The Apps screen installs Reading App Builder before it checks anything".

import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson, getUiString } from "../helpers/api";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    getFeatureStatus,
    kProSubscriptionCode,
    openCollectionSettings,
    restartFromCollectionSettings,
    showCollectionSettingsPage,
    typeSubscriptionCode,
} from "../helpers/collectionSettings";
import { selectPublishDestination } from "../helpers/publish";
import {
    expectCoveredBySubscriptionNotice,
    expectNotCoveredBySubscriptionNotice,
    frameWithOverlayWrapper,
} from "../helpers/subscriptionFeatures";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-apps-screen",
        languages: ["fr", "en"],
    },
});

/** The subscription feature that gates the Apps screen (FeatureRegistry.cs). */
const kAppBuilder = "AppBuilder";

/**
 * What publish/rab/status says about Prepare's steps. Bloom serializes RabProjectStatus with its
 * C# property names.
 */
interface IRabStatus {
    ProjectExists: boolean;
    ActiveAction: string | null;
    PrepareSteps: { Id: string; Complete: boolean }[];
}

/** The state that the Apps screen's stepper shows for each step, by the step's id. */
async function getStepperStates(page: Page): Promise<Record<string, string>> {
    const stepper = page.getByTestId("prepare-stepper");
    await stepper.waitFor({ state: "visible", timeout: slowed(60000) });
    return stepper
        .locator('[data-testid^="prepare-step-"]')
        .evaluateAll((steps) =>
            Object.fromEntries(
                steps.map((step) => [
                    (step.getAttribute("data-testid") ?? "").replace(
                        "prepare-step-",
                        "",
                    ),
                    step.getAttribute("data-state") ?? "",
                ]),
            ),
        );
}

test("Apps asks for a subscription until the collection has one, then shows which Prepare steps are done [Test Case ID 799]", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(slowed(600000));
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");

    await test.step("Without a subscription, Apps is offered but covered by a notice", async () => {
        const status = await getFeatureStatus(page, kAppBuilder);
        expect(
            status.enabled,
            `Sanity check: Apps should need a subscription. Bloom's whole answer: ${JSON.stringify(status)}`,
        ).toBe(false);
        // THE ACTION UNDER TEST: choosing Apps, which every collection is offered.
        await selectPublishDestination(page, "Apps");
        const frame = await frameWithOverlayWrapper(page, kAppBuilder);
        await expectCoveredBySubscriptionNotice(
            frame,
            kAppBuilder,
            status.subscriptionTier,
            "The Apps screen of a collection without a subscription",
        );
    });

    let reopened = page;
    await test.step("Add a Pro subscription in Collection Settings", async () => {
        await switchTab(page, "collection");
        await openCollectionSettings(page);
        await showCollectionSettingsPage(page, "Subscription");
        await typeSubscriptionCode(page, kProSubscriptionCode);
        reopened = await restartFromCollectionSettings(bloomApp);
        expect(
            (await getFeatureStatus(reopened, kAppBuilder)).enabled,
            "The reopened collection's Pro subscription should allow Apps.",
        ).toBe(true);
    });

    await test.step("With the subscription, Apps shows which of Prepare's steps are done", async () => {
        await selectBook(reopened, bookFolder);
        await selectPublishDestination(reopened, "Apps");
        const frame = await frameWithOverlayWrapper(reopened, kAppBuilder);
        await expectNotCoveredBySubscriptionNotice(
            frame,
            kAppBuilder,
            "The Apps screen of a collection with a Pro subscription",
        );

        const status = await apiGetJson<IRabStatus>(
            reopened,
            "publish/rab/status",
        );
        expect(
            status.ActiveAction,
            "Bloom was already preparing or building an app, which nothing in this test asked for.",
        ).toBeNull();
        expect(
            status.ProjectExists,
            "The new collection already had an app project.",
        ).toBe(false);
        const expected = Object.fromEntries(
            status.PrepareSteps.map((step) => [
                step.Id,
                step.Complete ? "complete" : "pending",
            ]),
        );
        expect(
            Object.keys(expected),
            "publish/rab/status did not list Prepare's five steps.",
        ).toEqual([
            "installer-available",
            "rab-installed",
            "build-tools-installed",
            "publisher-identity-created",
            "bloom-app-data-created",
        ]);
        expect(
            expected["bloom-app-data-created"],
            "Bloom said the new collection's app project was already made.",
        ).toBe("pending");
        await expect
            .poll(() => getStepperStates(reopened), {
                timeout: slowed(30000),
                message:
                    "The Apps screen's steps do not show which of Prepare's steps Bloom says are done.",
            })
            .toEqual(expected);

        // A step is still to do, so Prepare is offered.
        const prepare = reopened.getByRole("button", {
            name: await getUiString(
                reopened,
                "PublishTab.Apps.PrepareButton",
                "Prepare",
            ),
            exact: true,
        });
        await expect(
            prepare,
            "The Apps screen did not offer Prepare, though the collection has no app project yet.",
        ).toBeEnabled({ timeout: slowed(30000) });
    });
});
