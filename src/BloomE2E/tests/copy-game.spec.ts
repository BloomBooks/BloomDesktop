// Copy Game and Paste Game in the page menu (BL-17588). A game can have several pages: a menu, a page to
// play, a page of Game Media, an ending. Copy Page takes one of them, as for any page. Copy Game takes
// them all, and shows only on a page whose game has other pages. What is pasted is a game of its own,
// whose menu leads to its own page to play, in the same book and in another.
//
// What becomes of scripts, themes, levels, scores and single pages is tested in CopyGameTests.cs.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    addPageAndGetId,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { makeBookWithGamePage } from "../helpers/games";
import {
    getPageIds,
    pageListFrame,
    pageMenuItem,
    runPageMenuCommand,
    selectPage,
    waitForPageCount,
    waitForPageMenuCommandEnabled,
} from "../helpers/pageThumbnails";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "copy-game",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** A page of a game in the book's file. */
interface ISavedGamePage {
    id: string;
    game: string;
    kind: "menu" | "media" | "play";
    /** The ids of the pages to which its buttons lead. */
    links: string[];
}

async function readGamePages(
    page: Page,
    bookFolder: string,
): Promise<ISavedGamePage[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return Array.from(
            dom.querySelectorAll(".bloom-page[data-game]"),
            (p) => {
                let kind: "menu" | "media" | "play" = "menu";
                if (p.classList.contains("bloom-game-media-page"))
                    kind = "media";
                else if (p.hasAttribute("data-activity")) kind = "play";
                return {
                    id: p.id,
                    game: p.getAttribute("data-game")!,
                    kind,
                    links: Array.from(
                        p.querySelectorAll('[data-href^="#"]'),
                        (link) => link.getAttribute("data-href")!.slice(1),
                    ),
                };
            },
        );
    }, html);
}

/** The three pages are one game, and the button of its menu leads to its own page to play. */
function expectWholeGame(pages: ISavedGamePage[], what: string): void {
    expect(
        pages.map((p) => p.kind),
        `${what}: its pages, in order`,
    ).toEqual(["play", "media", "menu"]);
    expect(
        new Set(pages.map((p) => p.game)).size,
        `${what}: its pages are in one game`,
    ).toBe(1);
    expect(pages[2].links, `${what}: where its menu leads`).toEqual([
        pages[0].id,
    ]);
}

async function pasteGameAfter(page: Page, pageId: string): Promise<void> {
    const before = (await getPageIds(page)).length;
    await selectPage(page, pageId);
    await runPageMenuCommand(page, pageId, "Paste Game");
    await waitForPageCount(page, before + 3);
}

test("a whole game is copied within its book and to another, and each copy is a game of its own", async ({
    page,
}) => {
    const source = await makeBookWithGamePage(page, "Drag Images to Targets");
    await addPage(page, "Game Media", 1, "Games");
    const menuId = await addPageAndGetId(page, "Game Menu", "Games");

    await selectPage(page, menuId);
    await runPageMenuCommand(page, menuId, "Copy Game");
    await waitForPageMenuCommandEnabled(page, menuId, "Paste Game");
    await pageListFrame(page).locator("#menuIconHolder").click();
    await expect(pageMenuItem(page, "Paste Game")).toBeVisible();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await expect(
        pageMenuItem(page, "Paste Page"),
        "There is one Paste command, named after what was copied",
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Pasted from the first page of the game, the copy still goes after the last one.
    await pasteGameAfter(page, source.gamePageId);
    await switchTab(page, "collection");
    const inSource = await readGamePages(page, source.bookFolder);
    expect(inSource).toHaveLength(6);
    expectWholeGame(inSource.slice(0, 3), "the original");
    expectWholeGame(inSource.slice(3), "the copy in the same book");
    expect(inSource[0].id).toBe(source.gamePageId);
    expect(inSource[3].game).not.toBe(inSource[0].game);

    const otherFolder = await makeBookFromTemplate(page, "Basic Book");
    const ordinaryId = await addPageAndGetId(page, "Basic Text & Image");
    await pasteGameAfter(page, ordinaryId);

    // An ordinary page is in no game, and copying it brings Paste Page back.
    await selectPage(page, ordinaryId);
    await runPageMenuCommand(page, ordinaryId, "Copy Page");
    await waitForPageMenuCommandEnabled(page, ordinaryId, "Paste Page");
    await pageListFrame(page).locator("#menuIconHolder").click();
    await expect(pageMenuItem(page, "Paste Page")).toBeVisible();
    await expect(pageMenuItem(page, "Copy Game")).toHaveCount(0);
    await expect(pageMenuItem(page, "Paste Game")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await switchTab(page, "collection");
    const inOther = await readGamePages(page, otherFolder);
    expectWholeGame(inOther, "the copy in another book");
    expect(inSource.map((p) => p.id)).not.toContain(inOther[0].id);
});
