// Look at uploaded books the way a person does: on the sandbox website, dev.bloomlibrary.org, in a
// browser of the test's own. helpers/bloomLibraryServer.ts reads the same books from the server's
// records and the uploaded files; this reads what the website makes of them, so a test can check
// what a person checking an upload on Bloom Library would see.
//
// The browser is the machine's Google Chrome: the e2e jobs download no Playwright browser, since
// every other test attaches to Bloom's WebView2, and GitHub's Windows runners come with Chrome.

import { chromium, expect, type Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import {
    harvesterFolderOfUpload,
    type IBookOnServer,
} from "./bloomLibraryServer";

const SANDBOX_SITE = "https://dev.bloomlibrary.org";

// The website's colours for a feature icon (BloomLibrary2's theme.tsx): a feature that the book has
// is drawn in Bloom blue, and every other feature in gray.
const FEATURE_PRESENT_FILL = "#1a818f";
const FEATURE_ABSENT_FILL = "#DDD";
// The link of each feature that a book's page shows, present or not (BloomLibrary2's
// FeatureHelper.tsx: each feature's collectionHref, or its featureKey when it has none).
const ALL_FEATURE_LINKS = [
    "/talking-books",
    "/blind",
    "/motion",
    "/sign-language",
    "/activities",
];

/**
 * Run `look` with a page in a fresh browser that has no Bloom Library login, as any reader has, and
 * close the browser afterwards.
 */
export async function withSandboxWebsite<T>(
    look: (page: Page) => Promise<T>,
): Promise<T> {
    const browser = await chromium.launch({ channel: "chrome" });
    try {
        // The website shows its English labels to an English browser, and the checks below find the
        // features by their English caption.
        const context = await browser.newContext({ locale: "en-US" });
        return await look(await context.newPage());
    } finally {
        await browser.close();
    }
}

/** What a book's page on the website should show. */
export interface IExpectedBookPage {
    title: string;
    /** The language codes of the book's languages, such as "en". */
    languages: string[];
    /**
     * The links of the features that the page should show as the book's (BloomLibrary2's
     * FeatureHelper: "/talking-books", "/blind", "/motion", "/sign-language", "/activities"). Empty
     * for a book with none of them.
     */
    featureLinks: string[];
}

/**
 * Open `book`'s page on the sandbox website and expect it to show the book as `expected` says: its
 * title, a cover picture that is this book's thumbnail and that loaded, a link for each of its
 * languages, and its features marked as present and no others.
 *
 * The cover is the thumbnail that Bloom uploaded until the sandbox's harvester has made its own,
 * and the harvester's afterwards (BloomLibrary2's Book.getThumbnailUrl), so either one passes: the
 * harvester may finish between reading the record and loading the page.
 */
export async function expectBookPageOnSandboxWebsite(
    page: Page,
    book: IBookOnServer,
    expected: IExpectedBookPage,
): Promise<void> {
    const url = `${SANDBOX_SITE}/book/${book.objectId}`;
    await page.goto(url, { timeout: slowed(60000) });
    const header = page.locator("#left-side");
    await expect(
        header.locator("h1"),
        `${url} should show the book's title.`,
    ).toHaveText(expected.title, { timeout: slowed(30000) });

    const cover = header.locator("img");
    const harvesterFolder = harvesterFolderOfUpload(book.baseUrl);
    const coverSources = [`${book.baseUrl}thumbnail-256.png`];
    if (harvesterFolder)
        coverSources.push(`${harvesterFolder}/thumbnails/thumbnail-256.png`);
    await expect(cover, `${url} should show a cover picture.`).toHaveAttribute(
        "src",
        /./,
        { timeout: slowed(30000) },
    );
    expect(
        coverSources,
        `${url} should show the book's own thumbnail as its cover.`,
    ).toContain((await cover.getAttribute("src"))!.split("?")[0]);
    await expect
        .poll(
            () =>
                cover.evaluate(
                    (img: HTMLImageElement) => img.complete && img.naturalWidth,
                ),
            {
                message: `The cover picture on ${url} should have loaded.`,
                timeout: slowed(30000),
            },
        )
        .toBeGreaterThan(0);

    await expect
        .poll(
            () =>
                header
                    .locator("li a[href^='/language:']")
                    .evaluateAll((links) =>
                        links.map((link) => link.getAttribute("href")).sort(),
                    ),
            {
                message: `${url} should list a link for each of the book's languages, and no others.`,
                timeout: slowed(30000),
            },
        )
        .toEqual(expected.languages.map((code) => `/language:${code}`).sort());

    // The Features group is a caption over a row of links, one per feature, each an icon.
    const featureIcons = page.locator(
        "div:has(> div > span:text-is('Features')) > div > a > svg",
    );
    // Sanity check: the group shows the website's whole set of features, so an empty list of
    // present features below means the book has none, not that some icons are missing.
    await expect(
        featureIcons,
        `${url} should show its Features group, with an icon for each feature.`,
    ).toHaveCount(ALL_FEATURE_LINKS.length, { timeout: slowed(30000) });
    const shown = await featureIcons.evaluateAll((icons) =>
        icons.map((icon) => ({
            link: icon.parentElement!.getAttribute("href"),
            fill: icon.getAttribute("fill"),
        })),
    );
    expect(
        shown.map((icon) => icon.link).sort(),
        `${url} should show an icon for each of the website's features.`,
    ).toEqual([...ALL_FEATURE_LINKS].sort());
    for (const icon of shown)
        expect(
            [FEATURE_PRESENT_FILL, FEATURE_ABSENT_FILL],
            `The ${icon.link} feature icon on ${url} should be drawn in the website's colour for a feature present or absent.`,
        ).toContain(icon.fill);
    expect(
        shown
            .filter((icon) => icon.fill === FEATURE_PRESENT_FILL)
            .map((icon) => icon.link)
            .sort(),
        `${url} should mark exactly the book's own features as present.`,
    ).toEqual([...expected.featureLinks].sort());
}
