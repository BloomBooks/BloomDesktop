// The right-answer animations on the Game tool's Correct tab (BL-17468). Choosing one puts its GIF
// on the page as the right-answer GIF and makes the page play the sound that goes with it.
//
// On a "Drag Images to Targets" page, choosing the alien puts alien-sparklers.gif and
// correct_alienSparklers.mp3 in the book. Switching to the flowers and back again leaves the
// alien the size it first had and adds no second copy of its GIF. In the BloomPUB preview, which
// is Bloom Player itself, answering right shows the alien and plays its sound.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    activePreviewPage,
    expectPreviewSoundsPlayed,
    goToPreviewPage,
    startRecordingPreviewSounds,
    waitForPreviewTurnToFinish,
} from "../helpers/bloomPlayer";
import { goToPage } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickGameTab,
    dragEveryItemOntoItsTarget,
    gamePageInEditTab,
    getGameSound,
    makeBookWithGamePage,
} from "../helpers/games";
import {
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { realClick } from "../helpers/realClick";
import { toolboxFrame } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "game-right-answer-animation",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** A right-answer animation that the Game tool offers: its GIF and the sound that goes with it. */
interface IAnimation {
    gif: string;
    sound: string;
}
const kAlien: IAnimation = {
    gif: "alien-sparklers.gif",
    sound: "correct_alienSparklers.mp3",
};
/** The flowers, with the sound that every page of the Games template plays with them. */
const kFlowers: IAnimation = {
    gif: "smiling-flowers.gif",
    sound: "correct_tada-fanfare-a_pixabay.webm",
};

const kRightAnswerGif = ".bloom-canvas-element.bloom-gif.drag-item-correct";

/** The file name the page's right-answer GIF shows, and the size of its box. */
async function getRightAnswerGif(
    page: Page,
): Promise<{ file: string; width: string; height: string }> {
    const gif = gamePageInEditTab(page).locator(kRightAnswerGif);
    await expect(gif, "The page should have one right-answer GIF").toHaveCount(
        1,
    );
    const src = await gif.locator("img").getAttribute("src");
    const box = await gif.evaluate((element: HTMLElement) => ({
        width: element.style.width,
        height: element.style.height,
    }));
    return { file: decodeURIComponent(src!.split("?")[0]), ...box };
}

/** In the Correct tab, click `animation`, and wait until the page has its GIF and its sound. */
async function chooseAnimation(
    page: Page,
    animation: IAnimation,
): Promise<void> {
    const { gif: gifFile, sound } = animation;
    const chooser = toolboxFrame(page).getByTestId("game-correct-animations");
    const button = chooser.locator(`button[data-gif="${gifFile}"]`);
    await button.click();
    await expect
        .poll(async () => (await getRightAnswerGif(page)).file, {
            timeout: slowed(15000),
            message: `Choosing ${gifFile} never put it in the page's right-answer GIF.`,
        })
        .toBe(gifFile);
    await expect
        .poll(() => getGameSound(page, "correct"), {
            timeout: slowed(15000),
            message: `Choosing ${gifFile} never made ${sound} the page's correct sound.`,
        })
        .toBe(sound);
    await expect(
        button,
        `The Game tool should show ${gifFile} as the chosen animation`,
    ).toHaveAttribute("aria-pressed", "true");
}

test("choosing the alien right-answer animation brings its sound, in Edit and in the BloomPUB preview", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const book = await makeBookWithGamePage(page, "Drag Images to Targets");

    await step(
        "In the Correct tab, choose the alien, then the flowers, then the alien again",
        async () => {
            await clickGameTab(page, "Correct");
            expect(
                (await getRightAnswerGif(page)).file,
                "Sanity check: the template's right-answer GIF is the flowers",
            ).toBe(kFlowers.gif);
            expect(
                await getGameSound(page, "correct"),
                "Sanity check: the template's correct sound goes with the flowers",
            ).toBe(kFlowers.sound);

            await chooseAnimation(page, kAlien);
            const firstAlien = await getRightAnswerGif(page);
            expect(
                fs.existsSync(Path.join(book.bookFolder, kAlien.gif)),
                "The alien's GIF should be in the book folder",
            ).toBe(true);
            expect(
                fs.existsSync(
                    Path.join(book.bookFolder, "audio", kAlien.sound),
                ),
                "The alien's sound should be in the book's audio folder",
            ).toBe(true);

            await chooseAnimation(page, kFlowers);
            await chooseAnimation(page, kAlien);
            expect(
                await getRightAnswerGif(page),
                "Switching away and back should leave the alien as big as before",
            ).toEqual(firstAlien);
            expect(
                fs
                    .readdirSync(book.bookFolder)
                    .filter((name) => name.startsWith("alien-sparklers")),
                "Choosing the alien again should not add a second copy of its GIF",
            ).toEqual([kAlien.gif]);
        },
    );

    await step(
        "In the BloomPUB preview, answer right: the alien shows and its sound plays",
        async () => {
            await clickGameTab(page, "Start");
            // Leaving the page saves it.
            await goToPage(page, book.otherPageId);
            await switchTab(page, "publish");
            await selectPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            const gamePage = activePreviewPage(player);
            await goToPreviewPage(page, player, book.gamePageId);
            await waitForPreviewTurnToFinish(player);
            await startRecordingPreviewSounds(player);
            await dragEveryItemOntoItsTarget(page, gamePage);
            await realClick(gamePage.locator(".check-button").first());
            await expectPreviewSoundsPlayed(
                player,
                [kAlien.sound],
                "The right answer should play the alien's sound",
            );
            const alien = gamePage.locator(kRightAnswerGif);
            await expect(
                alien,
                "The right answer should show the alien",
            ).toBeVisible({ timeout: slowed(10000) });
            // A BloomPUB shows a picture as its container's background-image, not as an img.
            const shownUrl = await alien
                .locator(".bloom-imageContainer")
                .evaluate((container) =>
                    getComputedStyle(container)
                        .backgroundImage.replace(/^url\(["']?/, "")
                        .replace(/["']?\)$/, ""),
                );
            expect(
                decodeURIComponent(
                    Path.posix.basename(new URL(shownUrl).pathname),
                ),
                "The preview's right-answer GIF should be the alien",
            ).toBe(kAlien.gif);
        },
    );
});
