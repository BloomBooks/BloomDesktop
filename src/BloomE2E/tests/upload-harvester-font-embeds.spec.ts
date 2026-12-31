// A book whose text is in a font that the harvester has, applied through a style, is uploaded to
// Bloom Library: the harvester must finish with it, and the ePUB and the BloomPUB that it makes
// must each carry that font, so that a reader without the font still shows the book in it.
// Automates the manual test "Harvester-Known Font Embeds" (Test Case ID 139).
//
// The test makes a book with one page of text, puts that text in a new style whose font is one
// that both this machine and the sandbox's harvester have, uploads the book to dev.bloomlibrary.org
// for real, and waits for the sandbox's harvester to finish with it. Then it reads what the
// harvester made, from the harvester's public bucket:
//
// - the ePUB: its css/fonts.css has an @font-face rule for the font, the rule points to a font file
//   that the ePUB holds, and a page of the ePUB gives the style that font;
// - the BloomPUB: the same, with its fonts.css beside the book's .htm;
// - bloomdigital, the unpacked BloomPUB that the website's reader (READ) shows: the same again.
//
// Then it opens the book in the website's reader (dev.bloomlibrary.org/player/<id>) in a browser of
// its own, turns to the page with the text, and checks that the reader loaded the font file from
// the book's bloomdigital folder and that the text's first font family is that font. This machine
// may have the font installed, so the check is on the @font-face font that the book carries: a
// browser loads such a font only when it draws text with it, and an installed font never appears
// in document.fonts.
//
// It also reads the book as it was uploaded, which is what "Download into Bloom for editing" gives
// a machine without the font: its style must still name the font.
//
// The font must be one that the harvester has, or the harvester makes no ePUB or BloomPUB and files
// a YouTrack card about the missing font. The manual case names three: Noto Sans Tamil, Scheherazade
// New and Cormorant Infant. Bloom offers only installed fonts in the Format dialog, so the test needs
// one of them installed where it runs, and skips, naming them, when there is none.
//
// Like the other real-upload tests, it signs in to the sandbox as the shared test account, gives its
// book's title a prefix of its own, and deletes only books with that prefix (see
// findBooksUploadedBy). The account's password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD:
// without it the test skips locally and fails on CI.

import { chromium, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { apiGetJson } from "../helpers/api";
import {
    chooseFont,
    closeFormatDialog,
    createStyle,
    getStyleIdShown,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
} from "../helpers/formatDialog";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBooksUploadedBy,
    fetchHarvestedBookFile,
    fetchUploadedBookHtml,
    findBooksUploadedBy,
    getLatestUploadBaseUrl,
    listHarvestedBookFiles,
    waitForHarvestToFinish,
    type IBloomLibraryLogin,
    type IHarvestedBook,
} from "../helpers/bloomLibraryServer";
import { readZip, type IArchiveEntry } from "../helpers/bulkBloomPub";
import { slowed } from "../fixtures/slowMode";

const LANG = "en";

test.use({
    collectionSpec: {
        name: "upload-harvester-font-embeds",
        languages: [LANG],
    },
});

/** The fonts that the sandbox's harvester has, as the manual case names them. */
const HARVESTER_FONTS = [
    "Noto Sans Tamil",
    "Scheherazade New",
    "Cormorant Infant",
];

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Harvester Font Embeds";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

const GROUP = ".bloom-translationGroup";
const PAGE_TEXT = "Words in the harvester's font";
/** The style that carries the font. Style names are letters only. */
const FONT_STYLE = "HarvesterFont";

let login: IBloomLibraryLogin | undefined;

/** One @font-face rule of a fonts.css. */
interface IFontFace {
    family: string;
    /** The font file the rule points to, as the rule writes it. */
    src: string;
}

/** The @font-face rules of a fonts.css that Bloom's EpubMaker or BloomPubMaker wrote. */
function parseFontFaces(css: string, where: string): IFontFace[] {
    return (css.match(/@font-face\s*\{[^}]*\}/g) ?? []).map((rule) => {
        const family = /font-family:\s*['"]?([^'";]+)['"]?\s*;/.exec(rule);
        const src = /src:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(rule);
        if (!family || !src)
            throw new Error(
                `An @font-face rule of ${where} has no font-family or no src url: ${rule}`,
            );
        return { family: family[1].trim(), src: src[1].trim() };
    });
}

/**
 * The font families that `html` (a page's markup, with its <style> elements) gives the style
 * `styleId`, from every rule whose selector names the class `<styleId>-style`. Quotes around a
 * family and any fallback after a comma are dropped.
 */
function styleFontFamilies(html: string, styleId: string): string[] {
    const rule = new RegExp(
        `\\.${styleId}-style\\b[^{]*\\{[^}]*?font-family:\\s*([^;}!]+)`,
        "g",
    );
    return [
        ...new Set(
            [...html.matchAll(rule)].map((m) =>
                m[1]
                    .split(",")[0]
                    .trim()
                    .replace(/^["']|["']$/g, ""),
            ),
        ),
    ];
}

/** Whether `bytes` start as a font file does: TrueType, OpenType, WOFF or WOFF2. */
function looksLikeFontFile(bytes: Buffer): boolean {
    if (bytes.length < 4) return false;
    const tag = bytes.subarray(0, 4);
    return (
        tag.equals(Buffer.from([0, 1, 0, 0])) ||
        ["OTTO", "true", "wOFF", "wOF2"].includes(tag.toString("latin1"))
    );
}

/**
 * Expect a publication's files to carry `font`: its fonts.css has an @font-face rule for the font,
 * every such rule points to a file that the publication holds and that is a font file, one of
 * its pages gives FONT_STYLE that font, and every page that does links that fonts.css. `files` maps each file's path in the publication to its
 * bytes; `fontsCssPath` is where its fonts.css is; `isPage` picks out its pages' markup.
 */
function expectPublicationCarriesFont(
    what: string,
    files: Map<string, Buffer>,
    fontsCssPath: string,
    isPage: (path: string) => boolean,
    font: string,
): void {
    const fontsCss = files.get(fontsCssPath);
    expect(
        fontsCss,
        `The ${what} should have a ${fontsCssPath}. It has: ${[...files.keys()].join(", ")}.`,
    ).toBeDefined();
    const faces = parseFontFaces(
        fontsCss!.toString("utf8"),
        `the ${what}'s ${fontsCssPath}`,
    ).filter((face) => face.family === font);
    expect(
        faces.length,
        `The ${what}'s ${fontsCssPath} should have an @font-face rule for ${font}. It has: ` +
            `${fontsCss!.toString("utf8")}`,
    ).toBeGreaterThan(0);
    const cssFolder = fontsCssPath.includes("/")
        ? fontsCssPath.substring(0, fontsCssPath.lastIndexOf("/") + 1)
        : "";
    for (const face of faces) {
        const path = resolveRelative(cssFolder, decodeURIComponent(face.src));
        const bytes = files.get(path);
        expect(
            bytes,
            `The ${what}'s @font-face rule for ${font} points to ${face.src}, which should be in ` +
                `the ${what} as ${path}. It has: ${[...files.keys()].join(", ")}.`,
        ).toBeDefined();
        expect(
            looksLikeFontFile(bytes!),
            `${path} in the ${what} should be a font file, but it starts with ` +
                `${bytes!.subarray(0, 4).toString("hex")}.`,
        ).toBe(true);
    }
    const pagesWithFont = [...files.entries()]
        .filter(([path]) => isPage(path))
        .map(([path, bytes]) => ({ path, html: bytes.toString("utf8") }))
        .filter((p) => styleFontFamilies(p.html, FONT_STYLE).includes(font));
    expect(
        pagesWithFont.length,
        `A page of the ${what} should give the ${FONT_STYLE} style the font ${font}.`,
    ).toBeGreaterThan(0);
    // A reader without the font gets it only through a page that loads the fonts.css checked above.
    for (const { path, html } of pagesWithFont) {
        const pageFolder = path.includes("/")
            ? path.substring(0, path.lastIndexOf("/") + 1)
            : "";
        const linked = stylesheetLinks(html).map((href) =>
            resolveRelative(pageFolder, decodeURIComponent(href)),
        );
        expect(
            linked,
            `${path} in the ${what} gives ${FONT_STYLE} the font ${font}, so it should link ` +
                `${fontsCssPath}. It links: ${linked.join(", ")}.`,
        ).toContain(fontsCssPath);
    }
}

/** The href of each stylesheet <link> in `html`, without any query or fragment. */
function stylesheetLinks(html: string): string[] {
    return [...html.matchAll(/<link\b[^>]*>/gi)]
        .map((m) => m[0])
        .filter((tag) => /\brel\s*=\s*["']?stylesheet/i.test(tag))
        .map((tag) => /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1])
        .filter((href): href is string => !!href)
        .map((href) => href.replace(/[?#].*$/, ""));
}

/** `relative` resolved against `folder` ("css/" with "../fonts/x.ttf" is "fonts/x.ttf"). */
function resolveRelative(folder: string, relative: string): string {
    const parts = folder.split("/").filter(Boolean);
    for (const part of relative.split("/")) {
        if (part === "..") parts.pop();
        else if (part !== "." && part !== "") parts.push(part);
    }
    return parts.join("/");
}

/** The files of a zip, by their paths in it. */
function zipFiles(entries: IArchiveEntry[]): Map<string, Buffer> {
    return new Map(entries.map((entry) => [entry.name, entry.content]));
}

/** The one file of `harvested` whose path matches `pattern`. */
function onlyHarvestedFile(
    harvested: IHarvestedBook,
    pattern: RegExp,
    what: string,
): string {
    const matches = harvested.files.filter((path) => pattern.test(path));
    expect(
        matches,
        `The harvester should have made one ${what} in ${harvested.folderUrl}. It made: ` +
            `${harvested.files.join(", ")}.`,
    ).toHaveLength(1);
    return matches[0];
}

/**
 * The first of HARVESTER_FONTS that Bloom offers on this machine, or undefined when it offers none.
 * Bloom's font list (fonts/names) is the one the Format dialog offers.
 */
async function findHarvesterFont(page: Page): Promise<string | undefined> {
    const names = (await apiGetJson<{ fonts: string[] }>(page, "fonts/names"))
        .fonts;
    return HARVESTER_FONTS.find((font) => names.includes(font));
}

/**
 * Open the book whose record is `objectId` in the sandbox website's reader, in a browser of the
 * test's own, turn to the page with PAGE_TEXT, and expect the reader to have loaded `font` from a
 * font file in the book's harvested bloomdigital folder and to give the text that font first.
 * Only an @font-face font is in document.fonts, so a "loaded" one there is the book's own font
 * file, which the browser fetches only to draw text with it, even where `font` is installed.
 */
async function expectReaderDrawsTextInBookFont(
    objectId: string,
    harvested: IHarvestedBook,
    font: string,
): Promise<void> {
    // The machine's Google Chrome: the e2e jobs download no Playwright browser, since every other
    // test attaches to Bloom's WebView2, and GitHub's Windows runners come with Chrome.
    const browser = await chromium.launch({ channel: "chrome" });
    try {
        // Headless Chromium names itself HeadlessChrome in its user agent; give the one of an
        // ordinary Chrome, as a reader's browser sends.
        const context = await browser.newContext({
            userAgent:
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) " +
                `Chrome/${browser.version()} Safari/537.36`,
        });
        const reader = await context.newPage();
        const fontFiles: string[] = [];
        reader.on("response", (response) => {
            if (/\.(ttf|otf|woff2?)(\?|$)/i.test(response.url()))
                fontFiles.push(decodeURIComponent(response.url()));
        });
        const readUrl = `https://dev.bloomlibrary.org/player/${objectId}`;
        await reader.goto(readUrl, { timeout: slowed(60000) });
        const player = reader.frameLocator('iframe[src*="bloomplayer.htm"]');
        // The reader keeps the neighboring pages in the document too, so only the active slide is
        // the page that it shows.
        const text = player
            .locator(".swiper-slide-active .bloom-page .bloom-editable", {
                hasText: PAGE_TEXT,
            })
            .first();
        // The reader opens on the cover; turn pages until the one with the text shows.
        await expect(async () => {
            if (!(await text.isVisible()))
                await player.locator(".swiper-button-next").click();
            await expect(text).toBeVisible({ timeout: slowed(1000) });
        }, `${readUrl} should come to a page that shows "${PAGE_TEXT}".`).toPass(
            { timeout: slowed(60000) },
        );

        await expect
            .poll(
                () =>
                    text.evaluate(
                        (_, family) =>
                            [...document.fonts]
                                .filter(
                                    (face) =>
                                        face.family.replace(
                                            /^["']|["']$/g,
                                            "",
                                        ) === family,
                                )
                                .map((face) => face.status),
                        font,
                    ),
                {
                    message: `The reader at ${readUrl} should have loaded the book's @font-face font ${font}.`,
                    timeout: slowed(30000),
                },
            )
            .toContain("loaded");
        const bookFonts = `${harvested.folderUrl}bloomdigital/`;
        expect(
            fontFiles.filter((url) => url.startsWith(bookFonts)),
            `The reader should have fetched a font file from ${bookFonts}. It fetched: ${fontFiles.join(", ")}.`,
        ).not.toHaveLength(0);
        const firstFamily = await text.evaluate((element) =>
            getComputedStyle(element.querySelector("p") ?? element)
                .fontFamily.split(",")[0]
                .trim()
                .replace(/^["']|["']$/g, ""),
        );
        expect(
            firstFamily,
            `The reader should give "${PAGE_TEXT}" the font ${font} first.`,
        ).toBe(font);
    } finally {
        await browser.close();
    }
}

test.describe("a font that the harvester has, uploaded to dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("the harvested ePUB and BloomPUB embed a font that the harvester has, applied through a style [Test Case ID 139]", async ({
        page,
        step,
    }) => {
        skipIfNoLibraryPassword();
        const font = await findHarvesterFont(page);
        test.skip(
            !font,
            `This machine has none of the fonts that the sandbox's harvester has (${HARVESTER_FONTS.join(", ")}), ` +
                "so Bloom cannot offer one in the Format dialog. Install one of them to run this test.",
        );
        // One real upload and one harvest.
        test.setTimeout(slowed(600000) + slowed(900000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        await step(
            `Make a book whose page text is in a new style with the font ${font}`,
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                await typeInGroup(page, ".bookTitle", LANG, BOOK_TITLE);
                await addPage(page, "Just Text", 1);
                const [contentPage] = await getContentPages(page);
                await goToPage(page, contentPage.id);
                await typeInGroup(page, GROUP, LANG, PAGE_TEXT);
                await clickInGroup(page, GROUP, LANG);
                await scrollFormatGearIntoView(page);
                await openFormatDialog(page);
                await showFormatDialogTab(page, "styleName");
                await createStyle(page, FONT_STYLE);
                expect(await getStyleIdShown(page)).toBe(FONT_STYLE);
                await showFormatDialogTab(page, "characters");
                await chooseFont(page, font!);
                await closeFormatDialog(page);
                await waitForSnapshotStreamIdle(page);
            },
        );

        await step("Upload the book to dev.bloomlibrary.org", async () => {
            // Leaving Edit for Publish saves the book.
            await openPublishToWeb(page);
            await clickToFixMissingItem(page, "Copyright");
            await setCopyrightHolder(page, "Bloom Automated Test");
            await acceptAllAgreements(page);
            await uploadBookForReal(page);
        });

        const harvestedRecord = await step(
            "The harvester finishes with the book, and harvesting succeeds",
            async () => {
                const books = await findBooksUploadedBy(login!, BOOK_TITLE);
                expect(
                    books,
                    `The sandbox should have one record titled "${BOOK_TITLE}" after the upload.`,
                ).toHaveLength(1);
                const record = await waitForHarvestToFinish(
                    books[0].bookInstanceId,
                );
                expect(
                    record.harvestState,
                    `The harvester should have finished "${BOOK_TITLE}" without failing.`,
                ).toBe("Done");
                return {
                    objectId: record.objectId,
                    uploadBaseUrl: await getLatestUploadBaseUrl(record),
                };
            },
        );
        if (!harvestedRecord)
            throw new Error("The harvest step returned no book record.");
        const { objectId, uploadBaseUrl } = harvestedRecord;
        if (!uploadBaseUrl)
            throw new Error("The harvest step returned no upload folder.");

        const harvested = await step(
            "List what the harvester made from the upload",
            () => listHarvestedBookFiles(uploadBaseUrl),
        );
        if (!harvested) throw new Error("The listing step returned nothing.");

        await step(`The harvested ePUB embeds ${font}`, async () => {
            const path = onlyHarvestedFile(
                harvested,
                /^epub\/[^/]+\.epub$/,
                "ePUB",
            );
            const files = zipFiles(
                readZip(await fetchHarvestedBookFile(harvested, path)),
            );
            // EpubMaker writes the fonts' @font-face rules into the content folder's css/fonts.css.
            const fontsCss = [...files.keys()].find((p) =>
                /(^|\/)css\/fonts\.css$/.test(p),
            );
            expect(
                fontsCss,
                `The harvested ePUB should have a css/fonts.css. It has: ${[...files.keys()].join(", ")}.`,
            ).toBeDefined();
            expectPublicationCarriesFont(
                "harvested ePUB",
                files,
                fontsCss!,
                (p) => p.endsWith(".xhtml"),
                font!,
            );
        });

        await step(`The harvested BloomPUB embeds ${font}`, async () => {
            const path = onlyHarvestedFile(
                harvested,
                /^[^/]+\.bloompub$/,
                "BloomPUB",
            );
            const files = zipFiles(
                readZip(await fetchHarvestedBookFile(harvested, path)),
            );
            expectPublicationCarriesFont(
                "harvested BloomPUB",
                files,
                "fonts.css",
                (p) => !p.includes("/") && p.endsWith(".htm"),
                font!,
            );
        });

        await step(
            `What the website's reader shows (bloomdigital) carries ${font}`,
            async () => {
                const prefix = "bloomdigital/";
                const files = new Map<string, Buffer>();
                for (const path of harvested.files.filter(
                    (p) =>
                        p.startsWith(prefix) &&
                        /\.(css|htm|ttf|otf|woff2?)$/i.test(p),
                ))
                    files.set(
                        path.substring(prefix.length),
                        await fetchHarvestedBookFile(harvested, path),
                    );
                expectPublicationCarriesFont(
                    "harvested bloomdigital folder",
                    files,
                    "fonts.css",
                    (p) => !p.includes("/") && p.endsWith(".htm"),
                    font!,
                );
            },
        );

        await step(
            `The book as uploaded, which a download gives a machine without the font, still names ${font}`,
            async () => {
                expect(
                    styleFontFamilies(
                        await fetchUploadedBookHtml(uploadBaseUrl),
                        FONT_STYLE,
                    ),
                    `The uploaded book's ${FONT_STYLE} style should name the font ${font}.`,
                ).toContain(font);
            },
        );

        await step(
            `The website's reader draws the text in the book's own ${font}`,
            () => expectReaderDrawsTextInBookFont(objectId, harvested, font!),
        );
    });
});
