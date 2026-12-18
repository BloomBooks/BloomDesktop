// A book whose title is full of characters that are unsafe in a file name still publishes as a
// BloomPUB for Bloom Reader: Bloom names the book's folder, and so the .bloompub file it suggests in
// Save As, after the title with each unsafe character replaced by a space and no space or period
// left at either end (BookStorage.SanitizeNameForFileSystem, FilePathMemory.GetOutputFilePath). The
// BloomPUB itself keeps the whole title, except "|": in any text box Bloom takes a typed "|" for a
// Talking Book phrase marker, which shows to nobody (talkingBookTool.tsx enshroudPhraseDelimiters).
//
// Automates the manual test "Unsafe Title Bloom Reader" (Test Case ID 395), the BloomPUB twin of
// "Unsafe Title ePUB Filename" (Test Case ID 394). The case's title is typed as the case gives it,
// "&amp;" included. As BL-9040 notes for the ePUB, trouble with such titles showed only with a cover
// picture, so the book has one.
//
// Not checked: opening the file in Bloom Reader on a phone. The test checks instead that the saved
// file is a whole BloomPUB that carries the title, the book's page and the cover picture.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { apiPost } from "../helpers/api";
import {
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { readZip, type IArchiveEntry } from "../helpers/bulkBloomPub";
import { findBookFolderById, readBookId } from "../helpers/collection";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import {
    closePublishProgressDialog,
    selectPublishDestination,
} from "../helpers/publish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "bloompub-unsafe-title-filename",
        languages: ["en"],
    },
});

// The title as the case has it.
const kTitle = "Unsafe ~!@#$%^&amp;*()_-+={}[]|\\:;\"'<>.?/";
// The title as a reader sees it: the "|" typed is a phrase marker, not text.
const kShownTitle = kTitle.replace("|", "");

// Characters that Windows refuses in a file name, and those that Bloom keeps out of file names
// besides because they trouble Bloom Player, JSON and URLs.
const kWindowsInvalid = '<>:"/\\|?*';
const kBloomUnsafe = "&'{},;()$@";

const kPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);

/** `text` with every run of white space made one space. */
function collapseSpaces(text: string): string {
    return text.replace(/\s+/g, " ");
}

/**
 * The name a person would expect from `title`: each unsafe character a space, no space or period
 * at either end. Runs of spaces are made one, so that only which characters stay is compared.
 */
function expectedSafeName(title: string): string {
    let name = title;
    for (const c of kWindowsInvalid + kBloomUnsafe)
        name = name.split(c).join(" ");
    return collapseSpaces(name).replace(/^[\s.]+|[\s.]+$/g, "");
}

/** Expect `name` to hold no unsafe character and neither start nor end with a space or period. */
function expectSafeFileName(name: string, what: string): void {
    for (const c of kWindowsInvalid + kBloomUnsafe)
        expect(
            name.includes(c),
            `${what} "${name}" should not hold "${c}".`,
        ).toBe(false);
    expect(
        name,
        `${what} should neither start nor end with a space or a period.`,
    ).toMatch(/^[^\s.](.*[^\s.])?$/);
}

/**
 * What a book's HTML, read by the browser, gives as the English title, shows as the front cover's
 * English title, and shows as the front cover's pictures (file names, decoded). A BloomPUB shows a
 * lone picture as its canvas's background image rather than an <img>
 * (BloomPubMaker.ConvertImagesToBackground), so both are read.
 */
async function readTitlesInHtml(
    page: Page,
    html: string,
): Promise<{
    dataDivTitle: string;
    coverTitles: string[];
    coverPictureFiles: string[];
}> {
    return page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, "text/html");
        const dataDivTitle =
            doc.querySelector(
                "#bloomDataDiv [data-book='bookTitle'][lang='en']",
            )?.textContent ?? "";
        const cover = doc.querySelector(
            ".bloom-page[data-xmatter-page='frontCover']",
        );
        if (!cover) throw new Error("The book's HTML has no front cover.");
        const coverTitles = Array.from(
            cover.querySelectorAll(".bookTitle .bloom-editable[lang='en']"),
        ).map((element) => element.textContent ?? "");
        const urls: string[] = [];
        for (const element of Array.from(
            cover.querySelectorAll<HTMLElement>(
                ".bloom-canvas, .bloom-imageContainer",
            ),
        )) {
            const background = /url\((['"]?)(.*?)\1\)/.exec(
                element.style.backgroundImage,
            )?.[2];
            if (background) urls.push(background);
            const img = element.querySelector(":scope > img");
            const src = img?.getAttribute("src");
            if (src) urls.push(src);
        }
        const coverPictureFiles = urls.map((url) =>
            decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? ""),
        );
        return { dataDivTitle, coverTitles, coverPictureFiles };
    }, html);
}

test("A BloomPUB of a book with an unsafe title gets a safe file name and keeps the title [Test Case ID 395]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.skip(
        launchWithDontDisturb(),
        "Save As takes the foreground, so this runs only where Bloom may take the foreground: on " +
            "CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );
    test.setTimeout(slowed(400000));

    // selectPublishDestination finds the BloomPUB tab by its English label.
    await setUiStateViaApi(bloomApp, "en", false);
    // Changing the UI language can replace the shell page.
    const page = bloomApp.page;
    const collectionDir = bloomApp.collectionDir;
    let bookId = "";
    let pictureFileName = "";

    await step(
        "Make a Basic Book with a cover picture and the unsafe title",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            const bookFolders = fs
                .readdirSync(collectionDir, { withFileTypes: true })
                .filter(
                    (entry) =>
                        entry.isDirectory() &&
                        fs.existsSync(
                            Path.join(collectionDir, entry.name, "meta.json"),
                        ),
                );
            expect(
                bookFolders.map((entry) => entry.name),
                "The collection should hold the one new book.",
            ).toHaveLength(1);
            bookId = readBookId(Path.join(collectionDir, bookFolders[0].name));
            await goToPage(page, (await getPages(page))[0].id);
            await chooseImageFile(page, kPicture);
            pictureFileName = (await getImagePlacement(page)).fileName;
            await typeInGroup(page, ".bookTitle", "en", kTitle);
        },
    );

    let bookFolderName = "";
    await step(
        "Open Publish > BloomPUB, choose to save a file, and wait until it allows saving",
        async () => {
            // Leaving the Edit tab saves the book, and Bloom renames its folder after the new title.
            await selectPublishDestination(page, "BloomPUB");
            await expect
                .poll(
                    () =>
                        Path.basename(
                            findBookFolderById(collectionDir, bookId),
                        ),
                    {
                        timeout: slowed(60000),
                        message:
                            "Bloom should have renamed the book's folder after its new title.",
                    },
                )
                .toMatch(/^Unsafe/);
            bookFolderName = Path.basename(
                findBookFolderById(collectionDir, bookId),
            );
            // The screen's Save... button saves a file only when the method chosen is "file".
            await apiPost(page, "publish/bloompub/method", "file");
            await expect(
                page.getByTestId("PublishTab.Save"),
                "The BloomPUB screen's Save button should be enabled.",
            ).toBeEnabled({ timeout: slowed(180000) });
        },
    );

    await step("The book's folder name is the title made safe", async () => {
        expectSafeFileName(bookFolderName, "The folder name");
        expect(
            collapseSpaces(bookFolderName),
            "The folder name should keep every safe character of the title, in order.",
        ).toBe(expectedSafeName(kShownTitle));
    });

    const saveFolder = testInfo.outputPath("saved-bloompub");
    fs.mkdirSync(saveFolder, { recursive: true });
    const savedPath = Path.join(saveFolder, `${bookFolderName}.bloompub`);
    let entries: IArchiveEntry[] = [];

    await step(
        "Save the BloomPUB: Bloom suggests the folder's name, and saves it under that name",
        async () => {
            const foregroundBefore = await getForegroundWindow();
            const answered = page.waitForResponse(
                (response) =>
                    response.request().method() === "POST" &&
                    new URL(response.url()).pathname.endsWith(
                        "/publish/bloompub/file/save",
                    ),
                { timeout: slowed(300000) },
            );
            await page.getByTestId("PublishTab.Save").click();
            const suggested = await answerSaveAsDialog(
                bloomApp.bloomPid,
                savedPath,
                slowed(60000),
                foregroundBefore,
            );
            // Windows leaves ".bloompub" out of the box where Explorer hides known extensions.
            expect(
                [bookFolderName, `${bookFolderName}.bloompub`],
                `Save As should suggest the book's folder name; it suggested "${suggested}".`,
            ).toContain(suggested);
            // Bloom answers the save request once it has written the file (FilePublisher.Save).
            expect(
                (await answered).ok(),
                "Bloom should have finished saving the BloomPUB.",
            ).toBe(true);
            expect(
                fs.readdirSync(saveFolder),
                "Bloom should have saved the BloomPUB, and only it, under the name chosen.",
            ).toEqual([Path.basename(savedPath)]);
            entries = readZip(fs.readFileSync(savedPath));
            await closePublishProgressDialog(page, "BloomPUB");
        },
    );

    // Under --e2e Bloom reports a problem with NonFatalProblem only on stderr.
    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom should have made and saved the BloomPUB without reporting a problem.",
    ).toEqual([]);

    await step(
        "The saved BloomPUB holds the book under a safe name, with the full title and the cover picture",
        async () => {
            const htmlEntries = entries.filter((entry) =>
                entry.name.endsWith(".htm"),
            );
            // Bloom Reader opens a BloomPUB's book from index.htm, whatever the book's title.
            expect(
                htmlEntries.map((entry) => entry.name),
                "The BloomPUB should hold the book's own page file, index.htm, and no other.",
            ).toEqual(["index.htm"]);

            const titles = await readTitlesInHtml(
                page,
                htmlEntries[0].content.toString("utf8"),
            );
            expect(
                titles.dataDivTitle,
                "The BloomPUB's book data should keep the whole title, unsafe characters and all.",
            ).toBe(kShownTitle);
            expect(
                titles.coverTitles,
                "The BloomPUB's cover should show the whole title.",
            ).toEqual([kShownTitle]);

            const meta = entries.find((entry) => entry.name === "meta.json");
            expect(meta, "The BloomPUB should hold meta.json").toBeDefined();
            expect(
                JSON.parse(meta!.content.toString("utf8")).title,
                "The BloomPUB's meta.json should give the whole title.",
            ).toBe(kShownTitle);

            const pictureEntries = entries.filter(
                (entry) => entry.name === pictureFileName,
            );
            expect(
                pictureEntries.map((entry) => entry.name),
                `The BloomPUB should hold the cover picture ${pictureFileName}.`,
            ).toHaveLength(1);
            expect(pictureEntries[0].content.length).toBeGreaterThan(0);
            expect(
                titles.coverPictureFiles,
                `The BloomPUB's cover should show ${pictureFileName}.`,
            ).toEqual([pictureFileName]);
        },
    );
});
