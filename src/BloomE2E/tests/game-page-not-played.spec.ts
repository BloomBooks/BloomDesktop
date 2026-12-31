// A page that is not played, such as an explanation of how to play, can be part of a game (BL-17588). The
// Game tool is in the toolbox on an ordinary page of a book that has a game. There the author puts the page
// in the game, which gives it the things to drag onto such a page, and takes it out again.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { addPageAndGetId, goToPage } from "../helpers/bookMaking";
import { bookHtmlPath } from "../helpers/bookHtml";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { makeBookWithGamePage } from "../helpers/games";
import {
    expandToolByHeader,
    getExpandedTool,
    getShownTools,
    toolboxFrame,
} from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "game-page-not-played",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test("an ordinary page goes into a game of the book, and out of it again", async ({
    page,
}) => {
    const { bookFolder, gamePageId } = await makeBookWithGamePage(
        page,
        "Multiple Choice with Text",
    );
    const pageId = await addPageAndGetId(page, "Basic Text & Image");
    await goToPage(page, pageId);

    await expect
        .poll(() => getShownTools(page), {
            message:
                "The toolbox should have the Game tool, because the book has a game",
        })
        .toContain("game");
    expect(
        await getExpandedTool(page),
        "The Game tool should not open by itself on an ordinary page",
    ).not.toBe("game");

    await expandToolByHeader(page, "game");
    const toolbox = toolboxFrame(page);
    const scoreItem = toolbox.getByTestId("palette-score-picture");
    const chooser = toolbox.locator('[role="combobox"]').first();
    await expect(chooser).toHaveText("None");
    await expect(scoreItem).toBeHidden();

    const readGameOf = (id: string) =>
        new RegExp(`<div[^>]*\\bid="${id}"[^>]*>`)
            .exec(fs.readFileSync(bookHtmlPath(bookFolder), "utf8"))?.[0]
            .match(/\bdata-game="([^"]*)"/)?.[1];
    const choose = async (name: string) => {
        await chooser.click();
        await toolbox.getByRole("option", { name, exact: true }).click();
        await expect(chooser).toHaveText(name);
    };

    await choose("Game 1");
    await expect(scoreItem).toBeVisible();
    await expect
        .poll(() => readGameOf(pageId), {
            message: "The saved page should name the game of the game page",
        })
        .toBe(readGameOf(gamePageId));
    expect(readGameOf(gamePageId), "sanity check").toBeTruthy();
    // The page may load again after the change, and the author goes on in the same tool.
    await expect.poll(() => getExpandedTool(page)).toBe("game");
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

    await choose("None");
    await expect(scoreItem).toBeHidden();
    await expect
        .poll(() => readGameOf(pageId), {
            message: "The saved page should name no game any more",
        })
        .toBeUndefined();
});
