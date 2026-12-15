// A collection on a network share, reached by its UNC path (\\server\share\...) with no drive
// letter. Automates the manual case "Network Drive UNC Path" (Test Case ID 687): share a folder,
// put a collection in it, tell Bloom to open another collection, give it the share's path, then
// open the collection and try a few things in it.
//
// The test uses the share every Windows machine already has for each drive, \\localhost\C$, rather
// than making one: making a share needs an elevated process. So the collection is one this test
// writes beside the collection Bloom starts in, and Bloom reaches it as
// \\localhost\<drive>$\<the rest of its path>, which Windows treats as a network path.
//
// "Browse on this computer" opens a native file dialog, which the test answers with the collection
// file's UNC path through e2e/nextFileToChoose, so it never shows. In the dialog a person pastes
// the share's path; the test gives Bloom the path that the dialog would return.
//
// "Try a few things" is, here: make a book in the collection, give it a picture and a title, and
// go to another page, which saves the book and renames its folder on the share.

import type { Page, Request, Response } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson } from "../helpers/api";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    getContentPages,
    getPages,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    browseToOtherCollection,
    makeAnotherCollection,
    openCollectionChooser,
} from "../helpers/collection";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import { selectPage } from "../helpers/pageThumbnails";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "unc-path-start", languages: ["en"] },
});

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

/**
 * The path of `localPath` through the administrative share of its drive, e.g.
 * C:\Users\me\x -> \\localhost\C$\Users\me\x. Throws when Windows cannot reach the folder that
 * way, since the test then has no network path to give Bloom.
 */
function uncPathOf(localPath: string): string {
    const match = /^([A-Za-z]):[\\/](.*)$/.exec(Path.resolve(localPath));
    if (!match)
        throw new Error(`${localPath} is not on a drive with a letter.`);
    const uncPath = `\\\\localhost\\${match[1].toUpperCase()}$\\${match[2].replace(/\//g, "\\")}`;
    if (!fs.existsSync(uncPath))
        throw new Error(
            `Windows cannot reach ${localPath} as ${uncPath}. The test needs the drive's ` +
                `administrative share (${match[1].toUpperCase()}$), which Windows makes for every ` +
                `drive unless it is turned off.`,
        );
    return uncPath;
}

/** Windows compares paths without regard to case. */
function lower(path: string): string {
    return path.toLowerCase();
}

test("a collection reached by a UNC path opens, and a book made in it saves to the share [Test Case ID 687]", async ({
    bloomApp,
    step,
}) => {
    // A change of collection, making a book, and a save that renames its folder, each with its
    // own wait.
    test.setTimeout(slowed(300000));
    const localCollectionDir = makeAnotherCollection(bloomApp, {
        name: "unc-path-collection",
        languages: ["en"],
    });
    const uncCollectionDir = uncPathOf(localCollectionDir);

    const page = (await step(
        "Open the collection through Other Collection > Browse on this computer, by its UNC path",
        async () => {
            await openCollectionChooser(bloomApp.page);
            const shell = await browseToOtherCollection(
                bloomApp,
                uncCollectionDir,
            );
            const info = await apiGetJson<{
                editableCollectionFolder?: string;
            }>(shell, "common/instanceInfo");
            expect(
                lower(info.editableCollectionFolder ?? "(none)"),
                "Bloom should have the collection open by its UNC path",
            ).toBe(lower(uncCollectionDir));
            return shell;
        },
    ))!;

    const title = "Books on the Share";
    const { oldFolder, newFolder } = (await step(
        "Make a book there, give its cover a picture and a title, and go to a content page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Big Book");
            expect(
                lower(Path.dirname(folder)),
                "Bloom should make the book in the collection's folder on the share",
            ).toBe(lower(uncCollectionDir));
            expect(
                fs.existsSync(bookHtmlPath(folder)),
                "the new book's HTML should be on the share",
            ).toBe(true);

            const failed = await failedRequests(page, async () => {
                await chooseImageFile(page, fixtureImage("bird.png"));
                await typeInGroup(page, ".bookTitle", "en", title);
                const contentPages = await getContentPages(page);
                expect(
                    contentPages.length,
                    "test setup: the Big Book template has a content page to go to",
                ).toBeGreaterThan(0);
                // Going to another page saves the book, and its title renames the folder.
                await selectPage(page, contentPages[0].id);
            });
            expect(
                failed,
                "Bloom should serve everything the book's pages ask for from the share",
            ).toEqual([]);
            return {
                oldFolder: folder,
                newFolder: Path.join(uncCollectionDir, title),
            };
        },
    ))!;

    await step(
        "The book is saved on the share, in a folder renamed for its title, with its picture",
        async () => {
            await expect
                .poll(() => fs.existsSync(newFolder), {
                    message: `Bloom never renamed the book's folder to ${newFolder}.`,
                })
                .toBe(true);
            expect(
                fs.existsSync(oldFolder),
                "the folder the book was renamed from should be gone",
            ).toBe(false);
            const html = fs.readFileSync(bookHtmlPath(newFolder), "utf8");
            expect(html, "the saved book should have its title").toContain(
                title,
            );
            expect(
                html,
                "the saved book's cover should name its picture",
            ).toContain("bird.png");
            expect(
                fs.existsSync(Path.join(newFolder, "bird.png")),
                "the picture should be in the book's folder on the share",
            ).toBe(true);
            // The same files, seen through the drive letter: the share is that folder.
            expect(
                fs.existsSync(
                    bookHtmlPath(Path.join(localCollectionDir, title)),
                ),
            ).toBe(true);
        },
    );

    await step(
        "Back on the cover, the picture shows from the renamed folder on the share",
        async () => {
            // The book's first page is its front cover.
            const cover = (await getPages(page))[0];
            expect(cover?.caption, "test setup: the first page").toMatch(
                /cover/i,
            );
            await selectPage(page, cover.id);
            await expect
                .poll(
                    async () => {
                        const placement = await getImagePlacement(page);
                        return placement.loaded
                            ? placement.fileName
                            : "(not loaded)";
                    },
                    {
                        timeout: slowed(30000),
                        message: "The cover picture never showed.",
                    },
                )
                .toBe("bird.png");
            expect(bloomApp.takeNonFatalProblems()).toEqual([]);
        },
    );
});

/**
 * Every request that failed while `body` ran, with the frame that asked for it: those that Bloom
 * answered with an error, and those that got no answer at all. A request cancelled because its
 * page went away (net::ERR_ABORTED, as when the Edit tab moves to another page) is not a failure.
 */
async function failedRequests(
    page: Page,
    body: () => Promise<void>,
): Promise<string[]> {
    const failed: string[] = [];
    const onResponse = (response: Response) => {
        if (response.status() >= 400)
            failed.push(
                `${response.status()} ${decodeURI(response.url())} (asked for by the '${response.request().frame().name()}' frame)`,
            );
    };
    const onRequestFailed = (request: Request) => {
        const errorText = request.failure()?.errorText ?? "(no reason)";
        if (!errorText.includes("ERR_ABORTED"))
            failed.push(
                `${errorText} ${decodeURI(request.url())} (asked for by the '${request.frame().name()}' frame)`,
            );
    };
    page.on("response", onResponse);
    page.on("requestfailed", onRequestFailed);
    try {
        await body();
    } finally {
        page.off("response", onResponse);
        page.off("requestfailed", onRequestFailed);
    }
    return failed;
}
