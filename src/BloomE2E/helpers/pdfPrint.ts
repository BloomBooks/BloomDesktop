// Drive and read the Publish tab's PDF & Print screen: its booklet modes, its print bleed check
// box, the PDF it previews, its Print button, the browser's print dialog that button opens, and
// the window of booklet print instructions Bloom shows beside that dialog.
//
// Two of those are outside the shell document:
//
//  - The print instructions are a small WinForms window of their own (PublishPdfApi opens it), with
//    its own WebView2, so they are a separate CDP page, found by the bundle name in its title.
//  - The print dialog is the browser's own print preview. CDP cannot see it, does not capture it in
//    a screenshot, and cannot send it keys. It is reached over Windows UI Automation instead, as a
//    button named "Cancel" inside Bloom's window. While it is open, the shell document below it
//    takes no clicks (the workspace tabs, for one), so a test closes it before doing anything else.
//    See AUTOMATION-DEBT.md, "The browser's print dialog is reachable only over UI Automation".

import { execFileSync } from "node:child_process";
import { constants as zlibConstants, inflateSync } from "node:zlib";
import { expect, type Browser, type Page } from "@playwright/test";
import { apiGet } from "./api";
import type { IPixelSize } from "./images";
import type { IPicturePoint, IRgba } from "./paintedPixels";
import { selectPublishDestination } from "./publish";
import { slowed } from "../fixtures/slowMode";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

/** The PDF & Print screen's booklet modes, by the label each one shows. */
export type PdfMode = "Simple" | "Booklet Cover" | "Booklet Insides";

/**
 * The bundle the print instructions window loads, which ReactControl.cs puts in its page's title
 * (as "ReactControl (printInstructionsBundle)", or with "Vite " before the name under a dev server).
 */
const kPrintInstructionsBundle = "printInstructionsBundle";

/**
 * Open Publish > PDF & Print and choose one of its booklet modes, the way a person does: a click on
 * the mode's button. Returns when Bloom has made the PDF and the Print button can be used.
 *
 * It must be the first mode chosen since the screen opened: the Print button stays enabled for the
 * PDF that is showing until Bloom has made the next one, so after a second choice it would not say
 * whether the new PDF is ready.
 *
 * `timeout` is how long Bloom may take to make the PDF, two minutes unless the caller says. A long
 * picture book needs more: after BloomPdfMaker, Bloom's Ghostscript pass takes about a second a page
 * on a GitHub runner.
 */
export async function choosePdfMode(
    page: Page,
    mode: PdfMode,
    { timeout = slowed(120000) }: { timeout?: number } = {},
): Promise<void> {
    await selectPublishDestination(page, "PDF & Print");
    const printButton = page.getByRole("button", { name: "Print..." });
    await printButton.waitFor({ state: "visible", timeout: slowed(30000) });
    expect(
        await printButton.isEnabled(),
        "The Print button was already enabled before any mode was chosen, so it cannot tell when the PDF is ready.",
    ).toBe(false);
    await page.getByText(mode, { exact: true }).click();
    try {
        await expect(
            printButton,
            `Print was never enabled for the ${mode} PDF.`,
        ).toBeEnabled({ timeout });
    } catch (error) {
        throw new Error(
            `${(error as Error).message}\n\nThe PDF preview: ${await describePdfPreview(page)}`,
            { cause: error },
        );
    }
}

/**
 * Say what the PDF & Print screen's preview shows, for the message of a test that found Print still
 * disabled: whether there is a preview and of what, which document it holds and whether that has
 * the PDF viewer's <embed>, and what the viewer answers about loading the PDF. Until the iframe has
 * something to show for its src, it holds a blank document, "about:blank". A viewer that says
 * nothing does not by itself keep Print disabled: Bloom stops waiting for it 10 seconds after the
 * iframe's load event (pdfViewerLoaded.ts). This never throws, so it cannot hide the failure it
 * describes.
 */
async function describePdfPreview(page: Page): Promise<string> {
    let timer: NodeJS.Timeout | undefined;
    const noAnswer = new Promise<string>((resolve) => {
        timer = setTimeout(
            () => resolve("the page did not answer when asked about it."),
            slowed(15000),
        );
    });
    const description = page
        .evaluate(async (viewerDeadline) => {
            const iframe = document.querySelector<HTMLIFrameElement>(
                'iframe[src*="pdf" i]',
            );
            if (!iframe)
                return "there is no preview iframe, so the screen was not given a PDF to show.";
            const src = `iframe src "${iframe.getAttribute("src")}"`;
            const previewDocument = iframe.contentDocument;
            if (!previewDocument)
                return `${src}; its document cannot be read, as when the browser shows an error page.`;
            const state = `${src}; its document is "${previewDocument.URL}", readyState "${previewDocument.readyState}"`;
            const embed = previewDocument.querySelector("embed");
            if (!embed) return `${state}, with no <embed>.`;
            // The viewer answers a post to its <embed> once it has loaded the PDF or failed to, and
            // drops what is posted before it listens, so post until it answers (as
            // pdfViewerLoaded.ts does).
            const viewer = embed as unknown as {
                postMessage(message: unknown): void;
            };
            let answer: string | undefined;
            const onMessage = (event: MessageEvent) => {
                if (event.data?.type === "documentLoaded")
                    answer = JSON.stringify(event.data);
            };
            window.addEventListener("message", onMessage);
            const deadline = performance.now() + viewerDeadline;
            while (!answer && performance.now() < deadline) {
                viewer.postMessage({ type: "initialize" });
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            window.removeEventListener("message", onMessage);
            return `${state}, with an <embed>; the PDF viewer ${
                answer
                    ? `answered ${answer}`
                    : `did not say within ${viewerDeadline} ms whether it had loaded the PDF`
            }.`;
        }, slowed(5000))
        .catch((error) => `asking the page about it failed: ${String(error)}`);
    try {
        return await Promise.race([description, noAnswer]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Open Publish > PDF & Print and tick or untick "Exclude print bleed around page edges", the way a
 * person does, and return once Bloom has the choice. Unticked, the PDF of a book that uses full
 * bleed is made with its bleed, on paper larger than the page; ticked, which is how a book starts,
 * it is made at the size of the page.
 *
 * Bloom offers the box only for a book that uses full bleed (Book and Page Settings > Print
 * Publishing), so this fails for any other book. Call it before choosePdfMode(), which needs to be
 * the first thing to make a PDF on the screen.
 */
export async function setExcludePrintBleed(
    page: Page,
    exclude: boolean,
): Promise<void> {
    await selectPublishDestination(page, "PDF & Print");
    const checkbox = page.getByRole("checkbox", {
        name: "Exclude print bleed around page edges",
    });
    await checkbox.waitFor({ state: "visible", timeout: slowed(30000) });
    // The box is disabled until the screen has heard from Bloom that the book uses full bleed.
    await expect(
        checkbox,
        'Bloom does not offer "Exclude print bleed around page edges", which it does only for a book that uses full bleed.',
    ).toBeEnabled({ timeout: slowed(30000) });
    // The box shows as unticked until the screen has heard from Bloom what the book has, so wait
    // for it to show that before deciding whether it needs a click.
    const excludedNow =
        (await apiGet(page, "publish/pdf/excludePrintBleed")).body === "true";
    await expect(
        checkbox,
        'The "Exclude print bleed around page edges" box never showed what Bloom has for the book.',
    ).toBeChecked({ checked: excludedNow, timeout: slowed(30000) });
    if (excludedNow !== exclude) await checkbox.click();
    await expect(checkbox).toBeChecked({ checked: exclude });
    await expect
        .poll(
            async () =>
                (await apiGet(page, "publish/pdf/excludePrintBleed")).body,
            {
                message: `Bloom never took "Exclude print bleed around page edges" being ${exclude ? "ticked" : "unticked"}.`,
            },
        )
        .toBe(String(exclude));
}

/**
 * The PDF that the PDF & Print screen is previewing, as text with one character for each byte of
 * the file. Bloom writes the objects that describe a PDF's pages uncompressed, so they can be read
 * from this text.
 *
 * The file is read by the test's own process, not by the page: the PDF of a long book full of
 * pictures runs to hundreds of megabytes, and copying that into a string inside Bloom's browser
 * closed the browser.
 */
async function readPreviewedPdf(page: Page): Promise<string> {
    const preview = page.locator('iframe[src*="pdf" i]');
    await expect(
        preview,
        "The PDF & Print screen is not previewing a PDF.",
    ).toHaveCount(1, { timeout: slowed(30000) });
    const src = await preview.getAttribute("src");
    if (!src) throw new Error("The PDF preview has no address.");
    const response = await page.request.get(new URL(src, page.url()).href, {
        timeout: slowed(120000),
    });
    if (response.status() !== 200)
        throw new Error(
            `Reading the previewed PDF (${src}) gave status ${response.status()}.`,
        );
    return (await response.body()).toString("latin1");
}

/**
 * The object that describes each page of a PDF (its "page object"), as the text of the object.
 * They come in the order the file holds them, which need not be the order of the pages.
 */
function getPdfPageObjects(pdf: string): string[] {
    const pageObjects: string[] = [];
    for (const match of pdf.matchAll(/\/Type\s*\/Page(?![a-zA-Z])/g)) {
        const start = pdf.lastIndexOf(" obj", match.index);
        const end = pdf.indexOf("endobj", match.index);
        if (start < 0 || end < 0)
            throw new Error(
                "A page of the previewed PDF is not inside an object, so its boxes cannot be read.",
            );
        pageObjects.push(pdf.slice(start, end));
    }
    if (pageObjects.length === 0)
        throw new Error("No pages could be read from the previewed PDF.");
    return pageObjects;
}

/**
 * How many pages the PDF that the PDF & Print screen is previewing has, read from the PDF file
 * itself (its page objects). Call it after choosePdfMode().
 */
export async function getPdfPreviewPageCount(page: Page): Promise<number> {
    return getPdfPageObjects(await readPreviewedPdf(page)).length;
}

/**
 * The text of the object numbered `number` in a PDF, from its number up to the data of its stream
 * if it has one, or else to its end. Throws when the file has no such object.
 */
function readPdfObject(pdf: string, number: string): string {
    const start = new RegExp(`(?:^|[\\r\\n])${number}\\s+\\d+\\s+obj`).exec(
        pdf,
    );
    if (!start) throw new Error(`The previewed PDF has no object ${number}.`);
    const ends = [
        pdf.indexOf("endobj", start.index),
        pdf.indexOf("stream", start.index),
    ].filter((end) => end >= 0);
    return pdf.slice(start.index, Math.min(...ends));
}

/**
 * The data of the stream object numbered `number` in a PDF, as text with one character for each
 * byte, decompressed when it is compressed the usual way (FlateDecode). Throws for any other
 * compression, which a page's or a form's drawing instructions do not use.
 */
function readPdfStream(pdf: string, number: string): string {
    const start = new RegExp(`(?:^|[\\r\\n])${number}\\s+\\d+\\s+obj`).exec(
        pdf,
    );
    if (!start) throw new Error(`The previewed PDF has no object ${number}.`);
    const keyword = /stream\r?\n/g;
    keyword.lastIndex = start.index;
    const found = keyword.exec(pdf);
    const end = pdf.indexOf("endobj", start.index);
    if (!found || (end >= 0 && end < found.index))
        throw new Error(
            `Object ${number} of the previewed PDF is not a stream.`,
        );
    const dictionary = pdf.slice(start.index, found.index);
    const dataStart = found.index + found[0].length;
    // The length is given in the dictionary, or in an object of its own that it refers to.
    const length = /\/Length\s+(\d+)(\s+\d+\s+R)?/.exec(dictionary);
    if (!length)
        throw new Error(
            `Stream ${number} of the previewed PDF gives no length.`,
        );
    const byteCount = length[2]
        ? Number(/obj\s+(\d+)/.exec(readPdfObject(pdf, length[1]))![1])
        : Number(length[1]);
    const data = Buffer.from(
        pdf.slice(dataStart, dataStart + byteCount),
        "latin1",
    );
    if (!/\/Filter/.test(dictionary)) return data.toString("latin1");
    if (!/\/Filter\s*\/FlateDecode(?![a-zA-Z])/.test(dictionary))
        throw new Error(
            `Stream ${number} of the previewed PDF is compressed in a way this cannot read: ${dictionary}`,
        );
    // The PDF maker leaves out the end-of-data check that zlib expects (seen in a booklet's
    // streams), so take what decompresses without asking for it.
    return inflateSync(data, {
        finishFlush: zlibConstants.Z_SYNC_FLUSH,
    }).toString("latin1");
}

/** The numbers of the objects that a piece of a PDF refers to, e.g. "21" for "21 0 R", in order. */
function readPdfReferences(text: string): string[] {
    return [...text.matchAll(/(\d+)\s+\d+\s+R(?![a-zA-Z])/g)].map(
        (match) => match[1],
    );
}

/**
 * The page objects of a PDF in the order of its pages, read from its page tree: the catalog names
 * the root of the tree, and each node lists its children (Kids), which are pages or further nodes.
 */
function getPdfPageObjectsInPageOrder(pdf: string): string[] {
    const catalog = /\/Type\s*\/Catalog(?![a-zA-Z])/.exec(pdf);
    const root =
        catalog &&
        /\/Pages\s+(\d+)\s+\d+\s+R/.exec(
            pdf.slice(
                pdf.lastIndexOf(" obj", catalog.index),
                pdf.indexOf("endobj", catalog.index),
            ),
        );
    if (!root)
        throw new Error(
            "The previewed PDF's catalog does not name its page tree, so the order of its pages cannot be read.",
        );
    const pagesUnder = (number: string): string[] => {
        const node = readPdfObject(pdf, number);
        if (!/\/Type\s*\/Pages(?![a-zA-Z])/.test(node)) return [node];
        const kids = /\/Kids\s*\[([^\]]*)\]/.exec(node);
        if (!kids)
            throw new Error(
                `A node of the previewed PDF's page tree lists no pages: ${node}`,
            );
        return readPdfReferences(kids[1]).flatMap(pagesUnder);
    };
    return pagesUnder(root[1]);
}

/**
 * The size in pixels of each picture drawn on each page of the PDF that the PDF & Print screen is
 * previewing, read from the PDF file itself: one list for each page, in the order of the PDF's
 * pages. Call it after choosePdfMode().
 *
 * Bloom's PDF maker puts a picture into the PDF at the size of its file, so a picture of a known
 * size that is listed for a page was found and drawn on that page when the PDF was made, and one
 * that is missing was not. Each picture is listed once: the second image in which a PDF holds a
 * picture's transparency belongs to the picture, not to the page, and is not listed.
 *
 * A booklet's sheet (Booklet Cover or Booklet Insides) draws each page of the book as a form (a
 * Form XObject) of its own, which holds that page's pictures. Pass `booklet` true for those, and
 * the pictures of the forms each sheet draws are listed for the sheet. Without it a form's
 * pictures are not listed: a page of a Simple PDF can draw small images of Bloom's own in forms.
 */
export async function getPdfPreviewPicturesByPage(
    page: Page,
    booklet = false,
): Promise<IPixelSize[][]> {
    const pdf = await readPreviewedPdf(page);
    return getPdfPageObjectsInPageOrder(pdf).map((pageObject) => {
        // A page's drawing instructions are in its content streams, which it refers to.
        const contents = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(
            pageObject,
        );
        if (!contents)
            throw new Error(
                `A page of the previewed PDF has no content: ${pageObject}`,
            );
        return getPicturesDrawnBy(
            pdf,
            pageObject,
            readPdfReferences(contents[1]),
            booklet,
        );
    });
}

/**
 * The size in pixels of each picture that a page object, or a form, draws: the images among the
 * things its resources name (XObjects) that its drawing instructions (in the streams numbered
 * `contentStreams`) paint, and, when `inForms` is true, the images that the forms it paints draw
 * in the same way. A thing its resources name but its instructions never paint is not listed.
 */
function getPicturesDrawnBy(
    pdf: string,
    drawer: string,
    contentStreams: string[],
    inForms: boolean,
): IPixelSize[] {
    return listPicturesDrawnBy(pdf, drawer, contentStreams, inForms).map(
        ({ width, height }) => ({ width, height }),
    );
}

/** A picture a PDF page or form draws: its size, and the number of the image object holding it. */
interface IPdfImageObject extends IPixelSize {
    number: string;
}

/** getPicturesDrawnBy, keeping the number of each picture's image object. */
function listPicturesDrawnBy(
    pdf: string,
    drawer: string,
    contentStreams: string[],
    inForms: boolean,
): IPdfImageObject[] {
    // What a page or form draws with is in its resources, which it holds or refers to.
    const elsewhere = /\/Resources\s+(\d+)\s+\d+\s+R/.exec(drawer);
    const resources = elsewhere ? readPdfObject(pdf, elsewhere[1]) : drawer;
    // The list of what it draws is in the resources, or in an object of its own that they refer to.
    const drawn = /\/XObject\s*(?:<<([^>]*)>>|(\d+)\s+\d+\s+R)/.exec(resources);
    if (!drawn) return [];
    const list = drawn[1] ?? readPdfObject(pdf, drawn[2]);
    // The instructions paint a thing by its name in that list: "/Im0 Do".
    const painted = new Set<string>();
    for (const number of contentStreams)
        for (const match of readPdfStream(pdf, number).matchAll(
            /\/([^\s/<>[\]()]+)\s+Do(?![a-zA-Z])/g,
        ))
            painted.add(match[1]);
    const sizes: IPdfImageObject[] = [];
    for (const [, name, number] of list.matchAll(
        /\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g,
    )) {
        if (!painted.has(name)) continue;
        // An image or a form is a stream, and a PDF never compresses the dictionary that describes
        // a stream, so it can be read from the text of the file.
        const dictionary = readPdfObject(pdf, number);
        if (/\/Subtype\s*\/Form(?![a-zA-Z])/.test(dictionary)) {
            // A form's drawing instructions are its own stream.
            if (inForms)
                sizes.push(
                    ...listPicturesDrawnBy(pdf, dictionary, [number], false),
                );
            continue;
        }
        if (!/\/Subtype\s*\/Image(?![a-zA-Z])/.test(dictionary)) continue;
        const width = /\/Width\s+(\d+)/.exec(dictionary);
        const height = /\/Height\s+(\d+)/.exec(dictionary);
        if (!width || !height)
            throw new Error(
                `A picture in the previewed PDF does not give its size: ${dictionary}`,
            );
        sizes.push({
            width: Number(width[1]),
            height: Number(height[1]),
            number,
        });
    }
    return sizes;
}

/**
 * Each picture that page `pageIndex` (from 0) of the PDF the PDF & Print screen is previewing
 * draws, with its size and its colours at each of `points` (fractions of its width and height),
 * read from the image in the PDF file itself. Call it after choosePdfMode().
 *
 * Unlike getPdfPreviewPicturesByPage this tells apart two pictures of one size, so a test can see
 * that a page draws its own picture: compare the colours with readImageFileColors of the book's
 * file. A picture's transparency is kept in a second image (its SMask), which this does not read,
 * so every colour comes back opaque. Throws for an image stored in a way this cannot read, rather
 * than report colours it did not read.
 */
export async function getPdfPreviewPictureColors(
    page: Page,
    pageIndex: number,
    points: IPicturePoint[],
): Promise<(IPixelSize & { colors: IRgba[] })[]> {
    const pdf = await readPreviewedPdf(page);
    const pageObject = getPdfPageObjectsInPageOrder(pdf)[pageIndex];
    if (!pageObject)
        throw new Error(`The previewed PDF has no page ${pageIndex + 1}.`);
    const contents = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(pageObject);
    if (!contents)
        throw new Error(
            `A page of the previewed PDF has no content: ${pageObject}`,
        );
    return listPicturesDrawnBy(
        pdf,
        pageObject,
        readPdfReferences(contents[1]),
        false,
    ).map(({ width, height, number }) => ({
        width,
        height,
        colors: readPdfImageColors(pdf, number, width, height, points),
    }));
}

/**
 * The colours at `points` of the image object numbered `number`, which is `width` by `height`
 * pixels: 8 bits a channel, grey or RGB (directly, or through an ICC profile), compressed with
 * FlateDecode, its rows perhaps PNG-filtered (a Predictor of 10 or more).
 */
function readPdfImageColors(
    pdf: string,
    number: string,
    width: number,
    height: number,
    points: IPicturePoint[],
): IRgba[] {
    const dictionary = readPdfObject(pdf, number);
    if (!/\/BitsPerComponent\s+8(?!\d)/.test(dictionary))
        throw new Error(
            `A picture in the previewed PDF does not have 8 bits a channel: ${dictionary}`,
        );
    const iccProfile =
        /\/ColorSpace\s*\[\s*\/ICCBased\s+(\d+)\s+\d+\s+R\s*\]/.exec(
            dictionary,
        );
    let channels = NaN;
    if (/\/ColorSpace\s*\/DeviceRGB(?![a-zA-Z])/.test(dictionary)) channels = 3;
    else if (/\/ColorSpace\s*\/DeviceGray(?![a-zA-Z])/.test(dictionary))
        channels = 1;
    else if (iccProfile)
        channels = Number(
            /\/N\s+(\d+)/.exec(readPdfObject(pdf, iccProfile[1]))?.[1],
        );
    if (channels !== 1 && channels !== 3)
        throw new Error(
            `A picture in the previewed PDF has colours this cannot read: ${dictionary}`,
        );
    const data = Buffer.from(readPdfStream(pdf, number), "latin1");
    const rowBytes = width * channels;
    const predictor = Number(/\/Predictor\s+(\d+)/.exec(dictionary)?.[1] ?? 1);
    let pixels: Buffer;
    if (predictor >= 10)
        pixels = unfilterPngRows(data, rowBytes, height, channels);
    else if (predictor === 1) pixels = data;
    else
        throw new Error(
            `A picture in the previewed PDF uses a predictor this cannot read: ${dictionary}`,
        );
    if (pixels.length < rowBytes * height)
        throw new Error(
            `A picture in the previewed PDF holds ${pixels.length} bytes, too few for ${width} by ${height}.`,
        );
    return points.map(({ x, y }) => {
        const column = Math.min(width - 1, Math.floor(x * width));
        const row = Math.min(height - 1, Math.floor(y * height));
        const at = row * rowBytes + column * channels;
        return channels === 1
            ? { r: pixels[at], g: pixels[at], b: pixels[at], a: 255 }
            : { r: pixels[at], g: pixels[at + 1], b: pixels[at + 2], a: 255 };
    });
}

/**
 * Undo PNG row filtering: each row of `data` starts with a byte saying how it was filtered against
 * the pixel on its left and the row above (PNG's filter types 0 to 4).
 */
function unfilterPngRows(
    data: Buffer,
    rowBytes: number,
    height: number,
    channels: number,
): Buffer {
    const pixels = Buffer.alloc(rowBytes * height);
    for (let row = 0; row < height; row++) {
        const filter = data[row * (rowBytes + 1)];
        const from = row * (rowBytes + 1) + 1;
        const here = row * rowBytes;
        const above = here - rowBytes;
        for (let i = 0; i < rowBytes; i++) {
            const left = i >= channels ? pixels[here + i - channels] : 0;
            const up = row > 0 ? pixels[above + i] : 0;
            const upLeft =
                row > 0 && i >= channels ? pixels[above + i - channels] : 0;
            let guess: number;
            if (filter === 0) guess = 0;
            else if (filter === 1) guess = left;
            else if (filter === 2) guess = up;
            else if (filter === 3) guess = (left + up) >> 1;
            else if (filter === 4) {
                const p = left + up - upLeft;
                const pa = Math.abs(p - left);
                const pb = Math.abs(p - up);
                const pc = Math.abs(p - upLeft);
                // PNG's Paeth rule: the neighbour nearest p, left first, then up, on a tie.
                if (pa <= pb && pa <= pc) guess = left;
                else if (pb <= pc) guess = up;
                else guess = upLeft;
            } else
                throw new Error(
                    `A picture in the previewed PDF has a row filtered in a way this cannot read (${filter}).`,
                );
            pixels[here + i] = (data[from + i] + guess) & 0xff;
        }
    }
    return pixels;
}

/** A rectangle on a PDF page, in millimetres from the left and bottom edges of the paper. */
export interface IPdfBox {
    left: number;
    bottom: number;
    right: number;
    top: number;
}

/** The boxes a PDF records for one of its pages. */
export interface IPdfPageBoxes {
    /** The whole sheet (the MediaBox): what a PDF reader reports as the paper size. */
    paper: IPdfBox;
    /**
     * Where the printer cuts the sheet (the TrimBox), which a PDF reader can draw as trim lines.
     * Undefined when the PDF records none for the page, as when it is made without print bleed.
     */
    trim?: IPdfBox;
    /**
     * How far the printing runs past the cut (the BleedBox), which a PDF reader can draw as bleed
     * lines. Undefined when the PDF records none for the page.
     */
    bleed?: IPdfBox;
}

const kMillimetresPerPoint = 25.4 / 72;

/**
 * The paper size, the trim box and the bleed box of each page of the PDF that the PDF & Print
 * screen is previewing, read from the PDF file itself. Call it after choosePdfMode().
 *
 * These are what Acrobat shows as the page size under File > Properties, and as the trim and
 * bleed lines when "Show art, trim, & bleed boxes" is on. The pages come in the order the file
 * holds them, which need not be the order of the book's pages.
 */
export async function getPdfPreviewPageBoxes(
    page: Page,
): Promise<IPdfPageBoxes[]> {
    const pdf = await readPreviewedPdf(page);
    return getPdfPageObjects(pdf).map((pageObject) => {
        const paper = readPaperSize(pdf, pageObject);
        if (!paper)
            throw new Error(
                `A page of the previewed PDF has no paper size (MediaBox): ${pageObject}`,
            );
        // A page has a trim or bleed box only when its own object gives one: unlike the paper
        // size, a PDF reader does not take these from the page tree.
        return {
            paper,
            trim: readPdfBox(pageObject, "TrimBox"),
            bleed: readPdfBox(pageObject, "BleedBox"),
        };
    });
}

/**
 * The paper size (MediaBox) of a PDF page, in millimetres. A page that does not give it itself
 * takes it from the node of the page tree it belongs to, as the PDF format says.
 */
function readPaperSize(pdf: string, pdfObject: string): IPdfBox | undefined {
    const own = readPdfBox(pdfObject, "MediaBox");
    if (own) return own;
    const parent = /\/Parent\s+(\d+)\s+(\d+)\s+R/.exec(pdfObject);
    if (!parent) return undefined;
    const parentStart = new RegExp(
        `(?:^|[\\r\\n])${parent[1]}\\s+${parent[2]}\\s+obj`,
    ).exec(pdf);
    if (!parentStart) return undefined;
    const parentEnd = pdf.indexOf("endobj", parentStart.index);
    return readPaperSize(pdf, pdf.slice(parentStart.index, parentEnd));
}

/**
 * One box that a PDF object gives, e.g. "TrimBox", in millimetres; undefined when the object does
 * not give that box.
 */
function readPdfBox(pdfObject: string, boxName: string): IPdfBox | undefined {
    const box = new RegExp(`/${boxName}\\s*\\[([^\\]]*)\\]`).exec(pdfObject);
    if (!box) return undefined;
    const numbers = box[1].trim().split(/\s+/).map(Number);
    if (numbers.length !== 4 || numbers.some((n) => Number.isNaN(n)))
        throw new Error(
            `The previewed PDF has a ${boxName} that is not four numbers: "${box[0]}".`,
        );
    const [x1, y1, x2, y2] = numbers.map((n) => n * kMillimetresPerPoint);
    // The format allows any two opposite corners, in either order.
    return {
        left: Math.min(x1, x2),
        bottom: Math.min(y1, y2),
        right: Math.max(x1, x2),
        top: Math.max(y1, y2),
    };
}

/**
 * Click the PDF & Print screen's Print button, which opens the browser's print dialog. Returns
 * when that dialog is showing. The click does not wait for the page to settle, because the print
 * dialog holds the page while it is open.
 */
export async function clickPrint(page: Page, bloomPid: number): Promise<void> {
    await page
        .getByRole("button", { name: "Print..." })
        .click({ noWaitAfter: true });
    await expect
        .poll(() => isPrintDialogOpen(bloomPid), {
            // The browser makes a preview of every page before the dialog shows its buttons.
            timeout: slowed(60000),
            message: "The print dialog never opened after Print was clicked.",
        })
        .toBe(true);
}

/** True while the browser's print dialog is open in this Bloom. Read over UI Automation. */
export function isPrintDialogOpen(bloomPid: number): boolean {
    return runPrintDialogUia(bloomPid, "find") === "found";
}

/**
 * Close the browser's print dialog with its Cancel button, as a person would, and return when it
 * has closed.
 */
export async function cancelPrintDialog(bloomPid: number): Promise<void> {
    expect(
        runPrintDialogUia(bloomPid, "cancel"),
        "There was no print dialog to cancel.",
    ).toBe("found");
    await expect
        .poll(() => isPrintDialogOpen(bloomPid), {
            message:
                "The print dialog was still open after its Cancel button was pressed.",
        })
        .toBe(false);
}

/**
 * Find the print dialog's Cancel button in Bloom's window over UI Automation, and optionally press
 * it (InvokePattern: no pointer or keyboard) and wait for the dialog to close. Prints "found" or
 * "missing".
 */
function runPrintDialogUia(
    bloomPid: number,
    action: "find" | "cancel",
): string {
    // The print preview names its Cancel button with the class "cancel", which sets it apart from
    // any Cancel button a Bloom dialog might show at the same time.
    const script = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int p);
}
'@
function ForegroundPid { $p = 0; [Fg]::GetWindowThreadProcessId([Fg]::GetForegroundWindow(), [ref]$p) | Out-Null; $p }
$A = [System.Windows.Automation.AutomationElement]
$byClass = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, 'cancel')
${kUiaWindowsByHandle}
# Bloom's windows are found by handle; the print dialog is part of a WebView2's page, which has no
# window of its own, so the button is searched for in UI Automation's tree inside each window.
foreach ($window in @(TopLevelWindowsOf ${bloomPid})) {
  $button = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $byClass)
  if ($button) {
    if ('${action}' -eq 'cancel') {
      # Pressing Cancel over UI Automation lets Bloom take the foreground when the dialog
      # closes, and then whatever the developer types goes to Bloom (a space presses Print
      # again). So hand the foreground straight back to whoever had it, until the dialog is gone.
      $before = [Fg]::GetForegroundWindow()
      $beforeWasBloom = (ForegroundPid) -eq ${bloomPid}
      $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
      function GiveBack { if (-not $beforeWasBloom -and (ForegroundPid) -eq ${bloomPid}) { [Fg]::SetForegroundWindow($before) | Out-Null } }
      # Bounded, so a dialog that never closes fails cancelPrintDialog's own check instead.
      $watch = [Diagnostics.Stopwatch]::StartNew()
      do { GiveBack } while ($watch.ElapsedMilliseconds -lt 30000 -and $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $byClass))
      GiveBack
    }
    'found'; exit
  }
}
'missing'`;
    return execFileSync(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        { encoding: "utf8" },
    ).trim();
}

/**
 * The page of the print instructions window, or undefined when it is not open.
 */
async function findPrintInstructionsPage(
    browser: Browser,
): Promise<Page | undefined> {
    for (const candidate of browser.contexts().flatMap((c) => c.pages())) {
        // A page can close while we are asking; that one is not the window we want.
        const title = await candidate.title().catch(() => "");
        if (title.includes(kPrintInstructionsBundle)) return candidate;
    }
    return undefined;
}

/**
 * Wait for the print instructions window and return what it says: its heading, then each line
 * of settings, then the note, if any.
 */
export async function getPrintInstructions(page: Page): Promise<string[]> {
    const browser = page.context().browser()!;
    let instructions: Page | undefined;
    await expect
        .poll(
            async () => {
                instructions = await findPrintInstructionsPage(browser);
                return instructions !== undefined;
            },
            { message: "The print instructions window never opened." },
        )
        .toBe(true);
    const content = instructions!.locator(".print-instructions");
    await content.waitFor({ state: "visible", timeout: slowed(30000) });
    return (await content.innerText())
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
}

/**
 * Wait until the print instructions window shows all of its text, with nothing scrolled out of
 * sight. It waits because the window's page can still be laying its text out.
 */
export async function expectAllPrintInstructionsShowing(
    page: Page,
): Promise<void> {
    const instructions = await findPrintInstructionsPage(
        page.context().browser()!,
    );
    expect(
        instructions,
        "The print instructions window is not open.",
    ).toBeDefined();
    const window = instructions!.locator(".print-instructions");
    await expect
        .poll(
            () =>
                window.evaluate(
                    (element) => element.scrollHeight - element.clientHeight,
                ),
            {
                message:
                    "The print instructions window is too small for its text, so this many pixels of it are scrolled out of sight.",
            },
        )
        .toBeLessThanOrEqual(0);
}

/** True when the print instructions window is open. Reads the state once, without waiting. */
export async function isPrintInstructionsWindowOpen(
    page: Page,
): Promise<boolean> {
    return (
        (await findPrintInstructionsPage(page.context().browser()!)) !==
        undefined
    );
}

/** A picture a PDF page draws: the size of its file, and where it lands on the page. */
export interface IPdfPicture extends IPixelSize {
    /** Where the whole picture lands. */
    box: IPdfBox;
    /**
     * The part of `box` that shows: what is left of it inside the clipping region the page sets
     * when it paints the picture. Undefined when none of it shows.
     */
    shownBox?: IPdfBox;
    /** True when the page draws it inside a form (a Form XObject) rather than directly. */
    inForm: boolean;
    /**
     * True when the picture stands the right way up on the paper: its top toward the top of the
     * paper, and neither turned nor mirrored. False when it is drawn upside down, on its side or
     * mirrored.
     */
    upright: boolean;
}

/** A shape a PDF page fills with colour, such as a page background or a bar. */
export interface IPdfFill {
    /** The part of the shape that shows: its bounding box, cut to the clipping region. */
    box: IPdfBox;
    /**
     * How many of the page's pictures (in the order of `pictures`) were painted before it. A fill
     * painted after a picture lies on top of it wherever the two overlap.
     */
    picturesPaintedBefore: number;
    /**
     * The colour it is filled with, as the page last set its fill colour before painting it: one
     * component for grey, three for RGB, four for CMYK, each from 0 to 1. Undefined when the page
     * set none, or filled with a pattern.
     */
    color?: number[];
}

/** A straight line a PDF page draws, from one point to another, in millimetres from the paper's bottom left. */
export interface IPdfLineSegment {
    from: { x: number; y: number };
    to: { x: number; y: number };
}

/** A shape a PDF page outlines with a line of colour, such as the border of a box. */
export interface IPdfStroke {
    /**
     * Its bounding box, cut to the clipping region (the line's own width is not counted, so a
     * line straight across the page has a box with no height, and one straight up it no width).
     */
    box: IPdfBox;
    /**
     * The colour of the line, as the page last set its stroke colour before drawing it, in the
     * same form as IPdfFill's `color`. Undefined when the page set none, or used a pattern.
     */
    color?: number[];
    /**
     * The straight lines of the outline, not cut to the clipping region: each side of a
     * rectangle, each line segment, and the line that closes a subpath. Curves are left out, so
     * a rounded corner leaves a gap between the lines on either side of it.
     */
    lines: IPdfLineSegment[];
}

/** One piece of text a PDF page draws, usually a line: its words, and where its baseline starts. */
export interface IPdfTextRun {
    text: string;
    /** Millimetres from the left edge of the paper. */
    x: number;
    /** Millimetres from the bottom edge of the paper. */
    y: number;
    /** True when the page draws it inside a form (a Form XObject) rather than directly. */
    inForm: boolean;
}

/**
 * What one page of the PDF that the PDF & Print screen is previewing draws, read from the PDF file
 * itself: each picture with where it lands, each piece of text with where it starts and its words,
 * each shape it fills with colour, with where it lands and which pictures it was painted over, and
 * each shape it outlines, with where it lands and the colour of its line.
 * `pageIndex` counts the PDF's pages from 0, in their order. Call it after choosePdfMode().
 *
 * This follows the page's drawing instructions the way a PDF reader does, as far as Bloom's PDF
 * maker (Chromium's) uses them: the q/Q/cm operators that place things, the path and W/W*
 * operators that clip (each clipping path is taken as its bounding box, and a form's BBox clips
 * too), the operators that fill a path (each filled path is taken as its bounding box, with the colour that
 * the g/rg/k/sc/scn operators last set) or outline it (likewise, with the colour that
 * G/RG/K/SC/SCN last set), the Do
 * operator that paints a picture, and the BT/Tf/Tm/Td/Tj/TJ operators that draw text. The words come from each
 * font's ToUnicode map, which is how a PDF reader copies text. A form the page paints is followed
 * into, so what it draws is listed too, marked as drawn in a form. Instructions that draw in a way
 * this does not follow throw, rather than report a page as drawing less than it does.
 */
export async function getPdfPreviewPageDrawing(
    page: Page,
    pageIndex: number,
): Promise<{
    pictures: IPdfPicture[];
    texts: IPdfTextRun[];
    fills: IPdfFill[];
    strokes: IPdfStroke[];
}> {
    const pdf = await readPreviewedPdf(page);
    const pageObject = getPdfPageObjectsInPageOrder(pdf)[pageIndex];
    if (!pageObject)
        throw new Error(`The previewed PDF has no page ${pageIndex + 1}.`);
    const contents = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(pageObject);
    if (!contents)
        throw new Error(
            `A page of the previewed PDF has no content: ${pageObject}`,
        );
    const pictures: IPdfPicture[] = [];
    const texts: IPdfTextRun[] = [];
    const fills: IPdfFill[] = [];
    const strokes: IPdfStroke[] = [];
    followPdfInstructions(
        pdf,
        readPdfReferences(contents[1])
            .map((number) => readPdfStream(pdf, number))
            .join("\n"),
        pageObject,
        [1, 0, 0, 1, 0, 0],
        undefined,
        false,
        pictures,
        texts,
        fills,
        strokes,
    );
    return { pictures, texts, fills, strokes };
}

type PdfMatrix = [number, number, number, number, number, number];

/** The matrix product m × n, as PDF combines its transformation matrices. */
function multiplyPdfMatrices(m: PdfMatrix, n: PdfMatrix): PdfMatrix {
    return [
        m[0] * n[0] + m[1] * n[2],
        m[0] * n[1] + m[1] * n[3],
        m[2] * n[0] + m[3] * n[2],
        m[2] * n[1] + m[3] * n[3],
        m[4] * n[0] + m[5] * n[2] + n[4],
        m[4] * n[1] + m[5] * n[3] + n[5],
    ];
}

/**
 * Follow one stream of drawing instructions of a page or a form (getPdfPreviewPageDrawing), adding
 * what it draws to `pictures`, `texts` and `fills`. `drawer` is the text of the page or form object, which
 * holds or refers to the resources the instructions name, `startMatrix` places what they draw on
 * the page, and `startClip` is the region, in millimetres, outside which nothing they draw shows
 * (undefined for none). A form painted from here is followed in turn, and what it draws is marked
 * `inForm`.
 */
function followPdfInstructions(
    pdf: string,
    instructions: string,
    drawer: string,
    startMatrix: PdfMatrix,
    startClip: IPdfBox | undefined,
    inForm: boolean,
    pictures: IPdfPicture[],
    texts: IPdfTextRun[],
    fills: IPdfFill[],
    strokes: IPdfStroke[],
): void {
    const elsewhere = /\/Resources\s+(\d+)\s+\d+\s+R/.exec(drawer);
    const resources = elsewhere ? readPdfObject(pdf, elsewhere[1]) : drawer;
    const namedIn = (kind: string): Map<string, string> => {
        const list = new RegExp(
            `/${kind}\\s*(?:<<([^>]*)>>|(\\d+)\\s+\\d+\\s+R)`,
        ).exec(resources);
        const names = new Map<string, string>();
        if (!list) return names;
        const text = list[1] ?? readPdfObject(pdf, list[2]);
        for (const [, name, number] of text.matchAll(
            /\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g,
        ))
            names.set(name, number);
        return names;
    };
    const xObjects = namedIn("XObject");
    const fonts = namedIn("Font");
    // Each font's ToUnicode map, and how many bytes of a literal string make one of its character
    // codes: two for a composite (Type0) font, and one for a simple font, as the PDF of a full
    // bleed book has once Bloom has added its crop marks.
    const fontsRead = new Map<
        string,
        { map: Map<string, string>; bytesPerCode: number }
    >();
    const readFont = (name: string) => {
        if (!fontsRead.has(name)) {
            const number = fonts.get(name);
            if (!number)
                throw new Error(
                    `The PDF page uses a font it does not name: /${name}.`,
                );
            const dictionary = readPdfObject(pdf, number);
            const cmap = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(dictionary);
            if (!cmap)
                throw new Error(
                    `Font /${name} of the PDF page has no ToUnicode map, so its words cannot be read.`,
                );
            fontsRead.set(name, {
                map: readToUnicodeMap(readPdfStream(pdf, cmap[1])),
                bytesPerCode: /\/Subtype\s*\/Type0(?![a-zA-Z])/.test(dictionary)
                    ? 2
                    : 1,
            });
        }
        return fontsRead.get(name)!;
    };
    const toMillimetres = (m: PdfMatrix, x: number, y: number) => ({
        x: (m[0] * x + m[2] * y + m[4]) * kMillimetresPerPoint,
        y: (m[1] * x + m[3] * y + m[5]) * kMillimetresPerPoint,
    });

    // The part of two boxes they share; an empty one when they do not meet.
    const intersect = (a: IPdfBox | undefined, b: IPdfBox): IPdfBox =>
        a
            ? {
                  left: Math.max(a.left, b.left),
                  right: Math.min(a.right, b.right),
                  bottom: Math.max(a.bottom, b.bottom),
                  top: Math.min(a.top, b.top),
              }
            : b;
    const isEmpty = (box: IPdfBox) =>
        box.right <= box.left || box.top <= box.bottom;
    const boundingBox = (points: { x: number; y: number }[]): IPdfBox => ({
        left: Math.min(...points.map((p) => p.x)),
        right: Math.max(...points.map((p) => p.x)),
        bottom: Math.min(...points.map((p) => p.y)),
        top: Math.max(...points.map((p) => p.y)),
    });

    let ctm = startMatrix;
    let clip = startClip;
    let fillColor: number[] | undefined;
    let strokeColor: number[] | undefined;
    const saved: {
        ctm: PdfMatrix;
        clip: IPdfBox | undefined;
        fillColor: number[] | undefined;
        strokeColor: number[] | undefined;
    }[] = [];
    // The points of the path being built, and whether W or W* asked for it to become the clip.
    let path: { x: number; y: number }[] = [];
    let clipToPath = false;
    // The straight lines of the path being built, its current point, and where its subpath began.
    let pathLines: IPdfLineSegment[] = [];
    let current: { x: number; y: number } | undefined;
    let subpathStart: { x: number; y: number } | undefined;
    let textLine: PdfMatrix = [1, 0, 0, 1, 0, 0];
    let font = "";
    const operands: string[] = [];
    for (const [token] of instructions.matchAll(
        /<[0-9A-Fa-f\s]*>|\[(?:\((?:\\[\s\S]|[^\\)])*\)|[^\]])*\]|\((?:\\[\s\S]|[^\\)])*\)|\/[^\s/<>[\]()]+|[^\s/<>[\]()]+/g,
    )) {
        if (
            !/^[A-Za-z'"*]+$/.test(token) ||
            token === "true" ||
            token === "false"
        ) {
            operands.push(token);
            continue;
        }
        const numbers = operands.map(Number);
        const last = operands[operands.length - 1];
        switch (token) {
            case "q":
                saved.push({ ctm, clip, fillColor, strokeColor });
                break;
            case "Q": {
                const state = saved.pop();
                ctm = state?.ctm ?? startMatrix;
                clip = state ? state.clip : startClip;
                fillColor = state?.fillColor;
                strokeColor = state?.strokeColor;
                break;
            }
            // The operators that set the fill colour: grey, RGB, CMYK, and a colour in the
            // colour space that cs chose (a pattern's name instead of numbers leaves it unknown).
            case "g":
            case "rg":
            case "k":
                fillColor = numbers;
                break;
            case "sc":
            case "scn":
                fillColor = last?.startsWith("/") ? undefined : numbers;
                break;
            case "cs":
                fillColor = undefined;
                break;
            // The same for the stroke colour.
            case "G":
            case "RG":
            case "K":
                strokeColor = numbers;
                break;
            case "SC":
            case "SCN":
                strokeColor = last?.startsWith("/") ? undefined : numbers;
                break;
            case "CS":
                strokeColor = undefined;
                break;
            case "re": {
                const [x, y, w, h] = numbers.slice(-4);
                const corners = [
                    toMillimetres(ctm, x, y),
                    toMillimetres(ctm, x + w, y),
                    toMillimetres(ctm, x + w, y + h),
                    toMillimetres(ctm, x, y + h),
                ];
                path.push(...corners);
                corners.forEach((corner, i) =>
                    pathLines.push({
                        from: corner,
                        to: corners[(i + 1) % corners.length],
                    }),
                );
                current = subpathStart = corners[0];
                break;
            }
            case "m":
            case "l":
            case "c":
            case "v":
            case "y": {
                for (let i = 0; i + 1 < numbers.length; i += 2)
                    path.push(toMillimetres(ctm, numbers[i], numbers[i + 1]));
                const end = path[path.length - 1];
                if (token === "m") subpathStart = end;
                else if (token === "l" && current)
                    pathLines.push({ from: current, to: end });
                current = end;
                break;
            }
            case "h":
                if (current && subpathStart)
                    pathLines.push({ from: current, to: subpathStart });
                current = subpathStart;
                break;
            case "W":
            case "W*":
                clipToPath = true;
                break;
            case "n":
            case "f":
            case "F":
            case "f*":
            case "S":
            case "s":
            case "B":
            case "B*":
            case "b":
            case "b*":
                // Every one of these but n, S and s fills the path, inside the clip as it stood
                // before the path.
                if (!["n", "S", "s"].includes(token) && path.length > 0) {
                    const filled = intersect(clip, boundingBox(path));
                    if (!isEmpty(filled))
                        fills.push({
                            box: filled,
                            picturesPaintedBefore: pictures.length,
                            color: fillColor,
                        });
                }
                // S, s, B, B*, b and b* outline it.
                if (!["n", "f", "F", "f*"].includes(token) && path.length > 0) {
                    // An outline shows when the clip leaves some of its box. A line straight
                    // across or straight up the page shows too, though its box has no height or no
                    // width, unless the clip leaves nothing of it.
                    const outlined = intersect(clip, boundingBox(path));
                    if (
                        !isEmpty(outlined) ||
                        (pathLines.length > 0 &&
                            outlined.right >= outlined.left &&
                            outlined.top >= outlined.bottom)
                    )
                        strokes.push({
                            box: outlined,
                            color: strokeColor,
                            lines: pathLines,
                        });
                }
                // A path ends with the operator that paints it (n paints nothing), and it is
                // only then that a W or W* before it takes effect.
                if (clipToPath && path.length > 0)
                    clip = intersect(clip, boundingBox(path));
                path = [];
                pathLines = [];
                current = subpathStart = undefined;
                clipToPath = false;
                break;
            case "cm":
                ctm = multiplyPdfMatrices(numbers.slice(-6) as PdfMatrix, ctm);
                break;
            case "BT":
                textLine = [1, 0, 0, 1, 0, 0];
                break;
            case "Tf":
                font = operands[operands.length - 2].slice(1);
                break;
            case "Tm":
                textLine = numbers.slice(-6) as PdfMatrix;
                break;
            case "Td":
            case "TD":
                textLine = multiplyPdfMatrices(
                    [
                        1,
                        0,
                        0,
                        1,
                        numbers[numbers.length - 2],
                        numbers[numbers.length - 1],
                    ],
                    textLine,
                );
                break;
            case "Tj":
            case "TJ": {
                const { map, bytesPerCode } = readFont(font);
                let text = "";
                for (const [, hex, literal] of last.matchAll(
                    /<([0-9A-Fa-f\s]*)>|\(((?:\\[\s\S]|[^\\)])*)\)/g,
                )) {
                    // A hexadecimal string is read two bytes to a code, as Chromium's composite
                    // fonts have them.
                    const width = hex !== undefined ? 2 : bytesPerCode;
                    const bytes =
                        hex !== undefined
                            ? hexStringBytes(hex)
                            : literalStringBytes(literal);
                    for (let i = 0; i + width <= bytes.length; i += width) {
                        let code = 0;
                        for (let j = 0; j < width; j++)
                            code = code * 256 + bytes[i + j];
                        text +=
                            map.get(
                                code
                                    .toString(16)
                                    .toUpperCase()
                                    .padStart(4, "0"),
                            ) ?? "\uFFFD";
                    }
                }
                texts.push({
                    text,
                    ...toMillimetres(multiplyPdfMatrices(textLine, ctm), 0, 0),
                    inForm,
                });
                break;
            }
            case "'":
            case '"':
            case "T*":
                throw new Error(
                    `The PDF page uses the text operator ${token}, which this does not follow.`,
                );
            case "Do": {
                const name = last.slice(1);
                const number = xObjects.get(name);
                if (!number)
                    throw new Error(
                        `The PDF page paints /${name}, which it does not name.`,
                    );
                const dictionary = readPdfObject(pdf, number);
                if (/\/Subtype\s*\/Form(?![a-zA-Z])/.test(dictionary)) {
                    const matrix = /\/Matrix\s*\[([^\]]*)\]/.exec(dictionary);
                    const formMatrix: PdfMatrix = matrix
                        ? (matrix[1]
                              .trim()
                              .split(/\s+/)
                              .map(Number) as PdfMatrix)
                        : [1, 0, 0, 1, 0, 0];
                    const formToPage = multiplyPdfMatrices(formMatrix, ctm);
                    // A form draws nothing outside its BBox.
                    const bbox = /\/BBox\s*\[([^\]]*)\]/.exec(dictionary);
                    let formClip = clip;
                    if (bbox) {
                        const [x1, y1, x2, y2] = bbox[1]
                            .trim()
                            .split(/\s+/)
                            .map(Number);
                        formClip = intersect(
                            clip,
                            boundingBox([
                                toMillimetres(formToPage, x1, y1),
                                toMillimetres(formToPage, x2, y1),
                                toMillimetres(formToPage, x1, y2),
                                toMillimetres(formToPage, x2, y2),
                            ]),
                        );
                    }
                    followPdfInstructions(
                        pdf,
                        readPdfStream(pdf, number),
                        dictionary,
                        formToPage,
                        formClip,
                        true,
                        pictures,
                        texts,
                        fills,
                        strokes,
                    );
                    break;
                }
                if (!/\/Subtype\s*\/Image(?![a-zA-Z])/.test(dictionary))
                    throw new Error(
                        `The PDF page paints /${name}, which is neither a picture nor a form: ${dictionary}`,
                    );
                const box = boundingBox([
                    toMillimetres(ctm, 0, 0),
                    toMillimetres(ctm, 1, 0),
                    toMillimetres(ctm, 0, 1),
                    toMillimetres(ctm, 1, 1),
                ]);
                const shown = intersect(clip, box);
                pictures.push({
                    width: Number(/\/Width\s+(\d+)/.exec(dictionary)![1]),
                    height: Number(/\/Height\s+(\d+)/.exec(dictionary)![1]),
                    box,
                    shownBox: isEmpty(shown) ? undefined : shown,
                    inForm,
                    // A picture fills the unit square, its first row of pixels along the top
                    // (y = 1). It stands upright when the matrix that places it only scales it
                    // (both scales positive) and moves it, without turning or skewing it.
                    upright:
                        ctm[0] > 0 &&
                        ctm[3] > 0 &&
                        Math.abs(ctm[1]) < 1e-6 * ctm[0] &&
                        Math.abs(ctm[2]) < 1e-6 * ctm[3],
                });
                break;
            }
        }
        operands.length = 0;
    }
}

/**
 * The characters each two-byte code of a font stands for, from the font's ToUnicode map (its
 * bfchar and bfrange entries), keyed by the code in upper-case hex.
 */
/** The bytes of a PDF hexadecimal string, given the digits between its < and >. */
function hexStringBytes(hex: string): number[] {
    const digits = hex.replace(/\s/g, "");
    const bytes: number[] = [];
    for (let i = 0; i < digits.length; i += 2)
        // A last digit on its own stands for that digit followed by 0, as the PDF format says.
        bytes.push(parseInt(digits.slice(i, i + 2).padEnd(2, "0"), 16));
    return bytes;
}

/**
 * The bytes of a PDF literal string, given what lies between its ( and ), with its backslash
 * escapes undone as the PDF format says.
 */
function literalStringBytes(literal: string): number[] {
    const named: Record<string, number> = {
        n: 10,
        r: 13,
        t: 9,
        b: 8,
        f: 12,
    };
    const bytes: number[] = [];
    for (let i = 0; i < literal.length; i++) {
        const c = literal[i];
        if (c !== "\\") {
            bytes.push(c.charCodeAt(0) & 0xff);
            continue;
        }
        const next = literal[++i];
        if (next === undefined) break;
        if (next in named) bytes.push(named[next]);
        else if (/[0-7]/.test(next)) {
            const octal = /^[0-7]{1,3}/.exec(literal.slice(i))![0];
            bytes.push(parseInt(octal, 8) & 0xff);
            i += octal.length - 1;
        } else if (next === "\r") {
            // A backslash at the end of a line continues the string on the next.
            if (literal[i + 1] === "\n") i++;
        } else if (next !== "\n") bytes.push(next.charCodeAt(0) & 0xff);
    }
    return bytes;
}

function readToUnicodeMap(cmap: string): Map<string, string> {
    const map = new Map<string, string>();
    const fromHex = (hex: string) => {
        let text = "";
        for (let i = 0; i + 4 <= hex.length; i += 4)
            text += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
        return text;
    };
    for (const [, block] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
        for (const [, code, unicode] of block.matchAll(
            /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g,
        ))
            map.set(code.toUpperCase().padStart(4, "0"), fromHex(unicode));
    for (const [, block] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
        for (const [, first, last, target] of block.matchAll(
            /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]*\])/g,
        )) {
            const start = parseInt(first, 16);
            const end = parseInt(last, 16);
            const targets = target.startsWith("[")
                ? [...target.matchAll(/<([0-9A-Fa-f]+)>/g)].map((m) => m[1])
                : undefined;
            for (let code = start; code <= end; code++) {
                const key = code.toString(16).toUpperCase().padStart(4, "0");
                if (targets) {
                    const hex = targets[code - start];
                    if (hex) map.set(key, fromHex(hex));
                } else {
                    const base = target.slice(1, -1);
                    const head = base.slice(0, -4);
                    const tail = parseInt(base.slice(-4), 16) + (code - start);
                    map.set(
                        key,
                        fromHex(head + tail.toString(16).padStart(4, "0")),
                    );
                }
            }
        }
    return map;
}
