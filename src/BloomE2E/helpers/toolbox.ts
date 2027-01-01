// The Edit tab's right-hand toolbox: showing and hiding it, and opening one of its tools.
//
// The toolbox is a drawer in the Edit tab's own document, not in the page being edited, and its
// tools live in an iframe of their own. Two quirks are absorbed here. The drawer is driven by a
// hidden check box (`#pure-toggle-right`), because the pure-drawer CSS builds the whole open/shut
// effect on that check box's state. A person opens the toolbox with the Tools tab at the right of
// Bloom's window, and closes it with that tab or with the X at its top right, which is the check
// box's label. And whether the drawer starts open is remembered per book (BookInfo
// ToolboxIsOpen), so a test that needs it open has to ask rather than assume.
//
// Nothing here turns a tool on through the toolbox's own "More..." check boxes. The toolbox shows
// only the tools a book has enabled, and for the tools a test wants, Bloom enables the tool itself
// when the page asks for it: clicking the canvas of a Canvas page expands the Canvas tool (see
// canvasElements.ts, openCanvasTool), and clicking a video box expands the Sign Language tool (see
// videos.ts). A test that goes through the page drives the same route a person does. The two
// exceptions are for tests whose subject is the toolbox itself: setToolTurnedOn is the journey
// route through the "More..." check boxes, and enableToolForBook is the fast setup route that
// posts the same setting they do.

import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { apiPost, getUiString } from "./api";
import { editBook } from "./bookMaking";
import { realClick, waitForClickToSettle } from "./realClick";
import { slowed } from "../fixtures/slowMode";
import { createRequire } from "node:module";

// toolIds.ts is product code in src/BloomBrowserUI, a CommonJS package, and this suite runs as ES
// modules (BloomE2E's package.json), so a static import cannot see its named exports. It is the one
// place that knows how a tool's id is spelled in the book's saved settings.
const { toCanonicalToolId, toPersistedToolName } = createRequire(
    import.meta.url,
)(
    "../../BloomBrowserUI/bookEdit/toolbox/toolIds",
) as typeof import("../../BloomBrowserUI/bookEdit/toolbox/toolIds");

/** The tool ids Bloom's toolbox uses, as the accordion headers carry them in data-toolid. */
export type ToolId =
    | "canvas"
    | "game"
    | "signLanguage"
    | "talkingBook"
    | "decodableReader"
    | "leveledReader"
    | "bookSettings"
    | "settings"
    | "impairmentVisualizer"
    | "imageDescription"
    | "motion"
    | "music";

/** The check box the pure-drawer CSS reads to decide whether the toolbox is open. */
const TOOLBOX_CHECKBOX = "#pure-toggle-right";

/** The X at the top right of the toolbox, which is there only while the toolbox is open. */
const TOOLBOX_CLOSE = 'label.pure-toggle-label[for="pure-toggle-right"]';

/** The tab at the right of Bloom's window that opens and closes the toolbox. */
export const toolsTab = (page: Page): Locator => page.getByTestId("tools-tab");

/** True when the toolbox drawer is open. */
export async function isToolboxShowing(page: Page): Promise<boolean> {
    return page.evaluate((selector) => {
        const box = document.querySelector(selector) as HTMLInputElement | null;
        return !!box?.checked;
    }, TOOLBOX_CHECKBOX);
}

/**
 * Open the toolbox drawer, by clicking the Tools tab, and wait until it is open.
 * Does nothing when it is expanded already, so a test can call it without knowing what the book
 * remembered. Waits for the toolbox's frame too. Throws when Bloom is not showing the Edit tab, where
 * there is no toolbox at all.
 *
 * After switching to the Edit tab, call waitForEditablePage first: the tab comes up with the drawer
 * open, and shuts it a moment later when that is what the book remembers.
 */
export async function showToolbox(page: Page): Promise<Frame> {
    if ((await page.locator(TOOLBOX_CHECKBOX).count()) === 0)
        throw new Error(
            "There is no toolbox in this document, so Bloom is not showing the Edit tab.",
        );
    if (!(await isToolboxShowing(page))) {
        await toolsTab(page).click();
        await expect
            .poll(async () => isToolboxShowing(page), {
                timeout: slowed(30000),
                message: "Clicking the Tools tab did not open the toolbox.",
            })
            .toBe(true);
    }
    return waitForToolboxFrame(page);
}

/** Shut the toolbox drawer with its X, and wait until it is shut. Does nothing when it is shut already. */
export async function hideToolbox(page: Page): Promise<void> {
    if (!(await isToolboxShowing(page))) return;
    await page.locator(TOOLBOX_CLOSE).click();
    await expect
        .poll(async () => isToolboxShowing(page), {
            timeout: slowed(30000),
            message: "Clicking the X of the toolbox did not shut it.",
        })
        .toBe(false);
}

/**
 * Click the X of the toolbox with a real mouse click and wait only for the click to settle, not for
 * the toolbox to shut. For a test of whether the X responds at all, such as while a
 * game is being played and it is disabled.
 */
export async function pressToolboxX(page: Page): Promise<void> {
    await realClick(page.locator(TOOLBOX_CLOSE));
    await waitForClickToSettle(page);
}

/**
 * The iframe the toolbox's tools are drawn in. The frame exists whether or not the drawer is expanded,
 * so a caller that wants a control in it should showToolbox first.
 *
 * This looks once and throws when the frame is not there (yet); see waitForToolboxFrame.
 */
export function toolboxFrame(page: Page): Frame {
    const frame = page.frame({ name: "toolbox" });
    if (!frame)
        throw new Error(
            "There is no 'toolbox' frame, so Bloom is not showing the Edit tab. " +
                `Frames: ${page
                    .frames()
                    .map((f) => f.name() || "(main)")
                    .join(", ")}.`,
        );
    return frame;
}

/**
 * Wait until the toolbox's frame can be found by name, and return it.
 *
 * Playwright learns an iframe's name only when the iframe's document starts to load, which on a busy
 * machine can be seconds after the Edit tab becomes the active tab, and after the page's own frame
 * can be found.
 */
export async function waitForToolboxFrame(
    page: Page,
    timeoutMs = slowed(30000),
): Promise<Frame> {
    await expect
        .poll(() => page.frame({ name: "toolbox" }) !== null, {
            timeout: timeoutMs,
            message: "The Edit tab never loaded the toolbox into its frame.",
        })
        .toBe(true);
    return toolboxFrame(page);
}

/**
 * Wait for a tool's header to appear, and explain it in the toolbox's own terms if it never
 * does. A single count() here is a race: the toolbox renders its headers a moment after it
 * becomes visible, so a check that runs first sees nothing and reports a tool missing that is
 * about to arrive -- the error even listed the tool it claimed was absent.
 */
async function waitForToolHeader(
    page: Page,
    frame: Frame,
    tool: ToolId,
    extra = "",
): Promise<Locator> {
    const header = frame.locator(toolHeader(tool)).first();
    try {
        await header.waitFor({ state: "attached", timeout: slowed(30000) });
    } catch {
        throw new Error(
            `The toolbox is not offering the "${tool}" tool. It shows: ` +
                `${(await getShownTools(page)).join(", ") || "(nothing)"}.${extra}`,
        );
    }
    return header;
}

/**
 * Expand one of the tools the toolbox is showing, by clicking its accordion header the way a person
 * does (expandToolByHeader), and wait until the tool's own controls are showing. Opens the toolbox
 * drawer first if it is shut. Clicks nothing when the tool is the expanded tool already.
 *
 * The tool is found by the `data-toolid` its header carries, not by its heading text, which is
 * localized. Throws, naming the tools on offer, when the book has not got this tool; see the note
 * at the top of this file for how a tool gets turned on.
 */
export async function expandTool(
    page: Page,
    tool: ToolId,
    controlsSelector: string,
): Promise<Frame> {
    const frame = await expandToolByHeader(
        page,
        tool,
        " A tool is offered only once the book has it on; the page it belongs to turns it" +
            " on when clicked.",
    );
    await frame
        .locator(controlsSelector)
        .first()
        .waitFor({ state: "visible", timeout: slowed(30000) });
    return frame;
}

/**
 * Which tool the toolbox thinks the page in front of us belongs to: the tool a loading page says
 * it requires, if it has said so, and otherwise the expanded tool.
 *
 * This is not one of the four words the toolbox's own vocabulary defines (see toolboxState.ts),
 * and it is deliberately not readable from the page: it is what decides whether the Talking Book
 * tool may put its highlight and audio on a page that belongs to the Game tool (BL-14434), and
 * the page looks the same either way. The toolbox bundle exports it for exactly this.
 */
export async function getEffectiveToolForPage(
    page: Page,
): Promise<string | undefined> {
    return toolboxFrame(page).evaluate(() =>
        (
            window as unknown as {
                toolboxBundle: {
                    getTheOneToolbox: () =>
                        | {
                              getEffectiveToolIdForTests: () =>
                                  | string
                                  | undefined;
                          }
                        | undefined;
                };
            }
        ).toolboxBundle
            .getTheOneToolbox()
            ?.getEffectiveToolIdForTests(),
    );
}

/** Which tools the toolbox is showing, by the `data-toolid` each accordion header carries. */
export async function getShownTools(page: Page): Promise<string[]> {
    return toolboxFrame(page)
        .locator(".MuiAccordionSummary-root [data-toolid]")
        .evaluateAll((headers) =>
            headers.map((header) => header.getAttribute("data-toolid") ?? ""),
        );
}

/**
 * The name of the tool the toolbox has expanded, as its header shows it, e.g.
 * "Talking Book Tool", or undefined when nothing is expanded.
 */
export async function getExpandedToolName(
    page: Page,
): Promise<string | undefined> {
    const expandedHeader = toolboxFrame(page).locator(
        '.MuiAccordionSummary-root[aria-expanded="true"]',
    );
    if ((await expandedHeader.count()) === 0) return undefined;
    return (await expandedHeader.first().innerText()).trim();
}

/**
 * One tool's accordion header in the toolbox, found by the `data-toolid` it carries, so in any UI
 * language. For a test that reads what the header shows, such as the tool's localized name.
 */
export function toolHeaderLocator(page: Page, tool: ToolId): Locator {
    return toolboxFrame(page).locator(toolHeader(tool)).first();
}

/** The selector for one tool's accordion header, by the `data-toolid` it carries. */
function toolHeader(tool: ToolId): string {
    return `.MuiAccordionSummary-root:has([data-toolid="${tool}"])`;
}

/**
 * The tool the toolbox has expanded, by the `data-toolid` its header carries, e.g.
 * "talkingBook", or undefined when nothing is expanded. getExpandedToolName reads the header's
 * localized text instead.
 */
export async function getExpandedTool(page: Page): Promise<ToolId | undefined> {
    const icon = toolboxFrame(page).locator(
        '.MuiAccordionSummary-root[aria-expanded="true"] [data-toolid]',
    );
    if ((await icon.count()) === 0) return undefined;
    return ((await icon.first().getAttribute("data-toolid")) ?? undefined) as
        | ToolId
        | undefined;
}

/**
 * Wait until the toolbox has finished reacting to what just happened in it (waitForClickToSettle
 * in the toolbox's own document). This is for a test that has to show a click changed NOTHING,
 * where there is no new state to wait for.
 */
async function waitForToolboxToSettle(page: Page): Promise<void> {
    await waitForClickToSettle(toolboxFrame(page));
}

/**
 * Click one of the toolbox's tool headers, the way a person does, whether or not that
 * tool is already expanded, and wait for the toolbox to settle. expandTool is the route for "expand
 * this tool"; this is for a test whose subject is what the click itself does, such as clicking
 * the header of the tool that is already expanded. Throws, naming the tools on offer, when the
 * toolbox is not offering this one, with `extra` added to that message.
 */
export async function clickToolHeader(
    page: Page,
    tool: ToolId,
    extra = "",
): Promise<void> {
    const frame = await showToolbox(page);
    const header = await waitForToolHeader(page, frame, tool, extra);
    await header.click();
    await waitForToolboxToSettle(page);
}

/**
 * Press a tool's header with a real mouse click and wait only for the toolbox to settle, not for
 * anything to change. For a test of whether the toolbox responds at all, such as while a game is
 * being played and the toolbox is disabled (inert, so a Playwright click would wait for it to be
 * clickable and time out).
 */
export async function pressToolHeader(page: Page, tool: ToolId): Promise<void> {
    const frame = await showToolbox(page);
    const header = await waitForToolHeader(page, frame, tool);
    await realClick(header);
    await waitForToolboxToSettle(page);
}

/**
 * Expand one of the tools the toolbox is showing, by clicking its accordion header the way a person
 * does, and wait until the toolbox reports it as the expanded one. Opens the toolbox drawer first if
 * it is shut, and does nothing but return when the tool is expanded already. `extra` is added to
 * the error when the toolbox does not offer the tool.
 *
 * Whether the tool is expanded is read from its header, not from whether its controls are
 * visible: a panel that the toolbox is collapsing, because another tool was just expanded, keeps
 * its controls visible until its animation ends, so a tool just left would pass for expanded.
 *
 * Use this rather than expandTool() when the tool has no panel selector worth naming: it waits on
 * the toolbox's own answer to "which tool is expanded?" instead of on one control inside the panel.
 */
export async function expandToolByHeader(
    page: Page,
    tool: ToolId,
    extra = "",
): Promise<Frame> {
    const frame = await showToolbox(page);
    if ((await getExpandedTool(page)) === tool) return frame;
    await clickToolHeader(page, tool, extra);
    await expectExpandedTool(
        page,
        tool,
        `Clicking the "${tool}" header did not make it the expanded tool.`,
    );
    return frame;
}

/**
 * Expand a tool (expandToolByHeader) and press the "Help" link at the bottom of its panel, which
 * asks Bloom to open the tool's help topic. The link is the help link (an anchor to Bloom's help
 * API) in that tool's own panel (the accordion's div with the tool's data-toolid, so a panel
 * still closing after the last tool cannot answer) with the label Common.Help, in the UI's
 * language; a help icon inside a panel has no such label.
 */
export async function clickToolHelpLink(
    page: Page,
    tool: ToolId,
): Promise<void> {
    const frame = await expandToolByHeader(page, tool);
    const label = await getUiString(page, "Common.Help", "Help");
    const link = frame
        .locator(`div[data-toolid="${tool}"]`)
        .locator('a[href^="/bloom/api/help?topic="]')
        .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`) });
    await expect(
        link,
        `the "${tool}" tool shows exactly one Help link`,
    ).toHaveCount(1);
    await link.click();
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The row under the toolbox's "More..." tool that holds one tool's on/off check box. */
function toolCheckboxRow(tool: ToolId): string {
    return `[data-testid="toolbox-tool-checkbox-${tool}"]`;
}

/**
 * Turn a tool on or off by ticking or unticking its check box under the toolbox's "More..."
 * tool, the way a person does, and wait until the toolbox has caught up: the tool's body is
 * offered (on) or gone (off). Expands the "More..." tool first. Does nothing but wait when the
 * box is already in the state asked for.
 *
 * This is the UI route, for the journey test of turning tools on and off. A test that only needs
 * a tool to be there should call enableToolForBook, which is faster.
 */
export async function setToolTurnedOn(
    page: Page,
    tool: ToolId,
    on: boolean,
): Promise<void> {
    const frame = await expandTool(page, "settings", toolCheckboxRow(tool));
    const box = frame.locator(
        `${toolCheckboxRow(tool)} input[type="checkbox"]`,
    );
    if ((await box.isChecked()) !== on) await box.click();
    await expect
        .poll(async () => (await getShownTools(page)).includes(tool), {
            timeout: slowed(30000),
            message: `Turning the "${tool}" tool ${on ? "on" : "off"} under "More..." did not ${
                on ? "add" : "remove"
            } it.`,
        })
        .toBe(on);
}

/**
 * Turn a tool on for the book being edited, by posting the same setting its check box under
 * "More..." posts, and wait until the toolbox is offering it. This is SETUP, not the path under
 * test; setToolTurnedOn is the UI route. `bookFolder` must be the book being edited.
 *
 * The toolbox asks which tools are enabled only while it is initializing, so this leaves the book
 * and comes back; without that round trip the tool stays absent until something else rebuilds the
 * toolbox. It comes back by selecting the book again rather than just switching tabs: after a book
 * is made from a template, the Collections tab can still have the template selected, and going
 * straight back to Edit then shows the template, which has no page to edit. (readerSetup.ts's
 * enableDecodableReaderTool is the same sequence, without that reselection.)
 */
export async function enableToolForBook(
    page: Page,
    bookFolder: string,
    tool: ToolId,
): Promise<void> {
    await apiPost(
        page,
        "editView/saveToolboxSetting",
        // "active", then the check box's id (the tool id plus "Check"), then 1 for on.
        `active\t${tool}Check\t1`,
        "text/plain",
    );
    // editBook waits for Bloom's editing state machine, not just for the toolbox: clicks aimed at a
    // toolbox that is still re-rendering land on nothing (see readerSetup.ts).
    await editBook(page, bookFolder);
    await expect
        .poll(async () => (await getShownTools(page)).includes(tool), {
            timeout: slowed(30000),
            message: `The toolbox never offered the "${tool}" tool after it was enabled and the Edit tab was re-entered.`,
        })
        .toBe(true);
}

/**
 * Have the book being edited remember `tool` as its expanded tool, the setting that the toolbox
 * saves when a person expands a tool, without expanding it: the toolbox goes on showing whatever
 * it shows. The toolbox expands the remembered tool when a page loads, unless something else asked
 * for a tool in the meantime.
 */
export async function rememberToolForBook(
    page: Page,
    tool: ToolId,
): Promise<void> {
    await apiPost(
        page,
        "editView/saveToolboxSetting",
        `current\t${toPersistedToolName(tool)}`,
        "text/plain",
    );
}

/**
 * Start listening for the next time the toolbox has the book remember its expanded tool, and
 * return a promise of that tool, once Bloom has saved it. The toolbox does this when another tool
 * becomes the expanded one, and as the last step of restoring the book's settings when a page
 * becomes ready (restoreToolboxSettingsWhenPageReady in toolbox.ts), so a test waits on it to know
 * that the restore has finished. Call it before the action that leads to the save.
 */
export async function nextToolRememberedForBook(page: Page): Promise<ToolId> {
    const response = await page.waitForResponse(
        (r) =>
            r.url().includes("/bloom/api/editView/saveToolboxSetting") &&
            r.request().method() === "POST" &&
            (r.request().postData() ?? "").startsWith("current\t"),
        { timeout: slowed(60000) },
    );
    const savedName = (response.request().postData() ?? "").split("\t")[1];
    return toCanonicalToolId(savedName) as ToolId;
}

/**
 * Start listening for the next time the toolbox has the book remember whether its toolbox shows,
 * and return a promise of whether it saved "visible", once Bloom has saved it. The toolbox does
 * this whenever the toolbox is shown or hidden, and when it restores the book's settings
 * (restoreToolboxSettingsWhenPageReady in toolbox.ts). Call it before the action that leads to the
 * save.
 */
export async function nextVisibilityRememberedForBook(
    page: Page,
): Promise<boolean> {
    const response = await page.waitForResponse(
        (r) =>
            r.url().includes("/bloom/api/editView/saveToolboxSetting") &&
            r.request().method() === "POST" &&
            (r.request().postData() ?? "").startsWith("visibility\t"),
        { timeout: slowed(60000) },
    );
    return (response.request().postData() ?? "") === "visibility\tvisible";
}

/**
 * Wait until the toolbox has a tool expanded, and return which tool it is. The toolbox expands a
 * tool a moment after the drawer opens, and again a moment after a tool is turned on (so the
 * person sees the check box tick before "More..." closes, BL-16501).
 */
export async function waitForExpandedTool(page: Page): Promise<ToolId> {
    let expanded: ToolId | undefined;
    await expect
        .poll(
            async () => {
                expanded = await getExpandedTool(page);
                return expanded;
            },
            {
                timeout: slowed(30000),
                message: `The toolbox never expanded a tool. It shows: ${(
                    await getShownTools(page)
                ).join(", ")}.`,
            },
        )
        .toBeDefined();
    return expanded!;
}

/** Wait until this tool is the expanded one in the toolbox, and fail with `message` if it never is. */
export async function expectExpandedTool(
    page: Page,
    tool: ToolId,
    message: string,
): Promise<void> {
    await expect
        .poll(async () => getExpandedTool(page), {
            timeout: slowed(30000),
            message,
        })
        .toBe(tool);
}
