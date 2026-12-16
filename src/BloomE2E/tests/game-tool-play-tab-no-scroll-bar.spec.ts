// The Game tool's panel has no scroll bar while a drag game page shows its Play tab (BL-15301). In
// Play the panel holds only a short line ("Try it out!"), which fits with room to spare, but it
// used to get a scroll bar anyway: the line's margin, together with the negative margin of the
// toolbox's accordion, made the panel's content a few pixels taller than the panel.
//
// The panel that scrolls is the tool's accordion details (ToolboxRoot.tsx gives it overflow: auto);
// the accordion parts around it hide their overflow instead. The browser gives that panel a scroll
// bar exactly when its content is taller or wider than the panel, so the test reads the panel's
// scroll size against its client size once the Play tab is showing and the toolbox has settled.
//
// Automates the manual test "BL-15301 - Game Tool panel scroll bar" (Test Case ID 716).

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { clickGameTab, makeBookWithGamePage } from "../helpers/games";
import { waitForClickToSettle } from "../helpers/realClick";
import { expectExpandedTool, toolboxFrame } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "game-tool-play-tab-no-scroll-bar",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The Game tool's panel in the toolbox: the accordion details that scroll when the tool's controls do not fit. */
function gameToolPanel(page: Page): Locator {
    return toolboxFrame(page).locator(
        '.MuiAccordionDetails-root:has(> [data-toolid="game"])',
    );
}

/** How much a panel's content needs against the room the panel gives it, and whether it scrolls. */
interface IPanelFit {
    overflowY: string;
    overflowX: string;
    scrollHeight: number;
    clientHeight: number;
    scrollWidth: number;
    clientWidth: number;
}

/** Read how `panel`'s content fits in it. */
async function readPanelFit(panel: Locator): Promise<IPanelFit> {
    return panel.evaluate((e) => {
        const style = getComputedStyle(e);
        return {
            overflowY: style.overflowY,
            overflowX: style.overflowX,
            scrollHeight: e.scrollHeight,
            clientHeight: e.clientHeight,
            scrollWidth: e.scrollWidth,
            clientWidth: e.clientWidth,
        };
    });
}

test("The Game tool's panel has no scroll bar in the Play tab of a drag game [Test Case ID 716]", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeBookWithGamePage(page, "Match Word with Image");
    await expectExpandedTool(
        page,
        "game",
        "test setup: the Game tool should be expanded on the game page",
    );

    await clickGameTab(page, "Play");

    const panel = gameToolPanel(page);
    const playInstructions = await getUiString(
        page,
        "EditTab.Toolbox.DragActivity.TestInstructions",
        "Try it out!",
    );
    await expect(
        panel,
        "The Game tool's panel never showed what it shows in the Play tab.",
    ).toContainText(playInstructions, { timeout: slowed(15000) });
    await waitForClickToSettle(toolboxFrame(page));

    const fit = await readPanelFit(panel);
    // The panel must be one that would show a scroll bar if its content did not fit, or the
    // comparison below could not fail.
    expect(
        fit.overflowY,
        "test setup: the Game tool's panel should scroll vertically when its content does not fit",
    ).toBe("auto");
    expect(
        fit.overflowX,
        "test setup: the Game tool's panel should scroll sideways when its content does not fit",
    ).toBe("auto");
    expect(
        fit.clientHeight,
        "test setup: the Game tool's panel should be expanded to a height that can hold its content",
    ).toBeGreaterThan(0);

    expect(
        fit.scrollHeight,
        `The Game tool's panel in Play is taller inside than out, so it shows a vertical scroll bar (${JSON.stringify(fit)}).`,
    ).toBeLessThanOrEqual(fit.clientHeight);
    expect(
        fit.scrollWidth,
        `The Game tool's panel in Play is wider inside than out, so it shows a horizontal scroll bar (${JSON.stringify(fit)}).`,
    ).toBeLessThanOrEqual(fit.clientWidth);
});
