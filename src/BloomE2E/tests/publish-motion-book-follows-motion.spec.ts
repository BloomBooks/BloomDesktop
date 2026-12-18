// The Motion Book row of Publish: BloomPUB follows the book's motion. Once motion is turned off on
// the only page that had it, the row must be off and greyed out, and the BloomPUB must not be made
// as a Motion Book, even though the row was ticked while the page had motion.
//
// Automates the manual test "Avoid BL-7680 Motion Issue" (Test Case ID 553), which follows the
// steps of BL-7680: a basic portrait book, a page with a picture and motion, Motion Book ticked on
// the BloomPUB screen, motion turned off on the page, and back to the BloomPUB screen, where the
// row stayed ticked but greyed out, so it could not be cleared, and the book was still published
// as a Motion Book (BL-7680 names what that did: Bloom Library showed it in landscape, and Bloom
// Reader reported it as a motion book).
//
// "Published as a Motion Book" is read from the BloomPUB's own files, staged as PREVIEW stages
// them: the body attributes that make Bloom Reader and bloom-player play it as a Motion Book in
// landscape (Book.SetMotionAttributesOnBody), and the "motion" feature in its meta.json.
//
// Motion is on for a page as soon as the Motion tool is open on it and the page has a picture:
// the tool then saves its start rectangle (data-initialrect on the page's bloom-canvas), which is
// what Bloom counts as motion (HtmlDom.HasMotionPages).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson, getUiString } from "../helpers/api";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile, makeJpegFile } from "../helpers/images";
import { selectPublishDestination, stageBloomPub } from "../helpers/publish";
import { enableToolForBook, expandTool } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-motion-book-follows-motion",
        languages: ["en"],
        // The Motion tool and the Motion Book feature need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The Motion tool's "Enable motion on this page" check box. */
const kMotionCheckbox =
    ".ui-motionBody .enable-checkbox input[type='checkbox']";

/** The Motion Book row of a Publish screen's Features list, as a person sees it. */
interface IMotionBookRow {
    checked: boolean;
    enabled: boolean;
}

/**
 * The Motion Book check box of the Publish screen showing. Found by what Bloom calls it in the UI
 * language: a test Bloom starts in the Windows UI language.
 */
async function motionBookCheckbox(page: Page) {
    const label = await getUiString(
        page,
        "PublishTab.Android.MotionBookMode",
        "Motion Book",
    );
    return page.getByRole("checkbox", { name: label, exact: true });
}

async function getMotionBookRow(page: Page): Promise<IMotionBookRow> {
    const box = await motionBookCheckbox(page);
    await box.waitFor({ state: "attached", timeout: slowed(30000) });
    return { checked: await box.isChecked(), enabled: await box.isEnabled() };
}

/**
 * Wait until the Motion Book row is as expected. The row is filled in from requests the screen
 * makes after it shows (whether the book has motion, the saved setting), so reading it once races
 * them.
 */
async function expectMotionBookRow(
    page: Page,
    expected: IMotionBookRow,
    message: string,
): Promise<void> {
    await expect
        .poll(() => getMotionBookRow(page), { timeout: slowed(30000), message })
        .toEqual(expected);
}

/** What Bloom told the BloomPUB screen as it loaded, which the Motion Book row is drawn from. */
interface IMotionBookAnswers {
    /** publish/canHaveMotionMode: whether the book has a page with motion. */
    bookHasMotion: boolean;
    /** publish/motionBookMode: whether the book is to be published as a Motion Book. */
    motionBookMode: boolean;
    /** features/status for motion: whether the subscription allows it. */
    motionAllowed: boolean;
}

/**
 * Open Publish: BloomPUB and wait until the Motion Book row has been drawn from Bloom's answers.
 *
 * Before those answers come, the row is drawn from its defaults, which are off and greyed out
 * (PublishFeaturesGroup.tsx, ApiCheckbox.tsx): the same row the test expects once motion is gone,
 * and an unticked row that a click would tick rather than clear. So the row cannot be read until
 * the screen has had the answers to the three requests that the row is drawn from, and has drawn
 * them. Each request is waited for by its answer, not by a guess at how long it takes.
 */
async function openBloomPubScreen(page: Page): Promise<IMotionBookAnswers> {
    const answerTo = (endpoint: string) =>
        page.waitForResponse(
            (response) =>
                response.request().method() === "GET" &&
                response.url().includes(endpoint),
            { timeout: slowed(60000) },
        );
    const answers = Promise.all([
        answerTo("publish/canHaveMotionMode"),
        answerTo("publish/motionBookMode"),
        answerTo("features/status?featureName=motion&"),
    ]);
    await selectPublishDestination(page, "BloomPUB");
    const [hasMotion, mode, statusAnswer] = await answers;
    // Anything but a plain true or false is a failure, not a false: an answer that the screen
    // could not use would leave the row at its off and greyed out defaults too.
    const asBoolean = (what: string, value: unknown): boolean => {
        if (typeof value !== "boolean")
            throw new Error(
                `Bloom answered ${what} with ${JSON.stringify(value)}, not true or false.`,
            );
        return value;
    };
    const parse = async (what: string, response: Response) => {
        const text = await response.text();
        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw new Error(`Bloom answered ${what} with "${text}", not JSON.`);
        }
    };
    const status = await parse("features/status for motion", statusAnswer);
    const result = {
        bookHasMotion: asBoolean(
            "publish/canHaveMotionMode",
            await parse("publish/canHaveMotionMode", hasMotion),
        ),
        motionBookMode: asBoolean(
            "publish/motionBookMode",
            await parse("publish/motionBookMode", mode),
        ),
        motionAllowed: asBoolean(
            "features/status for motion (its enabled field)",
            (status as { enabled?: unknown } | null)?.enabled,
        ),
    };
    // The screen sets its state as each answer comes; two animation frames later React has drawn
    // it.
    await page.evaluate(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                ),
            ),
    );
    return result;
}

/** What a staged BloomPUB says about being a Motion Book. */
interface IStagedMotion {
    /** The body's motion attributes (data-bfautoadvance, data-bfplayanimations, ...), by name. */
    bodyFeatures: string[];
    /** Whether meta.json lists "motion" among the book's features. */
    motionFeature: boolean;
}

/** Stage the BloomPUB as PREVIEW does and read whether it is made as a Motion Book. */
async function stageAndReadMotion(page: Page): Promise<IStagedMotion> {
    const staged = await stageBloomPub(page);
    const htm = fs.readdirSync(staged).filter((f) => f.endsWith(".htm"));
    expect(
        htm,
        `Sanity check: the staged BloomPUB in ${staged} should have one book file.`,
    ).toHaveLength(1);
    const html = fs.readFileSync(Path.join(staged, htm[0]), "utf8");
    const bodyFeatures = await page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return dom.body
            .getAttributeNames()
            .filter((name) =>
                [
                    "data-bfautoadvance",
                    "data-bfcanrotate",
                    "data-bfplayanimations",
                    "data-bfplaymusic",
                    "data-bfplaynarration",
                    "data-bffullscreenpicture",
                ].includes(name),
            )
            .sort();
    }, html);
    const metaFile = Path.join(staged, "meta.json");
    expect(
        fs.existsSync(metaFile),
        `Sanity check: the staged BloomPUB in ${staged} should have a meta.json.`,
    ).toBe(true);
    const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as {
        features?: string[];
    };
    return {
        bodyFeatures,
        motionFeature: (meta.features ?? []).includes("motion"),
    };
}

test("the Motion Book row goes off when the book's only motion is turned off [Test Case ID 553]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    const page = bloomApp.page;
    const picturePath = testInfo.outputPath("tc553-picture.jpg");

    const pageId = await step(
        "Make a portrait book with a page that has a picture and motion",
        async () => {
            // Basic Book is A5 portrait, the orientation BL-7680's steps choose.
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await makeJpegFile(page, picturePath, 800, 600);
            await enableToolForBook(page, folder, "motion");
            const id = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, id);
            await chooseImageFile(page, picturePath);
            const tool = await expandTool(page, "motion", kMotionCheckbox);
            await expect(
                tool.locator(kMotionCheckbox),
                'The Motion tool should have "Enable motion on this page" checked for a page with a picture.',
            ).toBeChecked();
            await expect(
                editablePageFrame(page).locator(".bloom-canvas").first(),
                "The Motion tool should give the picture a start rectangle.",
            ).toHaveAttribute("data-initialrect", /\S/, {
                timeout: slowed(30000),
            });
            return id;
        },
    );
    if (!pageId) throw new Error("The book with motion was never made.");

    await step("On Publish: BloomPUB, tick Motion Book", async () => {
        const answers = await openBloomPubScreen(page);
        expect(
            {
                bookHasMotion: answers.bookHasMotion,
                allowed: answers.motionAllowed,
            },
            "Sanity check: Bloom should tell the screen that the book has motion, and that the subscription allows it.",
        ).toEqual({ bookHasMotion: true, allowed: true });
        // A new book publishes as a Motion Book by default, so the row may be ticked already.
        await expectMotionBookRow(
            page,
            { checked: answers.motionBookMode, enabled: true },
            "With a page that has motion, the Motion Book row should be enabled, and show Bloom's saved setting.",
        );
        const box = await motionBookCheckbox(page);
        if (!answers.motionBookMode) await box.click();
        await expectMotionBookRow(
            page,
            { checked: true, enabled: true },
            "Motion Book should be ticked and enabled.",
        );
        await expect
            .poll(() => apiGetJson<boolean>(page, "publish/motionBookMode"), {
                timeout: slowed(30000),
                message: "Bloom should have saved Motion Book as ticked.",
            })
            .toBe(true);
    });

    await step(
        "Sanity check: the BloomPUB is made as a Motion Book now",
        async () => {
            const staged = await stageAndReadMotion(page);
            expect(
                staged.motionFeature,
                "With motion on a page and Motion Book ticked, the BloomPUB's meta.json should list the motion feature.",
            ).toBe(true);
            expect(
                staged.bodyFeatures,
                "With motion on a page and Motion Book ticked, the BloomPUB should tell Bloom Reader to play it as a Motion Book.",
            ).toContain("data-bfplayanimations");
        },
    );

    await step("In Edit, turn motion off on that page", async () => {
        await switchTab(page, "edit");
        await goToPage(page, pageId);
        const tool = await expandTool(page, "motion", kMotionCheckbox);
        const enable = tool.locator(kMotionCheckbox);
        await expect(
            enable,
            'Sanity check: "Enable motion on this page" should still be checked.',
        ).toBeChecked();
        await enable.click();
        await expect(
            enable,
            '"Enable motion on this page" should be unchecked.',
        ).not.toBeChecked();
        await expect(
            editablePageFrame(page).locator(".bloom-canvas[data-initialrect]"),
            "With motion off, the picture should have no start rectangle.",
        ).toHaveCount(0, { timeout: slowed(30000) });
    });

    await step(
        "Back on Publish: BloomPUB, see Motion Book off and greyed out",
        async () => {
            const answers = await openBloomPubScreen(page);
            expect(
                answers.bookHasMotion,
                "With motion off on its only page, Bloom should tell the screen that the book has no motion.",
            ).toBe(false);
            await expectMotionBookRow(
                page,
                { checked: false, enabled: false },
                "With no page that has motion, the Motion Book row should be off and greyed out, " +
                    "not ticked and greyed out (BL-7680).",
            );
            expect(
                await apiGetJson<boolean>(page, "publish/motionBookMode"),
                "With no page that has motion, Bloom should not say the book is a Motion Book.",
            ).toBe(false);
        },
    );

    await step("The BloomPUB is not made as a Motion Book", async () => {
        expect(
            await stageAndReadMotion(page),
            "With no page that has motion, the BloomPUB should neither list the motion feature " +
                "nor tell Bloom Reader to play it as a Motion Book (BL-7680).",
        ).toEqual({ bodyFeatures: [], motionFeature: false });
    });
});
