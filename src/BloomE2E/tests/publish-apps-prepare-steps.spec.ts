// Publish > Apps shows the five steps of Prepare, checked as Bloom finds them on this computer and in
// this collection, and keeps the later buttons off until Prepare is done. Automates the part of
// "Basic Install of RAB for Bloom" (Test Case ID 831) that runs on any machine.
//
// The manual case starts from a computer with no Reading App Builder, runs Prepare (which downloads
// and runs its installer, then installs a JDK and the Android SDK), builds an app and puts it on a
// phone. A test must not run an installer, and the build needs what Prepare installs, so those
// steps stay manual. What the test checks instead does not depend on what this computer has:
//
// - The first three steps (the installer, Reading App Builder, its build tools) belong to the
//   computer: a second collection shows them as the first one did. This is the case's last part,
//   where a second collection's Prepare has only steps 4 and 5 to do.
// - The last two are done only when the collection's own records say so, so a new collection has
//   neither. The keystore that signs the app is one file that every collection on the computer
//   shares, but step 4 is done only when the collection's Prepare state (in "Bloom App Data")
//   names it with its passwords (RabProjectService.HasSigningKey). Step 5 is the collection's own
//   Reading App Builder project there.
// - Each step's check mark is what Bloom's status says, whatever this computer has.
// - Until every step is done, Prepare is offered and Choose Books, Customize and Build are not.
//
// The case's first steps enable App Builder in Advanced Program Settings. App Builder is no longer
// a setting there (BL-16731): the subscription tier alone decides, and
// basic-plan-feature-tiers.spec.ts checks that a Basic collection gets the subscription notice on
// the Apps screen. This test uses a Pro collection, which may make apps.

import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson, getUiString } from "../helpers/api";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    makeAnotherCollection,
    openOtherCollection,
} from "../helpers/collection";
import { kProSubscriptionCode } from "../helpers/collectionSettings";
import {
    publishDestinationTab,
    selectPublishDestination,
} from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollection = {
    languages: ["fr", "en"],
    subscriptionCode: kProSubscriptionCode,
};

test.use({
    collectionSpec: { name: "apps-prepare-first", ...kCollection },
});

/** Prepare's steps in the order the Apps screen shows them (RabProjectService.GetPrepareSteps). */
const kPrepareStepIds = [
    "installer-available",
    "rab-installed",
    "build-tools-installed",
    "publisher-identity-created",
    "bloom-app-data-created",
];
/** The steps that belong to the computer, and so are the same in every collection. */
const kComputerSteps = kPrepareStepIds.slice(0, 3);
/**
 * The steps that Bloom judges from the collection's own records: whether its Prepare state names the
 * signing key (a keystore file that the computer's collections share), and its app project.
 */
const kCollectionSteps = kPrepareStepIds.slice(3);

/** What publish/rab/status says, with its C# property names. */
interface IRabStatus {
    ActiveAction: string | null;
    ProjectExists: boolean;
    PrepareSteps: { Id: string; Complete: boolean }[];
}

/** Whether each step of Prepare is done, by its id, as Bloom's status says. */
type StepsDone = Record<string, boolean>;

function stepsDone(status: IRabStatus): StepsDone {
    return Object.fromEntries(
        status.PrepareSteps.map((step) => [step.Id, step.Complete]),
    );
}

/**
 * Make a book in the collection Bloom has open and show the Apps screen for it, once Bloom says it
 * is not running a Prepare or Build. Returns Bloom's status of the Apps screen.
 */
async function showAppsScreen(page: Page): Promise<IRabStatus> {
    await makeBookFromTemplate(page, "Basic Book");
    await switchTab(page, "publish");
    await expect(
        publishDestinationTab(page, "Apps"),
        "The Publish tab of a Pro collection does not offer Apps.",
    ).toBeVisible({ timeout: slowed(30000) });
    await selectPublishDestination(page, "Apps");
    await expect(
        page.getByTestId("prepare-stepper"),
        "The Apps screen showed no Prepare steps.",
    ).toBeVisible({ timeout: slowed(60000) });
    let status: IRabStatus | undefined;
    await expect
        .poll(
            async () => {
                status = await apiGetJson<IRabStatus>(
                    page,
                    "publish/rab/status",
                );
                return status.ActiveAction ?? null;
            },
            {
                timeout: slowed(30000),
                message: "Bloom said that an Apps action was running.",
            },
        )
        .toBeNull();
    return status!;
}

/**
 * Fail unless the Apps screen shows Prepare's five steps in order, each checked exactly when
 * Bloom's status says it is done.
 */
async function expectStepperShows(
    page: Page,
    done: StepsDone,
    collection: string,
): Promise<void> {
    const shown = page
        .getByTestId("prepare-stepper")
        .locator('[data-testid^="prepare-step-"]');
    await expect(
        shown,
        `The Apps screen of ${collection} does not show Prepare's five steps in order.`,
    ).toHaveCount(kPrepareStepIds.length);
    expect(
        await shown.evaluateAll((steps) =>
            steps.map((s) => s.getAttribute("data-testid")),
        ),
        `The Apps screen of ${collection} shows Prepare's steps in another order.`,
    ).toEqual(kPrepareStepIds.map((id) => `prepare-step-${id}`));
    for (const id of kPrepareStepIds) {
        await expect(
            page.getByTestId(`prepare-step-${id}`),
            `In ${collection}, the step "${id}" should show as ${done[id] ? "done" : "not done"}, as Bloom's status says.`,
        ).toHaveAttribute("data-state", done[id] ? "complete" : "pending");
    }
}

/**
 * Fail unless Prepare is offered and Choose Books, Customize and Build are not, as for a collection
 * whose Prepare is not done.
 */
async function expectOnlyPrepareOffered(
    page: Page,
    collection: string,
): Promise<void> {
    const button = async (key: string, english: string) =>
        page.getByRole("button", {
            name: await getUiString(page, key, english),
            exact: true,
        });
    await expect(
        await button("PublishTab.Apps.PrepareButton", "Prepare"),
        `In ${collection}, whose Prepare is not done, Prepare should be offered.`,
    ).toBeEnabled({ timeout: slowed(30000) });
    for (const [key, english] of [
        ["PublishTab.Apps.ChooseBooks", "Choose Books..."],
        ["PublishTab.Apps.CustomizeButton", "Customize..."],
        ["PublishTab.Apps.Build", "Build"],
    ]) {
        await expect(
            await button(key, english),
            `In ${collection}, "${english}" should wait until Prepare is done.`,
        ).toBeDisabled();
    }
}

test("Publish > Apps shows which Prepare steps this computer and this collection have done [Test Case ID 831]", async ({
    bloomApp,
    step,
}) => {
    // Bloom closes its whole workspace and builds it again on the second collection.
    test.setTimeout(slowed(300000));

    let firstDone: StepsDone = {};

    await step(
        "In a new collection, the Apps screen shows Prepare's steps as Bloom finds them",
        async () => {
            const status = await showAppsScreen(bloomApp.page);
            firstDone = stepsDone(status);
            expect(
                Object.keys(firstDone).sort(),
                "Bloom's status names other Prepare steps than the five the screen should show.",
            ).toEqual([...kPrepareStepIds].sort());
            expect(
                status.ProjectExists,
                "A new collection already had a Reading App Builder project.",
            ).toBe(false);
            for (const id of kCollectionSteps) {
                expect(
                    firstDone[id],
                    `In a new collection, the step "${id}" should not be done: it belongs to the collection.`,
                ).toBe(false);
            }
            await expectStepperShows(
                bloomApp.page,
                firstDone,
                "the first collection",
            );
            await expectOnlyPrepareOffered(
                bloomApp.page,
                "the first collection",
            );
        },
    );

    await step(
        "A second collection shows the computer's steps as the first did, and its own steps not done",
        async () => {
            const secondDir = makeAnotherCollection(bloomApp, {
                name: "apps-prepare-second",
                ...kCollection,
            });
            const page = await openOtherCollection(bloomApp, secondDir);
            const secondDone = stepsDone(await showAppsScreen(page));
            for (const id of kComputerSteps) {
                expect(
                    secondDone[id],
                    `The step "${id}" belongs to the computer, so the second collection should show it as the first did.`,
                ).toBe(firstDone[id]);
            }
            for (const id of kCollectionSteps) {
                expect(
                    secondDone[id],
                    `In the second collection, the step "${id}" should not be done: it belongs to the collection.`,
                ).toBe(false);
            }
            await expectStepperShows(page, secondDone, "the second collection");
            await expectOnlyPrepareOffered(page, "the second collection");
        },
    );
});
