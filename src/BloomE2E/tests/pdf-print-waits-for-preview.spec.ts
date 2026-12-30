// Print waits for the preview to load its PDF (BL-17450). Print calls the print() of the iframe
// that shows the PDF. A print() before the iframe's PDF viewer has loaded the PDF opens no print
// dialog, and the preview then stays blank ("0 of 0" pages), so a person who clicks Print as soon
// as it turns on gets nothing. So Print stays disabled until the viewer has loaded the PDF.

import type { Page, Request } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { holdNextRequest, type IHeldRequest } from "../helpers/heldRequest";
import {
    cancelPrintDialog,
    clickPrint,
    type PdfMode,
} from "../helpers/pdfPrint";
import { selectPublishDestination } from "../helpers/publish";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "pdf-print-waits-for-preview", languages: ["en"] },
});

const printButton = (page: Page) =>
    page.getByRole("button", { name: "Print..." });

/**
 * Choose a booklet mode while holding the preview's request for the PDF, and return once the
 * preview has asked for it: Bloom has made the PDF and sent its path, and the preview has not
 * loaded it yet.
 */
async function chooseModeWithPdfHeld(
    page: Page,
    mode: PdfMode,
): Promise<{ held: IHeldRequest; request: Request }> {
    const held = await holdNextRequest(page, "**/*.pdf");
    const [request] = await Promise.all([
        page.waitForRequest("**/*.pdf", { timeout: slowed(120000) }),
        page.getByText(mode, { exact: true }).click(),
    ]);
    return { held, request };
}

interface IPrintTiming {
    // When the preview's PDF viewer said that it had loaded the PDF (performance.now()).
    viewerLoadedAt?: number;
    // When Print turned on.
    printOnAt?: number;
}

/**
 * From now on, note in the page when the preview's PDF viewer says that it has loaded a PDF and
 * when Print turns on. The viewer posts {type: "documentLoaded"} to a page that has posted to its
 * <embed>, and nothing else tells the page that the viewer can print. The iframe's load event
 * comes well before that: on GitHub's runner, a Print clicked 0.2 s after it opened no print
 * dialog. The test asks the viewer itself, so that what it notes does not depend on Bloom asking.
 */
async function startNotingWhenPrintTurnsOn(page: Page): Promise<void> {
    await page.evaluate(() => {
        const timing: IPrintTiming = {};
        (window as unknown as { e2ePrintTiming: IPrintTiming }).e2ePrintTiming =
            timing;
        window.addEventListener("message", (event) => {
            if (
                event.data?.type === "documentLoaded" &&
                event.data.load_state === "success" &&
                timing.viewerLoadedAt === undefined
            )
                timing.viewerLoadedAt = performance.now();
        });
        // The viewer drops what is posted before it listens, so post until it answers.
        const asking = window.setInterval(() => {
            if (timing.viewerLoadedAt !== undefined) {
                window.clearInterval(asking);
                return;
            }
            const embed = document
                .querySelector<HTMLIFrameElement>('iframe[src*=".pdf"]')
                ?.contentDocument?.querySelector("embed");
            (
                embed as unknown as { postMessage(message: unknown): void }
            )?.postMessage({ type: "initialize" });
        }, 50);
        const button = document.querySelector<HTMLButtonElement>(
            '[data-testid="PublishTab.PrintButton"]',
        );
        if (!button) throw new Error("There is no Print button.");
        new MutationObserver(() => {
            if (!button.disabled && timing.printOnAt === undefined)
                timing.printOnAt = performance.now();
        }).observe(button, { attributes: true });
    });
}

/**
 * The preview asks for the PDF in the same render that gives it the PDF's path, so a Print that
 * went by the path alone would be on by now. Check that it is not, then let the PDF through and
 * check that Print turns on only once the PDF viewer has loaded the PDF, and that a click on it
 * at once opens the print dialog.
 */
async function expectPrintToWaitFor(
    page: Page,
    bloomPid: number,
    held: IHeldRequest,
): Promise<void> {
    await expect(
        printButton(page),
        "Print turned on while the preview was still loading the PDF.",
    ).toBeDisabled();
    await startNotingWhenPrintTurnsOn(page);
    await held.release();
    await expect(
        printButton(page),
        "Print never turned on after the preview loaded the PDF.",
    ).toBeEnabled({ timeout: slowed(30000) });
    const readTiming = () =>
        page.evaluate(
            () =>
                (window as unknown as { e2ePrintTiming: IPrintTiming })
                    .e2ePrintTiming,
        );
    // With the fix the viewer has answered by now; without it, it answers a little later.
    await expect
        .poll(async () => (await readTiming()).viewerLoadedAt, {
            timeout: slowed(30000),
            message: "The PDF viewer never said that it had loaded the PDF.",
        })
        .toBeDefined();
    const timing = await readTiming();
    expect(
        timing.printOnAt,
        "Print turned on before the PDF viewer had loaded the PDF.",
    ).toBeGreaterThanOrEqual(timing.viewerLoadedAt!);
    await clickPrint(page, bloomPid);
    await cancelPrintDialog(bloomPid);
}

/**
 * From now on, keep from the page every answer that the preview's first PDF viewer gives, so that
 * to Bloom the viewer seems never to load the PDF, as WebView2's viewer now and then does not (it
 * stays at "0 of 0"). Answers from the viewer of any later load of the iframe go through. Returns
 * a function that reads how many answers it kept back, which shows that the viewer did answer and
 * the test kept it from Bloom, when the first answer that it let through came, and when Print
 * turned on (performance.now()).
 */
async function silenceFirstPdfViewer(
    page: Page,
): Promise<() => Promise<ISilencedViewer>> {
    await page.evaluate(() => {
        const state: ISilencedViewer = { loads: 0, kept: 0 };
        (window as unknown as { e2eSilenced: ISilencedViewer }).e2eSilenced =
            state;
        const button = document.querySelector<HTMLButtonElement>(
            '[data-testid="PublishTab.PrintButton"]',
        );
        if (!button) throw new Error("There is no Print button.");
        new MutationObserver(() => {
            if (!button.disabled && state.printOnAt === undefined)
                state.printOnAt = performance.now();
        }).observe(button, { attributes: true });
        // The load event does not bubble, but a listener for its capture phase on the document
        // sees each load of the preview's iframe.
        document.addEventListener(
            "load",
            (event) => {
                if (
                    event.target instanceof HTMLIFrameElement &&
                    event.target.src.includes(".pdf")
                )
                    state.loads++;
            },
            true,
        );
        // A listener for the capture phase on the window runs before Bloom's, so it can keep an
        // answer from it.
        window.addEventListener(
            "message",
            (event) => {
                if (event.data?.type !== "documentLoaded") return;
                if (state.loads <= 1) {
                    state.kept++;
                    event.stopImmediatePropagation();
                } else state.answerLetThroughAt ??= performance.now();
            },
            true,
        );
    });
    return () =>
        page.evaluate(
            () =>
                (window as unknown as { e2eSilenced: ISilencedViewer })
                    .e2eSilenced,
        );
}

interface ISilencedViewer {
    // Load events of the preview's iframe.
    loads: number;
    // Answers of the first viewer that were kept from Bloom.
    kept: number;
    answerLetThroughAt?: number;
    printOnAt?: number;
}

test("When the preview's PDF viewer never says that it has loaded the PDF, Bloom loads the preview again, and Print then opens the print dialog", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    await selectPublishDestination(page, "PDF & Print");
    await printButton(page).waitFor({
        state: "visible",
        timeout: slowed(30000),
    });
    const readSilenced = await silenceFirstPdfViewer(page);
    const pdfRequests: string[] = [];
    page.on("request", (request) => {
        if (/\.pdf($|\?)/.test(request.url())) pdfRequests.push(request.url());
    });

    await page.getByText("Booklet Insides", { exact: true }).click();
    await expect
        .poll(() => pdfRequests.length, {
            timeout: slowed(60000),
            message:
                "Bloom never loaded the preview again, though its PDF viewer never said that it had loaded the PDF.",
        })
        .toBeGreaterThanOrEqual(2);
    expect(
        pdfRequests[1],
        "The preview loaded another PDF, not the same one again.",
    ).toBe(pdfRequests[0]);
    expect(
        (await readSilenced()).kept,
        "The first PDF viewer never answered, so this test kept nothing from Bloom and checks nothing.",
    ).toBeGreaterThan(0);

    await expect(
        printButton(page),
        "Print never turned on after the preview was loaded again.",
    ).toBeEnabled({ timeout: slowed(30000) });
    // Bloom also turns Print on, with no answer, some seconds after the reload, so check that it was
    // the reloaded viewer's answer that turned it on.
    const silenced = await readSilenced();
    expect(
        silenced.answerLetThroughAt,
        "The reloaded PDF viewer's answer had not reached the page when Print turned on.",
    ).toBeDefined();
    const printOnAfterAnswer =
        silenced.printOnAt! - silenced.answerLetThroughAt!;
    expect(
        printOnAfterAnswer >= 0 && printOnAfterAnswer < 3000,
        `Print did not turn on when the reloaded PDF viewer said that it had loaded the PDF (it turned on ${printOnAfterAnswer} ms after the answer).`,
    ).toBe(true);
    await clickPrint(page, bloomApp.bloomPid);
    await cancelPrintDialog(bloomApp.bloomPid);
});

test("Print stays disabled until the preview has loaded the PDF, also when a cancel brings back an earlier PDF's path", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    await selectPublishDestination(page, "PDF & Print");
    await printButton(page).waitFor({
        state: "visible",
        timeout: slowed(30000),
    });

    const first = await chooseModeWithPdfHeld(page, "Simple");
    await expectPrintToWaitFor(page, bloomApp.bloomPid, first.held);

    // Bloom never gives two PDFs in a row the same path, but a cancelled PDF takes a path too, so
    // the PDF after it can get the path of the one before it.
    await page.getByText("Booklet Cover", { exact: true }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(
        printButton(page),
        "Print stayed on after the PDF was cancelled.",
    ).toBeDisabled({ timeout: slowed(30000) });

    const third = await chooseModeWithPdfHeld(page, "Booklet Insides");
    expect(
        third.request.url(),
        "The PDF after the cancelled one did not get the first PDF's path, so this test checks nothing.",
    ).toBe(first.request.url());
    await expectPrintToWaitFor(page, bloomApp.bloomPid, third.held);
});
