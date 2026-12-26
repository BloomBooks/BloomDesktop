// Drive the New Collection wizard (NewCollectionWizard), a WinForms dialog out of CDP's reach
// (AUTOMATION-DEBT.md, "WinForms surfaces are invisible to CDP"), through Windows UI Automation,
// which reads and sets its controls with no pointer, keystroke or focus change. A WinForms
// control's UI Automation id is its designer Name, so the name page's controls are found by those
// names (`_collectionNameControl`, `_collectionInfoLabel`); the wizard's own buttons are made in
// code with no Name, so they are found by their text, in Bloom's UI language.
//
// The wizard's language page is a language chooser in a WebView2 of its own, which CDP cannot
// reach either. chooseNewCollectionLanguage gives the wizard its language through the call that
// chooser makes, for a test whose subject is a later page.

import { expect, type Page } from "@playwright/test";
import { execFile, execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as Path from "node:path";
import { apiPost, getUiString, type BloomAddress } from "./api";
import { slowed } from "../fixtures/slowMode";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

/**
 * The Bloom whose wizard a helper drives: its process id, and one of its pages, or its port, for
 * Bloom's API. A port will do for every helper but startNewCollectionFromChooser, which clicks in
 * the page.
 */
export interface IWizardBloom {
    page: BloomAddress;
    bloomPid: number;
}

// PowerShell shared by every call: UI Automation, FindWizard, which returns the wizard window of
// the Bloom whose process id is $env:BLOOM_E2E_PID, or $null when it is not open, and the
// functions that find the wizard's controls. The wizard and its controls are found by window
// handle (uiaWindowsByHandle.ts), never by walking UI Automation's tree, which on a busy machine
// leaves out the open wizard and its name box and Next button (BL-17421).
const kPrelude = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$CT = [System.Windows.Automation.ControlType]
function FindWizard { TopLevelWindowWithId $env:BLOOM_E2E_PID 'NewCollectionWizard' }
function ValueOf($element) {
  $pattern = $null
  if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { return $pattern.Current.Value }
  return $element.Current.Name
}
function FindButton($controls, $name) {
  foreach ($button in $controls) {
    if ($button.Current.ControlType -ne $CT::Button) { continue }
    # A button's text may carry an "&" mnemonic marker (Bloom's "&Cancel"), which UI Automation
    # leaves out of its name; compare without it on both sides.
    if ($button.Current.Name.Replace('&', '') -eq $name.Replace('&', '')) { return $button }
  }
  return $null
}
# The name page's box, or $null while another page shows. The page itself (a CollectionNameControl)
# has the same designer Name as the box inside it, so the box is told apart by its control type.
function FindNameBox($controls) { return ControlWithId $controls '_collectionNameControl' $CT::Edit }
`;

/** Run `script` (after kPrelude) in PowerShell for the Bloom `bloomPid`, and return what it printed. */
function runWizardScript(
    bloomPid: number,
    script: string,
    env: Record<string, string> = {},
): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                // UTF-8 out, or a path with letters outside the console's code page reaches Node
                // garbled.
                `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n${kPrelude}\n${script}`,
            ],
            {
                encoding: "utf8",
                // Passed in the environment so that nothing needs quoting for PowerShell.
                env: {
                    ...process.env,
                    ...env,
                    BLOOM_E2E_PID: String(bloomPid),
                },
                timeout: slowed(60000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
}

/** The wizard's Next and Cancel buttons' text in Bloom's UI language. */
async function getButtonNames(
    page: BloomAddress,
): Promise<{ next: string; cancel: string }> {
    return {
        // The wizard's own key (NewCollectionWizard.SetLocalizedStrings), not the
        // Common.NextButton that WizardControl starts with: the two can be translated differently.
        next: await getUiString(page, "Common.Next", "&Next"),
        cancel: await getUiString(page, "Common.CancelButton", "Cancel"),
    };
}

/**
 * `text` with each run of white space, line breaks included, made one space, as the wizard's texts
 * are reported (readNewCollectionWizard, readNewCollectionWizardTexts).
 */
export function oneLine(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

/** What the New Collection wizard shows, as UI Automation reads it. */
export interface INewCollectionWizardState {
    /** Whether the wizard is open. When false, the other fields are absent. */
    open: boolean;
    /** The text of the name page's collection name box, or null when that page is not showing. */
    name?: string | null;
    /**
     * The line under the name box, which judges the name, with each run of white space made one
     * space (see getNameCheckLine); null when the name page is not showing.
     */
    nameCheck?: string | null;
    /** Whether the Next button is enabled, or null when the page has none. */
    nextEnabled?: boolean | null;
}

/**
 * Read the New Collection wizard: whether it is open and, on its name page, the collection name,
 * the line under it that judges the name, and whether Next is enabled.
 */
export async function readNewCollectionWizard(
    bloom: IWizardBloom,
): Promise<INewCollectionWizardState> {
    const { next } = await getButtonNames(bloom.page);
    const output = await runWizardScript(
        bloom.bloomPid,
        `
$wizard = FindWizard
if (-not $wizard) { @{ open = $false } | ConvertTo-Json -Compress; exit 0 }
$controls = @(WindowsInside $wizard)
$nameBox = FindNameBox $controls
$name = $null
$nameCheck = $null
if ($nameBox) {
  $name = ValueOf $nameBox
  $nameCheck = ValueOf (ControlWithId $controls '_collectionInfoLabel')
}
$button = FindButton $controls $env:BLOOM_E2E_BUTTON
$nextEnabled = $null
if ($button) { $nextEnabled = $button.Current.IsEnabled }
@{ open = $true; name = $name; nameCheck = $nameCheck; nextEnabled = $nextEnabled } | ConvertTo-Json -Compress
`,
        { BLOOM_E2E_BUTTON: next },
    );
    const state = JSON.parse(output) as INewCollectionWizardState;
    // The line is a multi-line text box, which pads the line break of a message that has one.
    return { ...state, nameCheck: state.nameCheck && oneLine(state.nameCheck) };
}

/** Every text that the New Collection wizard shows, as UI Automation reads it. */
export interface INewCollectionWizardTexts {
    /** The wizard window's title. */
    title: string;
    /**
     * The text of each visible control in the wizard (page titles, labels, check boxes, buttons,
     * the contents of text boxes), with each run of white space made one space, as oneLine does.
     * A button's "&" mnemonic marker is left out, as UI Automation leaves it out.
     */
    texts: string[];
}

/**
 * Read every text that the open New Collection wizard shows on its current page: its title and
 * the text of each of its visible controls. Fails when the wizard is not open. The wizard keeps
 * the controls of the pages that are not showing hidden, so they are left out.
 */
export async function readNewCollectionWizardTexts(
    bloom: IWizardBloom,
): Promise<INewCollectionWizardTexts> {
    const output = await runWizardScript(
        bloom.bloomPid,
        `
$wizard = FindWizard
if (-not $wizard) { throw 'The New Collection wizard is not open.' }
$texts = @()
foreach ($control in @(WindowsInside $wizard)) {
  $text = ValueOf $control
  if ($text) { $texts += $text }
}
@{ title = $wizard.Current.Name; texts = @($texts) } | ConvertTo-Json -Compress
`,
    );
    const read = JSON.parse(output) as INewCollectionWizardTexts;
    // ConvertTo-Json writes a one-element array as a bare string.
    return {
        title: read.title,
        texts: ([] as string[]).concat(read.texts ?? []).map(oneLine),
    };
}

/**
 * Press Next on the open New Collection wizard once Next is enabled there, and return when the
 * page that was showing has given way to another, whose title is not `leavingTitle`, the title of
 * the page that Next is pressed on (from readNewCollectionWizardTexts).
 */
export async function pressNewCollectionNext(
    bloom: IWizardBloom,
    leavingTitle: string,
): Promise<void> {
    const { next } = await getButtonNames(bloom.page);
    await expect
        .poll(async () => await isButtonEnabled(bloom, next), {
            message: `Next should be enabled on the wizard's page "${leavingTitle}"`,
            timeout: slowed(30000),
        })
        .toBe(true);
    await pressButton(bloom, next);
    await expect
        .poll(
            async () =>
                (await readNewCollectionWizardTexts(bloom)).texts.includes(
                    oneLine(leavingTitle),
                ),
            {
                message: `the wizard should leave its page "${leavingTitle}" after Next`,
                timeout: slowed(30000),
            },
        )
        .toBe(false);
}

/**
 * Press the wizard button whose text is `buttonName`. Fails when the wizard is not open, it has no
 * such button, or the button is disabled.
 */
async function pressButton(bloom: IWizardBloom, buttonName: string) {
    await runWizardScript(
        bloom.bloomPid,
        `
$wizard = FindWizard
if (-not $wizard) { throw 'The New Collection wizard is not open.' }
$button = FindButton (WindowsInside $wizard) $env:BLOOM_E2E_BUTTON
if (-not $button) { throw "The New Collection wizard has no button named '$($env:BLOOM_E2E_BUTTON)'." }
if (-not $button.Current.IsEnabled) { throw "The New Collection wizard's '$($env:BLOOM_E2E_BUTTON)' button is disabled." }
$button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
`,
        { BLOOM_E2E_BUTTON: buttonName },
    );
}

/**
 * Click Create New Collection in the Choose Collection dialog, whose document is `bloom.page`, and
 * return when the New Collection wizard is open.
 */
export async function startNewCollectionFromChooser(
    bloom: IWizardBloom & { page: Page },
): Promise<void> {
    const createButton = await getUiString(
        bloom.page,
        "OpenCreateNewCollectionsDialog.CreateNewCollection",
        "Create New Collection",
    );
    await bloom.page.getByRole("button", { name: createButton }).click();
    await expect
        .poll(async () => (await readNewCollectionWizard(bloom)).open, {
            message: "the New Collection wizard should open",
            timeout: slowed(60000),
        })
        .toBe(true);
}

/**
 * Give the open New Collection wizard `languageTag`, named `languageName`, as its language, as
 * choosing it on the wizard's language page does: through newCollection/selectLanguage, the call
 * that page's language chooser makes. `isRtl` is the right-to-left setting that the chooser
 * works out from the script chosen (languageData.ts getLanguageData). It enables Next on the
 * language page.
 */
export async function chooseNewCollectionLanguage(
    bloom: IWizardBloom,
    languageTag: string,
    languageName: string,
    isRtl = false,
): Promise<void> {
    await apiPost(
        bloom.page,
        "newCollection/selectLanguage",
        JSON.stringify({
            LanguageTag: languageTag,
            DesiredName: languageName,
            DefaultName: languageName,
            IsRtl: isRtl,
            Country: "",
        }),
        "application/json",
    );
}

/**
 * Take the open New Collection wizard from its first page to its name page, choosing
 * `languageTag` (named `languageName`) as the collection's language on the way, and return when
 * the name page shows. A Bloom with no collection to reopen shows a welcome page first, and the
 * wizard must then be on it; a Bloom that has opened a collection before starts the wizard on its
 * language page (NewCollectionWizard.CreateNewCollection), and `startsOnWelcomePage` must then be
 * false. The pages after the language page are its font and its location, each left as the wizard
 * proposes. `isRtl` is passed on to chooseNewCollectionLanguage.
 */
export async function goToNewCollectionNamePage(
    bloom: IWizardBloom,
    languageTag: string,
    languageName: string,
    startsOnWelcomePage = true,
    isRtl = false,
): Promise<void> {
    const { next } = await getButtonNames(bloom.page);
    if (startsOnWelcomePage) await pressButton(bloom, next);
    await chooseNewCollectionLanguage(bloom, languageTag, languageName, isRtl);
    // Language, font, location. Each Next is handled in turn on Bloom's UI thread, and Next is
    // enabled on each of those pages once the language is chosen.
    for (let page = 1; page <= 3; page++) {
        await expect
            .poll(
                async () => (await readNewCollectionWizard(bloom)).nextEnabled,
                {
                    message: `Next should be enabled on the wizard's language page and the two after it (page ${page})`,
                    timeout: slowed(30000),
                },
            )
            .toBe(true);
        await pressButton(bloom, next);
    }
    await expect
        .poll(async () => (await readNewCollectionWizard(bloom)).name, {
            message: "the New Collection wizard should reach its name page",
            timeout: slowed(30000),
        })
        .not.toBeNull();
}

/**
 * Type `name` into the collection name box of the New Collection wizard's name page, and return
 * when the box holds it. The box's TextChanged handler, which judges the name and rewrites the line
 * under it, runs as it does for typing, on Bloom's UI thread, before the box can be read back.
 * Fails when the name page is not showing.
 */
export async function typeNewCollectionName(
    bloom: IWizardBloom,
    name: string,
): Promise<void> {
    await runWizardScript(
        bloom.bloomPid,
        `
$wizard = FindWizard
if (-not $wizard) { throw 'The New Collection wizard is not open.' }
$nameBox = FindNameBox (WindowsInside $wizard)
if (-not $nameBox) { throw "The New Collection wizard's name page is not showing." }
$nameBox.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($env:BLOOM_E2E_NAME)
`,
        { BLOOM_E2E_NAME: name },
    );
    await expect
        .poll(async () => (await readNewCollectionWizard(bloom)).name, {
            message: `the wizard's name box should come to hold "${name}"`,
            timeout: slowed(30000),
        })
        .toBe(name);
}

/**
 * Press Next on the New Collection wizard's name page, which must be showing with a name that the
 * wizard accepts, and return the Finish button's text in Bloom's UI language once the wizard's
 * last page shows it: the wizard's one forward button says Finish there
 * (WizardControl.UpdateNextAndFinishButtonText). Press it with pressNewCollectionFinish.
 */
export async function goToNewCollectionFinishPage(
    bloom: IWizardBloom,
): Promise<string> {
    const { next } = await getButtonNames(bloom.page);
    const finish = await getUiString(bloom.page, "Common.Finish", "&Finish");
    await pressButton(bloom, next);
    await expect
        .poll(async () => await isButtonEnabled(bloom, finish), {
            message: `the New Collection wizard's last page should offer "${finish}"`,
            timeout: slowed(30000),
        })
        .toBe(true);
    return finish;
}

/**
 * Press the wizard's Finish button, whose text is `finish` (from goToNewCollectionFinishPage).
 * Bloom then makes the collection and opens it, closing the shell page that the wizard was
 * opened from; it does not wait for that.
 */
export async function pressNewCollectionFinish(
    bloom: IWizardBloom,
    finish: string,
): Promise<void> {
    await pressButton(bloom, finish);
}

/** Whether the open wizard has an enabled button whose text is `buttonName`. */
async function isButtonEnabled(
    bloom: IWizardBloom,
    buttonName: string,
): Promise<boolean> {
    const output = await runWizardScript(
        bloom.bloomPid,
        `
$wizard = FindWizard
$enabled = $false
if ($wizard) {
  $button = FindButton (WindowsInside $wizard) $env:BLOOM_E2E_BUTTON
  if ($button) { $enabled = $button.Current.IsEnabled }
}
if ($enabled) { 'true' } else { 'false' }
`,
        { BLOOM_E2E_BUTTON: buttonName },
    );
    return output.trim() === "true";
}

/** Press Cancel in the New Collection wizard, and return when the wizard has closed. */
export async function cancelNewCollectionWizard(
    bloom: IWizardBloom,
): Promise<void> {
    const { cancel } = await getButtonNames(bloom.page);
    await pressButton(bloom, cancel);
    await expect
        .poll(async () => (await readNewCollectionWizard(bloom)).open, {
            message: "the New Collection wizard should close",
            timeout: slowed(30000),
        })
        .toBe(false);
}

/**
 * The line that the wizard's name page shows under the name box, in Bloom's UI language and as
 * readNewCollectionWizard reports it: for "accepted", that the collection will be made at
 * `path` (its .bloomCollection file); for "taken", that there is already a collection with that
 * name at `path` (its folder).
 */
export async function getNameCheckLine(
    page: Page,
    verdict: "accepted" | "taken",
    path: string,
): Promise<string> {
    const pattern =
        verdict === "accepted"
            ? await getUiString(
                  page,
                  "NewCollectionWizard.CollectionWillBeCreatedAt",
                  "Collection will be created at: {0}",
              )
            : await getUiString(
                  page,
                  "NewCollectionWizard.AlreadyCollectionWithThatName.V2",
                  "There is already a collection with that name, at {0}.\r\nPlease pick a unique name.",
              );
    return oneLine(pattern.replace("{0}", path));
}

/**
 * The folder where the New Collection wizard makes new collections, and looks for one of the same
 * name: "Bloom" under the Windows Documents folder
 * (NewCollectionWizard.DefaultParentDirectoryForCollections). It is the real one of the user
 * running the test; the wizard has no other.
 */
export function newCollectionParentFolder(): string {
    const documents = execFileSync(
        "powershell",
        [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            // UTF-8 out, or a folder name with letters outside the console's code page reaches
            // Node garbled.
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Environment]::GetFolderPath('MyDocuments')",
        ],
        { encoding: "utf8" },
    ).trim();
    if (!Path.isAbsolute(documents) || !fs.existsSync(documents))
        throw new Error(
            `Windows gave "${documents}" as the Documents folder, which is not a folder on this machine.`,
        );
    return Path.join(documents, "Bloom");
}
