// Drive and read Publish: Web — the stepper that decides whether a book may go to
// BloomLibrary.org: the Confirm Metadata step with its "Missing Title"/"Missing Copyright"
// warnings, the Agreements step, and the Upload step's buttons.
//
// The screen is a MUI vertical stepper, so a step that is not active shows no content at all.
// That is why "have the Agreements appeared?" is a real question with a real answer here, and why
// several of these helpers poll: what the screen shows follows libraryPublish/getBookInfo, which
// is fetched after the screen mounts and re-fetched whenever the copyright is saved.

import { expect, type Locator, type Page } from "@playwright/test";
import {
    apiGetJson,
    apiPost,
    getUiString,
    waitForApiCheckboxToLoad,
} from "./api";
import { selectPublishDestination } from "./publish";
import { slowed } from "../fixtures/slowMode";

/** The two things a book must have before Bloom will let it be uploaded. */
export type UploadRequirement = "Title" | "Copyright";

// Each warning box carries its own test id, because the two look alike and a test has to click
// the right one's "Click to fix". See LibraryPublishSteps.tsx.
const WARNING_TEST_ID: Record<UploadRequirement, string> = {
    Title: "missing-title",
    Copyright: "missing-copyright",
};

/** Whether a button of the Upload step is there at all, and if so whether it can be clicked. */
export type ButtonState = "absent" | "enabled" | "disabled";

/** The buttons the Upload step offers. Which ones exist is itself the login gate under test. */
export interface IUploadStepButtons {
    /** "Sign in or sign up to BloomLibrary.org". Shown only while nobody is signed in. */
    signIn: ButtonState;
    /** "Upload Book". Shown only to a signed-in user, which is the gate this screen enforces. */
    uploadBook: ButtonState;
    /** "Sign out (email)". Shown only while somebody is signed in. */
    signOut: ButtonState;
}

/**
 * Go to the Publish tab, open its Web screen, and wait for the upload steps to be showing. A book
 * must already be selected.
 */
export async function openPublishToWeb(page: Page): Promise<void> {
    await selectPublishDestination(page, "Web");
    await page
        .getByTestId("publish-to-web-steps")
        .waitFor({ state: "visible", timeout: slowed(60000) });
}

/**
 * Which required items the screen is currently complaining about, always Title before Copyright.
 * An empty array means the book's metadata is complete enough to upload.
 */
export async function getMissingRequirements(
    page: Page,
): Promise<UploadRequirement[]> {
    const shown = await Promise.all(
        (Object.keys(WARNING_TEST_ID) as UploadRequirement[]).map(
            async (requirement) =>
                (await page.getByTestId(WARNING_TEST_ID[requirement]).count()) >
                0
                    ? requirement
                    : undefined,
        ),
    );
    return shown.filter((r): r is UploadRequirement => !!r);
}

/**
 * Wait until the screen is complaining about exactly these requirements, and no others.
 *
 * Poll rather than read once: the warnings appear only after libraryPublish/getBookInfo answers,
 * and they go away only after the same call is repeated when the copyright is saved, so reading
 * the moment after an action races Bloom.
 */
export async function expectMissingRequirements(
    page: Page,
    expected: UploadRequirement[],
    message: string,
): Promise<void> {
    await expect
        .poll(async () => (await getMissingRequirements(page)).join(", "), {
            timeout: slowed(30000),
            message,
        })
        .toBe(expected.join(", "));
}

/**
 * Click the "Click to fix" link of one warning, the way a user does. For Copyright this opens the
 * Copyright and License dialog (see helpers/copyrightAndLicense.ts); for Title it takes Bloom to
 * the Edit tab, showing the front cover, where the title is typed.
 *
 * This does not wait for what the click leads to, because the two lead somewhere different; the
 * caller waits for its own destination.
 */
export async function clickToFixMissingItem(
    page: Page,
    requirement: UploadRequirement,
): Promise<void> {
    const warning = page.getByTestId(WARNING_TEST_ID[requirement]);
    await warning.waitFor({ state: "visible", timeout: slowed(30000) });
    await warning.getByRole("link").click();
}

/**
 * Whether the Agreements step is showing its three check boxes. The stepper collapses the content
 * of a step that is not active, so this is false until the book has both a title and a copyright.
 */
export async function areAgreementsShowing(page: Page): Promise<boolean> {
    return (await page.getByTestId("upload-agreement").count()) > 0;
}

/** Wait until the Agreements step has appeared (or, with false, until it has gone away). */
export async function expectAgreementsShowing(
    page: Page,
    showing: boolean,
    message: string,
): Promise<void> {
    await expect
        .poll(async () => areAgreementsShowing(page), {
            timeout: slowed(30000),
            message,
        })
        .toBe(showing);
}

/**
 * Tick every agreement check box, which is what the user does before uploading. Returns when all
 * three are ticked.
 */
export async function acceptAllAgreements(page: Page): Promise<void> {
    const agreements = page.getByTestId("upload-agreement");
    await agreements
        .first()
        .waitFor({ state: "visible", timeout: slowed(30000) });
    const count = await agreements.count();
    if (count !== 3)
        throw new Error(
            `The Agreements step showed ${count} agreements; Bloom's upload screen has three.`,
        );
    for (let i = 0; i < count; i++) {
        const box = agreements.nth(i).locator('input[type="checkbox"]');
        if (!(await box.isChecked())) await box.click();
        await expect(box).toBeChecked({ timeout: slowed(15000) });
    }
}

/**
 * What the Upload step is offering right now. A test reads this rather than looking for one
 * button, because "which buttons are there" is the answer to both "can I upload?" and "does it
 * want me to sign in first?".
 */
export async function getUploadStepButtons(
    page: Page,
): Promise<IUploadStepButtons> {
    const buttons = await page
        .getByTestId("upload-buttons")
        .locator("button")
        .evaluateAll((elements) =>
            elements.map((element) => ({
                text: (element.textContent ?? "").trim(),
                disabled: (element as HTMLButtonElement).disabled,
            })),
        );
    // The labels are English, as everywhere else in this suite (see AUTOMATION-DEBT.md on the
    // top bar). Each is matched by its start, because the sign-out button carries the user's
    // email and the upload button says which server it will upload to.
    const stateOf = (startsWith: string): ButtonState => {
        const button = buttons.find((b) => b.text.startsWith(startsWith));
        if (!button) return "absent";
        return button.disabled ? "disabled" : "enabled";
    };
    return {
        signIn: stateOf("Sign in"),
        uploadBook: stateOf("Upload Book"),
        signOut: stateOf("Sign out"),
    };
}

/**
 * The three button states as one comparable line, in a fixed order, so that comparing two of them
 * cannot depend on the order a caller happened to write the fields in.
 */
function describeUploadStepButtons(buttons: IUploadStepButtons): string {
    return (
        `signIn: ${buttons.signIn}, uploadBook: ${buttons.uploadBook}, ` +
        `signOut: ${buttons.signOut}`
    );
}

/** Wait until the Upload step is offering exactly these buttons in these states. */
export async function expectUploadStepButtons(
    page: Page,
    expected: IUploadStepButtons,
    message: string,
): Promise<void> {
    await expect
        .poll(
            async () =>
                describeUploadStepButtons(await getUploadStepButtons(page)),
            { timeout: slowed(30000), message },
        )
        .toBe(describeUploadStepButtons(expected));
}

/**
 * Click the Upload Book button. Under --e2e Bloom uploads only to the sandbox and refuses
 * bloomlibrary.org itself (see LibraryPublishApi.RefuseUploadWhileRunningE2eTests), and a test that
 * has only a pretended login (e2e/loginState) has no real session to upload with; what such a test
 * sees is what the screen does before an upload would happen, such as the template warning below.
 */
export async function clickUploadBook(page: Page): Promise<void> {
    await page
        .getByTestId("upload-buttons")
        .getByRole("button", { name: /^Upload Book/ })
        .click();
}

/**
 * Wait for the warning Bloom shows when the book being uploaded is a template — templates are the
 * exception to the copyright rule, so Bloom lets them through but checks that the user meant it —
 * and return what it says.
 */
export async function waitForTemplateUploadWarning(
    page: Page,
): Promise<string> {
    const warning = templateUploadWarning(page);
    await warning.waitFor({ state: "visible", timeout: slowed(60000) });
    return (await warning.innerText()).trim();
}

/**
 * Answer No to the template warning. There is deliberately no helper for Yes here: this helper
 * serves tests that only pretend to be logged in, which have no real session to upload with, and
 * what the manual test is really checking — that a template is allowed through the copyright rule —
 * is already settled by the warning appearing at all. A test that signs in for real and means to
 * upload drives the Yes path itself.
 */
export async function declineTemplateUploadWarning(page: Page): Promise<void> {
    await templateUploadWarning(page)
        .getByRole("button", { name: "No", exact: true })
        .click();
    await expect(templateUploadWarning(page)).toHaveCount(0, {
        timeout: slowed(30000),
    });
}

/** The template warning dialog, told apart from any other dialog by what it says. */
function templateUploadWarning(page: Page): Locator {
    return page
        .getByRole("dialog")
        .filter({ hasText: "seems to be a template" });
}

/**
 * Make Bloom report that this email is signed in to Bloom Library, or — with the empty string —
 * that nobody is, without touching the real login. Undo it with stopPretendingAboutLogin.
 *
 * A test cannot use the real thing in either direction: signing in opens an external browser and
 * needs real credentials, and signing out would sign the developer's own Bloom out, because the
 * login lives in machine-wide settings. So the e2e hook e2e/loginState pretends, which is enough
 * to test the gate — the upload screen offers Upload only to a signed-in user — while an actual
 * upload would still need a real login. See AUTOMATION-DEBT.md.
 */
export async function pretendLoginState(
    page: Page,
    email: string,
): Promise<void> {
    await postLoginState(page, email);
}

/**
 * Stop pretending: Bloom reports the real login state again. A test that pretended should end
 * this way, because the Bloom it is driving reads the developer's own machine-wide login, and the
 * top bar's account control shows whatever this reports.
 */
export async function stopPretendingAboutLogin(page: Page): Promise<void> {
    await postLoginState(page, null);
}

/** Post one of the hook's three states: an email, "" for signed out, or null for "stop pretending". */
async function postLoginState(page: Page, email: string | null): Promise<void> {
    await apiPost(
        page,
        "e2e/loginState",
        JSON.stringify({ email }),
        "application/json",
    );
}

/**
 * The Web screen's Summary box, the summary a book has on BloomLibrary.org. Found by its id, which
 * is not localized. See LibraryPublishSteps.tsx.
 */
export function librarySummaryBox(page: Page): Locator {
    return page.locator('textarea[id="book summary"]');
}

/**
 * The book's summary as Bloom holds it: the summary that the Web screen shows and uploads, which
 * is also the one the ePUB's Book Metadata dialog edits.
 */
export async function getBookSummary(page: Page): Promise<string> {
    return (
        (
            await apiGetJson<{ summary: string | null }>(
                page,
                "libraryPublish/getBookInfo",
            )
        ).summary ?? ""
    );
}

/**
 * How a test answers the "Is this an update of your existing book?" dialog, which Bloom shows when
 * the book being uploaded is already on Bloom Library.
 */
export interface IUploadCollisionAnswer {
    /**
     * "same" (the default) chooses "Yes, I want to update this book", which is what a person
     * re-uploading their own book does; "different" chooses "No, these are different books", for
     * which Bloom gives the book a new id and uploads it as a new book.
     */
    choice?: "same" | "different";
    /**
     * With "same", also tick "Change the official uploader". Fails when the dialog does not offer
     * it. Left false, the box must be clear, as the dialog should show it; finding it already
     * ticked fails the upload rather than unticking it.
     */
    changeUploader?: boolean;
    /**
     * Runs once the choice is made and before Upload is clicked, with the dialog: a test checks or
     * answers there what else the dialog asks.
     */
    onAsked?: (dialog: Locator) => Promise<void>;
}

/** What the upload in progress came to, as waitForUploadOutcome reports it. */
type UploadOutcome = "done" | "error" | "asked" | "waiting";

/** The parts of Publish: Web that say how an upload is going. */
function uploadProgress(page: Page) {
    const steps = page.getByTestId("publish-to-web-steps");
    const progressLog = page.getByTestId("progress-box-log");
    return {
        // The last step's "View on Bloom Library" link, which is the screen's sign that the upload
        // finished. Its href is the book's page; after an earlier upload it keeps that, but the
        // step is collapsed (hidden) from the moment a new upload starts until that one finishes.
        doneLink: steps.locator('a[href*="/book/"]').first(),
        progressLog,
        // When Bloom refuses or fails the upload it writes an error line, and no success ever
        // follows.
        errorLines: progressLog.locator(
            '[data-progress-severity="error"], [data-progress-severity="fatal"]',
        ),
    };
}

/**
 * Wait until the upload in progress finishes or fails, or, while `askable`, until Bloom asks the
 * "same book?" question, and say which; "waiting" means the deadline passed first. A re-upload asks
 * once Bloom has found the copy on the server, which takes a round trip after "Checking for
 * existing copy on server..." shows; a first upload goes straight on.
 */
async function waitForUploadOutcome(
    page: Page,
    deadline: number,
    askable: boolean,
): Promise<UploadOutcome> {
    const { doneLink, errorLines } = uploadProgress(page);
    const sameBook = sameBookRadio(page);
    let outcome: UploadOutcome = "waiting";
    try {
        await expect
            .poll(
                async () => {
                    if (await doneLink.isVisible()) outcome = "done";
                    else if ((await errorLines.count()) > 0) outcome = "error";
                    else if (askable && (await sameBook.isVisible()))
                        outcome = "asked";
                    return outcome;
                },
                {
                    timeout: Math.max(deadline - Date.now(), 1000),
                    intervals: [1000],
                },
            )
            .not.toBe("waiting");
    } catch {
        // The poll timed out; outcome is still "waiting".
    }
    return outcome;
}

/** Click Upload Book and wait until the previous upload's "done" link has gone away. */
async function startUpload(page: Page): Promise<void> {
    await clickUploadBook(page);
    await expect(
        uploadProgress(page).doneLink,
        "The previous upload's link stayed showing after Upload Book was clicked.",
    ).toBeHidden({ timeout: slowed(30000) });
}

/** Throw a diagnostic for an upload that ended in `outcome` rather than as the caller needed. */
async function failUpload(
    page: Page,
    outcome: UploadOutcome,
    timeoutMs: number,
    expected: string,
): Promise<never> {
    let what: string;
    if (outcome === "error")
        what = "Bloom reported an error during the upload.";
    else if (outcome === "waiting")
        what = `The upload did not get there within ${Math.round(timeoutMs / 1000)}s.`;
    else what = `The upload ended "${outcome}".`;
    throw new Error(
        `${what} Expected: ${expected}. Upload Progress said:\n` +
            (await uploadProgress(page).progressLog.innerText()),
    );
}

/**
 * Upload the book Publish: Web is showing, for real, and wait until Bloom says it is on Bloom
 * Library. Returns the names of the files the upload sent, in the order it sent them.
 *
 * The user must be signed in for real (helpers/bloomLibraryAccount.ts) and the agreements ticked.
 * When the book is already on Bloom Library, as it is for every upload after the first, Bloom asks
 * whether the two are the same book, and this answers as `answer` says: by default "Yes, I want to
 * update this book", which is what a person re-uploading their own book does.
 *
 * Which files were sent comes from the Upload Progress box: Bloom asks the server which of the
 * book's files are new or changed, and writes "Uploading <file name>" there for each one it then
 * sends (BloomS3Client.PutFileOnS3); the server copies the others from the previous upload. The box
 * is cleared when Upload Book is clicked, so it holds this upload's lines only. The line names the
 * file without its folder, so "audio/x.mp3" comes back as "x.mp3".
 */
export async function uploadBookForReal(
    page: Page,
    timeoutMs = slowed(300000),
    answer: IUploadCollisionAnswer = {},
): Promise<string[]> {
    const deadline = Date.now() + timeoutMs;
    await startUpload(page);
    const outcome = await waitForUploadOutcome(page, deadline, true);
    if (outcome === "asked")
        return uploadFromCollisionDialog(page, answer, deadline - Date.now());
    if (outcome !== "done")
        await failUpload(page, outcome, timeoutMs, "the book on Bloom Library");
    return filesSentByUpload(page);
}

/**
 * Answer the "same book?" dialog that is showing (see openUploadCollisionDialog) as `answer` says,
 * click its Upload button, and wait until Bloom says the book is on Bloom Library. Returns the files
 * the upload sent, as uploadBookForReal does.
 */
export async function uploadFromCollisionDialog(
    page: Page,
    answer: IUploadCollisionAnswer = {},
    timeoutMs = slowed(300000),
): Promise<string[]> {
    const deadline = Date.now() + timeoutMs;
    await chooseUploadCollisionAnswer(page, answer.choice ?? "same");
    const box = (await readUploadCollisionDialog(page)).changeUploader;
    if (answer.changeUploader) {
        if (box === "absent")
            throw new Error(
                'The "same book?" dialog does not offer "Change the official uploader", so the ' +
                    "upload cannot change the uploader.",
            );
        await setChangeUploader(page, true);
    } else if (box === "ticked")
        throw new Error(
            'The "same book?" dialog came with "Change the official uploader" already ticked, ' +
                "so uploading now would change the uploader without the user asking.",
        );
    if (answer.onAsked) await answer.onAsked(uploadCollisionDialog(page));
    await clickUploadInCollisionDialog(page);
    const outcome = await waitForUploadOutcome(page, deadline, false);
    if (outcome !== "done")
        await failUpload(page, outcome, timeoutMs, "the book on Bloom Library");
    return filesSentByUpload(page);
}

/**
 * The names of the files the upload that just finished sent, from its "Uploading <file name>" lines
 * in the Upload Progress box. See uploadBookForReal.
 */
async function filesSentByUpload(page: Page): Promise<string[]> {
    const uploadingFormat = await getUiString(
        page,
        "PublishTab.Upload.UploadingStatus",
        "Uploading {0}",
    );
    const [before, after] = uploadingFormat.split("{0}");
    return (await uploadProgress(page).progressLog.innerText())
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith(before) && line.endsWith(after))
        .map((line) =>
            line.substring(before.length, line.length - after.length),
        );
}

/**
 * Click Upload Book for a book that is already on Bloom Library, and wait until Bloom asks whether
 * the two are the same book, leaving the dialog open for the test to read and answer. Fails when the
 * upload finishes or fails without asking. The user must be signed in for real and the agreements
 * ticked; see uploadBookForReal.
 */
export async function openUploadCollisionDialog(page: Page): Promise<void> {
    const timeoutMs = slowed(60000);
    await startUpload(page);
    const outcome = await waitForUploadOutcome(
        page,
        Date.now() + timeoutMs,
        true,
    );
    if (outcome !== "asked")
        await failUpload(
            page,
            outcome,
            timeoutMs,
            'the "Is this an update of your existing book?" dialog',
        );
}

/** The "Is this an update of your existing book?" dialog (uploadCollisionDlg.tsx). */
export function uploadCollisionDialog(page: Page): Locator {
    return page.getByRole("dialog").filter({ has: sameBookRadio(page) });
}

/** The dialog's "Yes" radio button. Its label depends on whether the user may update the book. */
function sameBookRadio(page: Page): Locator {
    return page.getByRole("radio", { name: "Same book radio button" });
}

/** What the "same book?" dialog shows, as a person reads it. See readUploadCollisionDialog. */
export interface IUploadCollisionDialogState {
    /**
     * Whether the dialog tells the user they may update the book: its title is "Is this an update
     * of your existing book?" rather than "…of an existing book?", and the book card says "You have
     * permission to modify this book".
     */
    saysUserMayUpdate: boolean;
    /**
     * The uploader the card of the book on Bloom Library names, as it shows it: an email, with the
     * part after the @ hidden ("someone@...") when the user may not update the book.
     */
    uploadedBy: string;
    /** "Change the official uploader": not offered, or offered and ticked or clear. */
    changeUploader: "absent" | "ticked" | "clear";
    /** The whole text of the card of the book already on Bloom Library: title, languages, uploader. */
    existingBookCard: string;
    /** The whole text of the card of the book being uploaded: title and languages. */
    uploadingBookCard: string;
}

/**
 * Read the "same book?" dialog that is showing (see openUploadCollisionDialog). The strings it
 * matches are Bloom's own, in the UI language.
 */
export async function readUploadCollisionDialog(
    page: Page,
): Promise<IUploadCollisionDialogState> {
    const dialog = uploadCollisionDialog(page);
    await dialog.waitFor({ state: "visible", timeout: slowed(30000) });
    const [mayUpdateTitle, mayNotUpdateTitle, youMay, uploadedByFormat] =
        await Promise.all([
            getUiString(
                page,
                "PublishTab.UploadCollisionDialog.SameBook",
                "Is this an update of your existing book?",
            ),
            getUiString(
                page,
                "PublishTab.UploadCollisionDialog.SameBookNotMine",
                "Is this an update of an existing book?",
            ),
            getUiString(
                page,
                "PublishTab.UploadCollisionDialog.YouHavePermissionToModify",
                "You have permission to modify this book",
            ),
            getUiString(
                page,
                "PublishTab.UploadCollisionDialog.UploadedBy",
                "Uploaded by {0}",
            ),
        ]);
    const existingBookCard = (
        await dialog.getByTestId("existing-book-card").innerText()
    ).trim();
    const uploadingBookCard = (
        await dialog.getByTestId("uploading-book-card").innerText()
    ).trim();
    const hasMayUpdateTitle =
        (await dialog.getByText(mayUpdateTitle, { exact: true }).count()) > 0;
    const hasMayNotUpdateTitle =
        (await dialog.getByText(mayNotUpdateTitle, { exact: true }).count()) >
        0;
    const saysYouMay = existingBookCard.includes(youMay);
    if (
        hasMayUpdateTitle === hasMayNotUpdateTitle ||
        hasMayUpdateTitle !== saysYouMay
    )
        throw new Error(
            'The "same book?" dialog contradicts itself about whether the user may update the book: ' +
                `title "${mayUpdateTitle}" ${hasMayUpdateTitle ? "shown" : "not shown"}, title ` +
                `"${mayNotUpdateTitle}" ${hasMayNotUpdateTitle ? "shown" : "not shown"}, "${youMay}" ` +
                `${saysYouMay ? "shown" : "not shown"}.`,
        );
    const [before, after] = uploadedByFormat.split("{0}");
    const uploadedByLine = existingBookCard
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.startsWith(before) && line.endsWith(after));
    if (uploadedByLine === undefined)
        throw new Error(
            `The card of the book on Bloom Library names no uploader. It says:\n${existingBookCard}`,
        );
    const box = changeUploaderBox(page, await changeUploaderLabelStart(page));
    let changeUploader: IUploadCollisionDialogState["changeUploader"] =
        "absent";
    if ((await box.count()) > 0)
        changeUploader = (await box.isChecked()) ? "ticked" : "clear";
    return {
        saysUserMayUpdate: hasMayUpdateTitle,
        uploadedBy: uploadedByLine.substring(
            before.length,
            uploadedByLine.length - after.length,
        ),
        changeUploader,
        existingBookCard,
        uploadingBookCard,
    };
}

/** The start of the "Change the official uploader to {0}…" label, up to the email it names. */
async function changeUploaderLabelStart(page: Page): Promise<string> {
    return (
        await getUiString(
            page,
            "PublishTab.UploadCollisionDialog.ChangeUploader",
            "Change the official uploader to {0}. (Bloom Library will hide part of your email address)",
        )
    ).split("{0}")[0];
}

/** The "Change the official uploader" check box, found by the start of its label. */
function changeUploaderBox(page: Page, labelStart: string): Locator {
    return uploadCollisionDialog(page).getByRole("checkbox", {
        name: new RegExp(
            `^${labelStart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
        ),
    });
}

/**
 * Choose "Yes" ("same") or "No, these are different books" ("different") in the "same book?"
 * dialog, the way a person clicks the radio button.
 */
export async function chooseUploadCollisionAnswer(
    page: Page,
    choice: "same" | "different",
): Promise<void> {
    const radio =
        choice === "same"
            ? sameBookRadio(page)
            : page.getByRole("radio", { name: "Different book radio button" });
    await radio.check();
    await expect(radio).toBeChecked({ timeout: slowed(15000) });
}

/** Tick or clear "Change the official uploader" in the "same book?" dialog. It must be offered. */
export async function setChangeUploader(
    page: Page,
    ticked: boolean,
): Promise<void> {
    const box = changeUploaderBox(page, await changeUploaderLabelStart(page));
    await box.setChecked(ticked);
    await expect(box).toBeChecked({
        checked: ticked,
        timeout: slowed(15000),
    });
}

/** The dialog's own Upload button, which goes on with the upload as the radio buttons say. */
async function collisionUploadButton(page: Page): Promise<Locator> {
    const uploadLabel = await getUiString(page, "Common.Upload", "Upload");
    return uploadCollisionDialog(page).getByRole("button", {
        name: uploadLabel,
        exact: true,
    });
}

/**
 * Whether the dialog's Upload button can be clicked now. It cannot until a radio button is chosen,
 * and never for "Yes" when the user may not update the book.
 */
export async function isCollisionUploadEnabled(page: Page): Promise<boolean> {
    return (await collisionUploadButton(page)).isEnabled();
}

/** Click the dialog's Upload button. */
async function clickUploadInCollisionDialog(page: Page): Promise<void> {
    await (await collisionUploadButton(page)).click();
}

/**
 * Close the "same book?" dialog with Cancel, uploading nothing, and wait until Publish: Web offers
 * Upload Book again.
 */
export async function cancelUploadCollisionDialog(page: Page): Promise<void> {
    const cancelLabel = await getUiString(page, "Common.Cancel", "Cancel");
    await uploadCollisionDialog(page)
        .getByRole("button", { name: cancelLabel, exact: true })
        .click();
    await expect(uploadCollisionDialog(page)).toHaveCount(0, {
        timeout: slowed(30000),
    });
    await expect
        .poll(async () => (await getUploadStepButtons(page)).uploadBook, {
            timeout: slowed(30000),
            message:
                'Publish: Web did not offer Upload Book again after the "same book?" dialog was cancelled.',
        })
        .toBe("enabled");
}

/**
 * Tick or untick the Web screen's Visibility check box, "Do not show this book to the public yet"
 * (PublishVisibilityGroup.tsx), the way a person clicks it, and wait until Bloom has the book's
 * Draft setting as asked (publish/markAsDraft). The next upload sends that setting to Bloom
 * Library. Publish: Web must be showing.
 */
export async function setMarkAsDraft(
    page: Page,
    draft: boolean,
): Promise<void> {
    const label = await getUiString(
        page,
        "PublishTab.Upload.Draft",
        "Do not show this book to the public yet. I will share its URL with reviewers for feedback.",
    );
    const box = page.getByRole("checkbox", { name: label });
    await waitForApiCheckboxToLoad(page, box, "publish/markAsDraft", "Draft");
    await box.setChecked(draft);
    await expect
        .poll(() => apiGetJson<boolean>(page, "publish/markAsDraft"), {
            timeout: slowed(15000),
            message: `Bloom never took the book's Draft setting as ${draft}.`,
        })
        .toBe(draft);
}
