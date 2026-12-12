// The answer animations on the Game tool's Correct and Wrong tabs (BL-17468). Choosing one puts its
// GIF on the page as the GIF for that answer and makes the page play the sound that goes with it.
//
// On a "Drag Images to Targets" page, choosing the alien puts alien-sparklers.gif and
// correct_alienSparklers.mp3 in the book. Switching to the flowers and back again leaves the
// alien the size it first had and adds no second copy of its GIF. On the Wrong tab, choosing the
// dizzy alien puts alien-eye-spins.gif and wrong_alienEyeSpins.mp3 in the book and leaves the
// right-answer GIF alone. Deleting that GIF brings back the Wrong Sound menu, the dizzy alien's
// sound goes with it, and a sound file the author then chooses stays through a change of tabs. In
// the BloomPUB preview, which is Bloom Player itself, answering right shows the alien and plays its
// sound.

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
import {
    deleteCanvasElement,
    selectCanvasElementAt,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseGameSoundFile,
    clickGameTab,
    dragEveryItemOntoItsTarget,
    gamePageInEditTab,
    GameSoundType,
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
import { fileURLToPath } from "node:url";

test.use({
    collectionSpec: {
        name: "game-answer-animations",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** An answer animation that the Game tool offers: which answer it is for, its GIF and its sound. */
interface IAnimation {
    kind: GameSoundType;
    gif: string;
    sound: string;
}
const kAlien: IAnimation = {
    kind: "correct",
    gif: "alien-sparklers.gif",
    sound: "correct_alienSparklers.mp3",
};
/** The flowers, with the sound that every page of the Games template plays with them. */
const kFlowers: IAnimation = {
    kind: "correct",
    gif: "smiling-flowers.gif",
    sound: "correct_tada-fanfare-a_pixabay.webm",
};
const kDizzyAlien: IAnimation = {
    kind: "wrong",
    gif: "alien-eye-spins.gif",
    sound: "wrong_alienEyeSpins.mp3",
};

/** A sound file an author might choose for a picture of their own. */
const kSampleSound = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "audio",
    "sample.mp3",
);

function answerGifSelector(kind: GameSoundType): string {
    return `.bloom-canvas-element.bloom-gif.drag-item-${kind}`;
}

/** The file name the page's GIF for this answer shows, and the size of its box. */
async function getAnswerGif(
    page: Page,
    kind: GameSoundType,
): Promise<{ file: string; width: string; height: string }> {
    const gif = gamePageInEditTab(page).locator(answerGifSelector(kind));
    await expect(
        gif,
        `The page should have one ${kind}-answer GIF`,
    ).toHaveCount(1);
    const src = await gif.locator("img").getAttribute("src");
    const box = await gif.evaluate((element: HTMLElement) => ({
        width: element.style.width,
        height: element.style.height,
    }));
    return { file: decodeURIComponent(src!.split("?")[0]), ...box };
}

/**
 * In the tab for the animation's answer (which must be showing), click `animation`, and wait
 * until the page has its GIF and its sound.
 */
async function chooseAnimation(
    page: Page,
    animation: IAnimation,
): Promise<void> {
    const { kind, gif: gifFile, sound } = animation;
    const chooser = toolboxFrame(page).getByTestId(`game-${kind}-animations`);
    const button = chooser.locator(`button[data-gif="${gifFile}"]`);
    await button.click();
    await expect
        .poll(async () => (await getAnswerGif(page, kind)).file, {
            timeout: slowed(15000),
            message: `Choosing ${gifFile} never put it in the page's ${kind}-answer GIF.`,
        })
        .toBe(gifFile);
    await expect
        .poll(() => getGameSound(page, kind), {
            timeout: slowed(15000),
            message: `Choosing ${gifFile} never made ${sound} the page's ${kind} sound.`,
        })
        .toBe(sound);
    await expect(
        button,
        `The Game tool should show ${gifFile} as the chosen animation`,
    ).toHaveAttribute("aria-pressed", "true");
}

test("choosing an answer animation brings its sound, in Edit and in the BloomPUB preview", async ({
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
                (await getAnswerGif(page, "correct")).file,
                "Sanity check: the template's right-answer GIF is the flowers",
            ).toBe(kFlowers.gif);
            expect(
                await getGameSound(page, "correct"),
                "Sanity check: the template's correct sound goes with the flowers",
            ).toBe(kFlowers.sound);

            await chooseAnimation(page, kAlien);
            const firstAlien = await getAnswerGif(page, "correct");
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
                await getAnswerGif(page, "correct"),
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
        "In the Wrong tab, choose the dizzy alien: the right-answer GIF stays the alien",
        async () => {
            await clickGameTab(page, "Wrong");
            const rightAnswerBefore = await getAnswerGif(page, "correct");
            await chooseAnimation(page, kDizzyAlien);
            expect(
                fs.existsSync(Path.join(book.bookFolder, kDizzyAlien.gif)),
                "The dizzy alien's GIF should be in the book folder",
            ).toBe(true);
            expect(
                fs.existsSync(
                    Path.join(book.bookFolder, "audio", kDizzyAlien.sound),
                ),
                "The dizzy alien's sound should be in the book's audio folder",
            ).toBe(true);
            expect(
                await getAnswerGif(page, "correct"),
                "Choosing a wrong-answer animation should leave the right-answer GIF as it was",
            ).toEqual(rightAnswerBefore);
            expect(
                await getGameSound(page, "correct"),
                "Choosing a wrong-answer animation should leave the correct sound as it was",
            ).toBe(kAlien.sound);
        },
    );

    await step(
        "Delete the wrong-answer GIF: the Wrong Sound menu appears, and a sound of the author's own stays",
        async () => {
            await selectCanvasElementAt(
                gamePageInEditTab(page).locator(answerGifSelector("wrong")),
                "the wrong-answer GIF",
            );
            await deleteCanvasElement(page);
            await expect(
                toolboxFrame(page).getByTestId("game-wrong-sound"),
                "With none of Bloom's animations for the wrong answer, the Wrong tab should offer the sound menu",
            ).toBeVisible({ timeout: slowed(15000) });
            await expect
                .poll(() => getGameSound(page, "wrong"), {
                    timeout: slowed(15000),
                    message:
                        "The dizzy alien's sound came only with it, so with it gone the page should play Bloom's default wrong sound.",
                })
                .toBe("default");
            expect(
                await getGameSound(page, "correct"),
                "Deleting the wrong-answer GIF should leave the correct sound as it was",
            ).toBe(kAlien.sound);

            const ownSound = Path.join(
                test.info().outputPath("sounds"),
                "my-buzz.mp3",
            );
            fs.mkdirSync(Path.dirname(ownSound), { recursive: true });
            fs.copyFileSync(kSampleSound, ownSound);
            await chooseGameSoundFile(page, "wrong", ownSound);
            // Each game tab matches the page's sounds to its GIFs; the author's own sound must survive that.
            await clickGameTab(page, "Correct");
            await clickGameTab(page, "Wrong");
            expect(
                await getGameSound(page, "wrong"),
                "The sound the author chose for an answer with no animation of Bloom's should stay",
            ).toBe("my-buzz.mp3");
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
            const alien = gamePage.locator(answerGifSelector("correct"));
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
