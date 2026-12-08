// A Sign Language book published as an ePUB keeps its video: the ePUB screen's preview shows the
// video and can play it, and the ePUB saved to disk holds the video file, with a page in its reading
// order that plays it and a package document that lists it. BL-16051 was the regression in which
// the preview, and the ePUBs Bloom made, showed a blank space where the video should be.
//
// Automates "Publish SL To ePUB" (Test Case ID 595). The case's last step, opening the saved ePUB
// in a separate ePUB reader, is checked by reading the saved file the way a reader finds its way
// through one: from its container.xml to its package document, its spine and the page that holds
// the video. How the video looks in some particular reader stays a person's job.
//
// ePUB is a Pro feature, so the last test takes the subscriber's book below Pro, as
// .claude/skills/add-e2e-test/SKILL.md asks for every gated feature: someone with no subscription
// makes a book from it, translates its text, replaces its video and publishes it to BloomPUB and
// PDF, while the ePUB screen, for that book and for the original, shows the subscription notice.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import {
    expectPreviewVideosPlayed,
    goToPreviewPage,
    startRecordingPreviewVideos,
} from "../helpers/bloomPlayer";
import { readBook } from "../helpers/bookHtml";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
    readSavedCollectionSetting,
    restartWithCollectionSettings,
} from "../helpers/collectionSettings";
import {
    attribute,
    getEpubSpine,
    getFirstZipEntry,
    getPreviewVideoState,
    playPreviewVideo,
    previewEpub,
    readEpub,
    saveEpub,
    showEpubPreviewDocument,
} from "../helpers/epub";
import { closeFormatDialog, openFormatDialog } from "../helpers/formatDialog";
import { choosePdfMode, getPdfPreviewPageCount } from "../helpers/pdfPrint";
import {
    isPublishingBlockedNoticeShowing,
    openPublishDestination,
    openPublishTab,
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    expectCoveredBySubscriptionNotice,
    frameWithOverlayWrapper,
} from "../helpers/subscriptionFeatures";
import { showToolbox } from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import {
    chooseVideoFile,
    getVideoFileName,
    readVideoFile,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

/** The video that replaces the subscriber's below Pro: a different file, so the swap is real. */
const SECOND_VIDEO = Path.join(Path.dirname(SHORT_VIDEO), "short-2s.mp4");

test.use({
    collectionSpec: {
        name: "publish-sign-language-epub",
        languages: ["en"],
        signLanguage: "ase",
        // An ePUB carries a book's videos only at the Pro tier or above; below it the ePUB screen
        // shows an upgrade notice instead of a preview.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * Make a book with a page that holds a sign language video, in the collection's sign language, and
 * return the book's folder and the name of its video file.
 */
async function makeSignLanguageBook(
    page: Page,
    collectionDir: string,
): Promise<{ bookFolder: string; videoFile: string }> {
    expect(
        readSavedCollectionSetting(collectionDir, "SignLanguageIso639Code"),
        "sanity check: the collection has a sign language",
    ).toBe("ase");
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const before = (await getContentPages(page)).map((p) => p.id);
    await addPage(page, "Video Over Text");
    const videoPage = (await getContentPages(page)).find(
        (p) => !before.includes(p.id),
    )!;
    await goToPage(page, videoPage.id);
    await chooseVideoFile(page, videoBoxes(page).first(), SHORT_VIDEO);
    const videoFile = await getVideoFileName(videoBoxes(page).first());
    expect(videoFile, "sanity check: the box shows a video").not.toBe("");
    return { bookFolder, videoFile };
}

/** The text files of a staged ePUB folder, by their path within it, for getEpubSpine. */
function readFolderTexts(folder: string): Map<string, string> {
    const texts = new Map<string, string>();
    for (const entry of fs.readdirSync(folder, {
        recursive: true,
        withFileTypes: true,
    })) {
        if (!entry.isFile() || !/\.(xml|opf|xhtml)$/.test(entry.name)) continue;
        const full = Path.join(entry.parentPath, entry.name);
        texts.set(
            Path.relative(folder, full).split(Path.sep).join("/"),
            fs.readFileSync(full, "utf8"),
        );
    }
    return texts;
}

/** The path, from the ePUB's root, of `href` as written in the document at `fromPath`. */
function resolveInEpub(fromPath: string, href: string): string {
    return Path.posix.normalize(
        Path.posix.join(Path.posix.dirname(fromPath), decodeURIComponent(href)),
    );
}

test("a Sign Language book's video shows and plays in the ePUB preview [Test Case ID 595]", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(slowed(300000));
    const { videoFile } = await makeSignLanguageBook(
        page,
        bloomApp.collectionDir,
    );

    const preview = await previewEpub(page);
    const staged = readFolderTexts(preview.stagingFolder);
    const { packagePath, hrefs } = getEpubSpine(staged);
    const videoDocument = hrefs.find((href) =>
        staged
            .get(resolveInEpub(packagePath, href))!
            .includes(`video/${videoFile}`),
    );
    expect(
        videoDocument,
        `No page of the staged ePUB plays video/${videoFile}.`,
    ).toBeDefined();

    const pageFrame = await showEpubPreviewDocument(
        preview,
        hrefs,
        videoDocument!,
    );
    // SHORT_VIDEO is 160x120.
    await expect
        .poll(() => getPreviewVideoState(pageFrame), {
            message: "The preview's video did not load.",
        })
        .toEqual({
            fileName: videoFile,
            controls: true,
            hasFrame: true,
            videoWidth: 160,
            videoHeight: 120,
            errorCode: null,
        });
    // A reader must see the video, not only have it loaded.
    await expect(pageFrame.locator("video")).toBeVisible();
    await playPreviewVideo(pageFrame);
});

test("a Sign Language book saved as an ePUB carries its video, on a page that plays it [Test Case ID 595]", async ({
    page,
    bloomApp,
}, testInfo) => {
    // Save... asks for the file in the native Save As dialog, which Windows activates whatever
    // --dont-disturb says, so this would take the developer's keyboard. It runs where Bloom
    // behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
    test.skip(
        launchWithDontDisturb(),
        "The Save As dialog would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
    );
    test.setTimeout(slowed(300000));
    const { bookFolder, videoFile } = await makeSignLanguageBook(
        page,
        bloomApp.collectionDir,
    );
    const videoBytes = readVideoFile(bookFolder, videoFile);

    const epubPath = testInfo.outputPath("Sign Language book.epub");
    fs.mkdirSync(Path.dirname(epubPath), { recursive: true });
    const epub = await saveEpub(page, bloomApp.bloomPid, epubPath);
    const files = readEpub(epub);
    const names = [...files.keys()];

    // What every ePUB reader checks first: the file's first entry is "mimetype", stored
    // uncompressed, and says it is an ePUB.
    expect(getFirstZipEntry(epub)).toEqual({ name: "mimetype", method: 0 });
    expect(files.get("mimetype")!.content.toString("ascii")).toBe(
        "application/epub+zip",
    );

    // Comments are dropped, since a reader ignores whatever is in them.
    const texts = new Map<string, string>();
    for (const [name, entry] of files) {
        if (/\.(xml|opf|xhtml)$/.test(name))
            texts.set(
                name,
                entry.content.toString("utf8").replace(/<!--[\s\S]*?-->/g, ""),
            );
    }
    const { packagePath, hrefs } = getEpubSpine(texts);
    const videoPath = resolveInEpub(packagePath, `video/${videoFile}`);
    expect(
        files.get(videoPath)?.content.equals(videoBytes),
        `The saved ePUB should hold the book's video, unchanged, at ${videoPath}; it has ${names.join(", ")}.`,
    ).toBe(true);

    // The package document lists the video as a resource of the ePUB, which a reader needs before
    // it will load it. (Its media type is left alone: Bloom calls an mp4 "audio/mp4" on purpose,
    // EpubMaker.GetMediaType.)
    const listed = (
        texts.get(packagePath)!.match(/<item\s[^>]*>/g) ?? []
    ).filter(
        (tag) =>
            resolveInEpub(packagePath, attribute(tag, "href") ?? "") ===
            videoPath,
    );
    expect(
        listed,
        "The package document should list the video once.",
    ).toHaveLength(1);

    // One page in the reading order plays it, with controls to start it.
    const videoPages = hrefs.filter((href) => {
        const path = resolveInEpub(packagePath, href);
        return Array.from(
            texts.get(path)!.matchAll(/<video\s[^>]*>[\s\S]*?<\/video>/g),
        ).some(
            ([video]) =>
                /\scontrols=/.test(video.match(/<video\s[^>]*>/)![0]) &&
                Array.from(video.matchAll(/<source\s[^>]*>/g)).some(
                    ([source]) =>
                        resolveInEpub(path, attribute(source, "src") ?? "") ===
                        videoPath,
                ),
        );
    });
    expect(videoPages).toHaveLength(1);
});

// Below Pro, the ePUB is withheld and nothing else is. The subscriber makes the book on the
// Enterprise tier; Bloom then restarts on the same collection with no subscription and French as
// its first language, as for a translator who received the book. Since this leaves Bloom below Pro,
// the test puts the collection back on Enterprise at its end, for the tests that follow it.
test("below Pro, a Sign Language book made by a subscriber can be translated and published, but not as an ePUB [Test Case ID 595]", async ({
    page,
    bloomApp,
    step,
}) => {
    // Two books made, two restarts, a BloomPUB preview and a PDF.
    test.setTimeout(slowed(600000));
    const englishText = "The sign for water";
    const frenchText = "Le signe pour l'eau";

    const original = await step(
        "As the subscriber, make a Sign Language book with a video and English text",
        async () => {
            const book = await makeSignLanguageBook(
                page,
                bloomApp.collectionDir,
            );
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                englishText,
            );
            // Leaving the book writes it out; the restart kills Bloom rather than asking it to quit.
            await switchTab(page, "collection");
            return book;
        },
    );
    if (!original) throw new Error("The subscriber's book was not made.");

    const belowPro = await step(
        "Restart the collection with no subscription and French first",
        () =>
            restartWithCollectionSettings(bloomApp, {
                languages: ["fr", "en"],
                signLanguage: "ase",
            }),
    );
    if (!belowPro) throw new Error("Bloom never restarted below Pro.");

    const epubFeature = await step(
        "Check ePUB is now above the collection's tier",
        async () => {
            const status = await getFeatureStatus(belowPro, "ExportEPUB");
            expect(
                status.enabled,
                `With no subscription, ePUB should be above the collection's tier. Bloom's whole answer: ${JSON.stringify(status)}`,
            ).toBe(false);
            // The PDF check below finds the Print button by its English name.
            await setUiStateViaApi(bloomApp, "en", false);
            return status;
        },
    );
    if (!epubFeature)
        throw new Error("The ePUB feature's status was not read.");

    const derivative = await step(
        "Make a book from the subscriber's book, as a translator does",
        async () => {
            const folder = await makeBookFromBookInCollection(
                belowPro,
                original.bookFolder,
            );
            const videoPage = (await readBook(belowPro, folder)).pages.find(
                (p) => p.videoSources.length > 0,
            );
            if (!videoPage)
                throw new Error(
                    `The book made at ${folder} has no page with a video, so the subscriber's video page was not copied.`,
                );
            return { folder, videoPageId: videoPage.id };
        },
    );
    if (!derivative) throw new Error("The translator's book was not made.");

    const newVideoFile = await step(
        "On the video page: the video came along, the text takes a translation, and the video can be replaced",
        async () => {
            await goToPage(belowPro, derivative.videoPageId);
            expect(
                await getVideoFileName(videoBoxes(belowPro).first()),
                "The translator's book should show the subscriber's video.",
            ).toBe(original.videoFile);
            await typeInGroup(
                belowPro,
                ".bloom-translationGroup",
                "fr",
                frenchText,
            );
            // The format gear of the box being typed in works below Pro.
            await openFormatDialog(belowPro);
            await closeFormatDialog(belowPro);
            // Clicking the video box picks the Sign Language tool, but only in an open toolbox.
            await showToolbox(belowPro);
            await chooseVideoFile(
                belowPro,
                videoBoxes(belowPro).first(),
                SECOND_VIDEO,
            );
            // chooseVideoFile returns once the box has a video, which the old one already is; the
            // re-encoded new one comes in under a new name.
            await expect
                .poll(() => getVideoFileName(videoBoxes(belowPro).first()), {
                    timeout: slowed(120000),
                    message:
                        "The box should show the new video, not the subscriber's.",
                })
                .not.toBe(original.videoFile);
            const fileName = await getVideoFileName(
                videoBoxes(belowPro).first(),
            );
            // Leaving the page writes it out.
            await switchTab(belowPro, "collection");
            const saved = (
                await readBook(belowPro, derivative.folder)
            ).pages.find((p) => p.id === derivative.videoPageId)!;
            expect(
                saved.text,
                "The translation should be saved beside the subscriber's text.",
            ).toContain(frenchText);
            expect(
                saved.videoSources.map((src) =>
                    decodeURIComponent(Path.posix.basename(src.split("#")[0])),
                ),
                "The saved page should play the new video.",
            ).toEqual([fileName]);
            return fileName;
        },
    );
    if (!newVideoFile) throw new Error("The video was not replaced.");

    await step(
        "Publish the translator's book: BloomPUB plays its video, PDF is made, ePUB shows the subscription notice",
        async () => {
            await selectBook(belowPro, derivative.folder);
            await openPublishTab(belowPro);
            expect(
                await isPublishingBlockedNoticeShowing(belowPro),
                "Nothing in this book is above the tier, so the Publish tab should not block it.",
            ).toBe(false);

            await openPublishDestination(belowPro, "BloomPUB");
            const player = await showBloomPubPreview(belowPro);
            await startRecordingPreviewVideos(player);
            await goToPreviewPage(belowPro, player, derivative.videoPageId);
            await expectPreviewVideosPlayed(
                player,
                [{ pageId: derivative.videoPageId, fileName: newVideoFile }],
                "The BloomPUB preview should play the translator's video when the reader turns to its page.",
            );

            await choosePdfMode(belowPro, "Simple");
            expect(
                await getPdfPreviewPageCount(belowPro),
                "Bloom should make a PDF of the translator's book.",
            ).toBeGreaterThan(0);

            await selectPublishDestination(belowPro, "ePUB");
            await expectCoveredBySubscriptionNotice(
                await frameWithOverlayWrapper(belowPro, "ExportEPUB"),
                "ExportEPUB",
                epubFeature.subscriptionTier,
                "The ePUB screen of the translator's book",
            );
        },
    );

    await step(
        "The subscriber's own book below Pro: Publish is open, and ePUB shows the subscription notice",
        async () => {
            // ePUB is a way of publishing, not something in the book, so an original with a
            // video uses nothing above the tier, and Publish does not block it.
            await switchTab(belowPro, "collection");
            await selectBook(belowPro, original.bookFolder);
            await openPublishTab(belowPro);
            expect(
                await isPublishingBlockedNoticeShowing(belowPro),
                "The subscriber's book uses nothing above the tier, so the Publish tab should not block it.",
            ).toBe(false);
            await selectPublishDestination(belowPro, "ePUB");
            await expectCoveredBySubscriptionNotice(
                await frameWithOverlayWrapper(belowPro, "ExportEPUB"),
                "ExportEPUB",
                epubFeature.subscriptionTier,
                "The ePUB screen of the subscriber's book",
            );
            await switchTab(belowPro, "collection");
        },
    );

    await step("Put the collection back on Enterprise", async () => {
        await restartWithCollectionSettings(bloomApp, {
            languages: ["en"],
            signLanguage: "ase",
            subscriptionCode: kEnterpriseSubscriptionCode,
        });
    });
});
