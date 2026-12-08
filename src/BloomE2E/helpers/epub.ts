// Drive and read the Publish tab's ePUB screen: its preview, which is Readium showing the ePUB that
// Bloom staged, and its Save... button, which writes that ePUB to a file the user names.
//
// Two of those are outside the shell document:
//
//  - The preview is Readium in an iframe (output/browser/Readium/index.html), given the staged
//    book's manifest as its `url` parameter, and Readium shows the current page of the book in an
//    iframe of its own (#page-content).
//  - Save... asks for the file in the native Save As dialog (MiscUtils.
//    GetOutputFilePathOutsideCollectionFolder), which CDP cannot see; nativeDialogs'
//    answerSaveAsDialog answers it.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, type Frame, type Page } from "@playwright/test";
import { getUiString } from "./api";
import { readZip, type IArchiveEntry } from "./bulkBloomPub";
import { answerSaveAsDialog, getForegroundWindow } from "./nativeDialogs";
import { selectPublishDestination } from "./publish";
import { slowed } from "../fixtures/slowMode";

/** The ePUB screen's preview, and the folder whose ePUB it shows. */
export interface IEpubPreview {
    /** The Readium frame. */
    readium: Frame;
    /** The folder Bloom staged the ePUB in: the one holding the manifest Readium was given. */
    stagingFolder: string;
}

/**
 * Open the ePUB screen, click PREVIEW, close the "Creating ePUB..." box once Bloom says it is done,
 * and return the Readium preview, showing the book's first page.
 */
export async function previewEpub(page: Page): Promise<IEpubPreview> {
    await openEpubScreen(page);
    await page.getByTestId("Common.Preview").click();

    let readium: Frame | undefined;
    let manifestUrl = "";
    await expect
        .poll(
            () => {
                for (const frame of page.frames()) {
                    const url = new URL(frame.url(), "http://localhost/");
                    const manifest = url.searchParams.get("url");
                    if (manifest && url.pathname.includes("/Readium/")) {
                        readium = frame;
                        manifestUrl = manifest;
                        return true;
                    }
                }
                return false;
            },
            {
                timeout: slowed(180000),
                message: "The ePUB screen never showed its Readium preview.",
            },
        )
        .toBe(true);
    await closeEpubProgressBox(page);
    // The manifest is a localhost URL of a file in the staging folder
    // (PublishEpubApi.SetupEpubControlContent).
    const prefix = manifestUrl.match(/^https?:\/\/[^/]+\/bloom\//);
    if (!prefix)
        throw new Error(
            `The ePUB preview's manifest "${manifestUrl}" is not a localhost /bloom/ URL.`,
        );
    const stagingFolder = Path.dirname(
        decodeURIComponent(manifestUrl.substring(prefix[0].length)),
    );
    await readium!
        .locator("#page-content")
        .waitFor({ state: "attached", timeout: slowed(30000) });
    return { readium: readium!, stagingFolder };
}

/**
 * Once Bloom has finished the job that PREVIEW or Save... started, get its "Creating ePUB..." box
 * out of the way. The box closes by itself when the job reported nothing worth reading, and
 * otherwise stays, showing a Close button, until the user closes it
 * (PublishProgressDialog's closePending); a font embedded in the ePUB, for one, is worth reading.
 * So wait until the box is either gone or done, and close it when it is done.
 */
async function closeEpubProgressBox(page: Page): Promise<void> {
    const box = page.getByRole("dialog");
    const close = box.getByRole("button", {
        name: await getUiString(page, "Common.Close", "Close"),
        exact: true,
    });
    await expect
        .poll(
            async () => {
                if ((await box.count()) === 0) return "closed";
                return (await close.isVisible()) ? "done" : "working";
            },
            {
                timeout: slowed(180000),
                message: 'The "Creating ePUB..." box never finished.',
            },
        )
        .not.toBe("working");
    if ((await box.count()) > 0) {
        await close.click();
        await box.waitFor({ state: "detached", timeout: slowed(30000) });
    }
}

/** The frame in which Readium shows the current page of the ePUB. */
export async function getReadiumPageFrame(readium: Frame): Promise<Frame> {
    const frame = await readium
        .locator("#page-content")
        .elementHandle()
        .then((element) => element!.contentFrame());
    if (!frame) throw new Error("Readium's #page-content has no frame.");
    return frame;
}

/**
 * The content documents of a staged or saved ePUB, in reading order: the hrefs of its package
 * document's spine, relative to the package document. `files` maps a path within the ePUB to the
 * file's text.
 */
export function getEpubSpine(files: Map<string, string>): {
    packagePath: string;
    hrefs: string[];
} {
    const packagePath = getPackagePath(files);
    const opf = files.get(packagePath)!;
    const items = new Map<string, string>();
    for (const tag of opf.match(/<item\s[^>]*>/g) ?? []) {
        items.set(attribute(tag, "id")!, attribute(tag, "href")!);
    }
    const hrefs = (opf.match(/<itemref\s[^>]*>/g) ?? []).map((tag) => {
        const href = items.get(attribute(tag, "idref")!);
        if (!href)
            throw new Error(
                `The ePUB's spine names "${attribute(tag, "idref")}", which its manifest lacks.`,
            );
        return decodeURIComponent(href);
    });
    return { packagePath, hrefs };
}

/**
 * Show, in the preview, the content document `href` (as getEpubSpine gives it) by clicking
 * Readium's next-page arrow the way a person does, and return the frame that shows it. The
 * preview must be on the first page.
 */
export async function showEpubPreviewDocument(
    preview: IEpubPreview,
    spine: string[],
    href: string,
): Promise<Frame> {
    const index = spine.indexOf(href);
    if (index < 0)
        throw new Error(
            `${href} is not in the ePUB's spine: ${spine.join(", ")}`,
        );
    const fileShown = async () =>
        decodeURIComponent(
            new URL((await getReadiumPageFrame(preview.readium)).url())
                .pathname,
        )
            .split("/")
            .pop();
    // Readium takes no notice of its arrow while the page it is showing still loads, so each
    // click waits until the page before it has finished.
    const pageLoaded = async () =>
        (await getReadiumPageFrame(preview.readium))
            .evaluate(
                () =>
                    document.readyState === "complete" &&
                    document.fonts.status === "loaded",
            )
            .catch(() => false);
    await expect
        .poll(fileShown, {
            message: "Readium did not start on the ePUB's first page.",
        })
        .toBe(Path.basename(spine[0]));
    for (let i = 1; i <= index; i++) {
        await expect
            .poll(pageLoaded, {
                message: `Readium's page ${spine[i - 1]} never finished loading.`,
            })
            .toBe(true);
        await preview.readium.locator("#right-page-btn").click();
        await expect
            .poll(fileShown, {
                message: `Readium's next-page arrow did not go to ${spine[i]}.`,
            })
            .toBe(Path.basename(spine[i]));
    }
    return getReadiumPageFrame(preview.readium);
}

/** What a <video> element in the preview has loaded and played. */
export interface IPreviewVideoState {
    /** The file the video loaded, from its currentSrc. */
    fileName: string;
    /** Whether it shows the controls a reader needs to play it. */
    controls: boolean;
    /**
     * Whether it has a frame to show: HTMLMediaElement.readyState 2 (HAVE_CURRENT_DATA) or more.
     * A video that shows as a blank space (BL-16051) never gets there.
     */
    hasFrame: boolean;
    videoWidth: number;
    videoHeight: number;
    /** The MediaError code, if it failed to load. */
    errorCode: number | null;
}

/** The state of the first <video> element of a document Readium shows. */
export async function getPreviewVideoState(
    pageFrame: Frame,
): Promise<IPreviewVideoState | null> {
    return pageFrame.evaluate(() => {
        const video = document.querySelector("video");
        if (!video) return null;
        return {
            fileName: decodeURIComponent(
                (video.currentSrc || "").split("/").pop() ?? "",
            ),
            controls: video.controls,
            hasFrame: video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            errorCode: video.error?.code ?? null,
        };
    });
}

/**
 * Play the first <video> of a document Readium shows, muted (so that the browser lets a script
 * start it), and wait until its playback position has moved. Returns the position reached.
 */
export async function playPreviewVideo(pageFrame: Frame): Promise<number> {
    await pageFrame.evaluate(async () => {
        const video = document.querySelector("video")!;
        video.muted = true;
        await video.play();
    });
    let position = 0;
    await expect
        .poll(
            async () => {
                position = await pageFrame.evaluate(
                    () => document.querySelector("video")!.currentTime,
                );
                return position;
            },
            { message: "The preview's video did not play." },
        )
        .toBeGreaterThan(0);
    return position;
}

/**
 * Go to Publish > ePUB and wait for its controls. The ePUB screen has no Text Languages list for
 * openPublishDestination to wait for, and its PREVIEW button has the same test id as the BloomPUB
 * screen's, so this waits for a control only the ePUB screen has.
 */
async function openEpubScreen(page: Page): Promise<void> {
    await selectPublishDestination(page, "ePUB");
    await page
        .locator("#a11yCheckerLink")
        .waitFor({ state: "visible", timeout: slowed(60000) });
}

/**
 * Open the ePUB screen, click its Save... button, answer Bloom's Save As dialog with `filePath`, and wait
 * until Bloom is done and has written the file. Returns the bytes of the saved ePUB. `filePath`
 * must meet answerSaveAsDialog's conditions; that it does not exist yet is checked here, before
 * Save... is clicked.
 */
export async function saveEpub(
    page: Page,
    bloomPid: number,
    filePath: string,
): Promise<Buffer> {
    if (fs.existsSync(filePath))
        throw new Error(
            `${filePath} exists already; give saveEpub a new path.`,
        );
    await openEpubScreen(page);
    const foregroundBefore = await getForegroundWindow();
    await page.getByTestId("PublishTab.Save").click();
    await answerSaveAsDialog(
        bloomPid,
        filePath,
        slowed(120000),
        foregroundBefore,
    );
    // Bloom writes the zip after the dialog closes (EpubMaker.ZipAndSaveEpub). A zip's directory
    // is the last thing written, so the file is whole once readZip can read it.
    await expect
        .poll(
            () => {
                if (!fs.existsSync(filePath)) return "no file";
                try {
                    readZip(fs.readFileSync(filePath));
                    return "whole";
                } catch (e) {
                    return String(e);
                }
            },
            {
                timeout: slowed(60000),
                message: `Bloom did not finish writing the ePUB at ${filePath}.`,
            },
        )
        .toBe("whole");
    await closeEpubProgressBox(page);
    return fs.readFileSync(filePath);
}

/** The files of an ePUB, by their path within it. */
export function readEpub(epub: Buffer): Map<string, IArchiveEntry> {
    return new Map(readZip(epub).map((entry) => [entry.name, entry]));
}

/**
 * The name and compression method (0 = stored) of the entry that comes first in a zip's bytes,
 * from its local file header. The ePUB standard wants "mimetype" there, stored, so that a reader
 * can recognize the file from its first bytes.
 */
export function getFirstZipEntry(zip: Buffer): {
    name: string;
    method: number;
} {
    if (zip.readUInt32LE(0) !== 0x04034b50)
        throw new Error("The file does not start with a zip entry.");
    const nameLength = zip.readUInt16LE(26);
    return {
        name: zip.toString("utf8", 30, 30 + nameLength),
        method: zip.readUInt16LE(8),
    };
}

/** The path within an ePUB of its package document, from META-INF/container.xml. */
function getPackagePath(files: Map<string, string>): string {
    const container = files.get("META-INF/container.xml");
    if (!container) throw new Error("The ePUB has no META-INF/container.xml.");
    const rootfile = container.match(/<rootfile\s[^>]*>/)?.[0];
    const path = rootfile && attribute(rootfile, "full-path");
    if (!path || !files.has(path))
        throw new Error(
            `The ePUB's container.xml names the package document "${path}", which is not in it.`,
        );
    return path;
}

/**
 * The value of attribute `name` in one XML start tag, or undefined. Bloom writes some of an
 * ePUB's files with single quotes (container.xml) and some with double.
 */
export function attribute(tag: string, name: string): string | undefined {
    return tag.match(new RegExp(`\\s${name}=(["'])(.*?)\\1`))?.[2];
}
