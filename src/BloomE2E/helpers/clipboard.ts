// Bloom's clipboard, as a test sees it.
//
// Under --e2e, Bloom does not use the Windows clipboard. Its C# goes through BloomClipboard and
// its pages through utils/bloomClipboard.ts, and both use an in-memory clipboard that a test
// fills and reads through the e2e/clipboard hook (E2eTestingApi). So a test that copies or
// pastes leaves the developer's clipboard alone, and two e2e runs on one machine cannot see each
// other's copies. This is the clipboard's counterpart of armFileChooser in helpers/talkingBook.ts.
//
// The one part Bloom cannot redirect is the browser's own copy and paste: a real Ctrl+C makes
// WebView2 write the selection to the Windows clipboard, and a real Ctrl+V makes it read the
// Windows clipboard, before any of Bloom's code runs. So copyFromSelection and pasteFromClipboard
// do not press the keys. They send the page the copy or paste event that the keys would have
// produced, and move its data to or from Bloom's clipboard, and everything Bloom does with a copy
// or a paste from there on runs as it does for a person. pressCopyKeys and pressPasteKeys add the
// key press itself, with the browser's own copy or paste cancelled, for a test whose subject is
// who gets the keys (AUTOMATION-DEBT.md, "The browser's own copy and paste use the Windows
// clipboard").

import type { Frame, Page } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { apiGetJson, apiPost } from "./api";
import { runPowerShell } from "./fileExplorer";
import { slowed } from "../fixtures/slowMode";

/** What Bloom's clipboard holds. A form that is missing is one the clipboard does not hold. */
export interface IClipboardContents {
    /** Plain text. */
    text?: string;
    /** HTML, as a browser's paste event offers it. */
    html?: string;
    /** The path of a picture file; the clipboard holds that picture. */
    picture?: string;
    /** Copied files, as Explorer's Copy offers them. */
    files?: string[];
}

interface IE2eClipboardJson {
    text: string | null;
    html: string | null;
    picturePath: string | null;
    files: string[] | null;
}

/**
 * The custom data types (not text/plain or text/html) that the page put in its last copy through
 * copyFromSelection, with the text and HTML of that copy. Chromium keeps such types on the Windows
 * clipboard beside the text and HTML, and CKEditor needs its own (cke/id) back on a paste to treat
 * the paste as coming from the same editor, which skips its paste filter. Bloom's clipboard holds
 * only text, HTML, a picture and files, so the types are kept here, for each page, and
 * pasteFromClipboard adds them while Bloom's clipboard still holds that copy's text and HTML.
 */
const customCopyData = new WeakMap<
    Page,
    { text?: string; html?: string; data: Record<string, string> }
>();

/**
 * Put these contents on Bloom's clipboard, replacing whatever it held, as copying them in
 * another program would put them on the Windows clipboard. Returns when Bloom reports holding
 * them, with what Bloom reports.
 */
export async function copyToClipboard(
    page: Page,
    contents: IClipboardContents,
): Promise<IClipboardContents> {
    if (contents.picture && !fs.existsSync(contents.picture))
        throw new Error(
            `copyToClipboard: there is no picture at ${contents.picture}.`,
        );
    // A new copy replaces the last one, custom data types and all.
    customCopyData.delete(page);
    const json: IE2eClipboardJson = {
        text: contents.text ?? null,
        html: contents.html ?? null,
        picturePath: contents.picture ?? null,
        files: contents.files ?? null,
    };
    await apiPost(
        page,
        "e2e/clipboard",
        JSON.stringify(json),
        "application/json",
    );
    // Compare as Bloom reports it, so that the order of the fields does not matter.
    const held = await getClipboard(page);
    if (JSON.stringify(held) !== JSON.stringify(fromJson(json)))
        throw new Error(
            `Bloom's clipboard does not hold what was copied. Copied ${JSON.stringify(contents)}; ` +
                `it holds ${JSON.stringify(held)}.`,
        );
    return held;
}

/**
 * Put `text` on the Windows clipboard, as copying it in another program does, for a test that must
 * press a real Ctrl+V: in a plain text box nothing but the browser handles a paste, so neither
 * Bloom's clipboard nor pasteFromClipboard can reach it (AUTOMATION-DEBT.md, "The browser's own
 * copy and paste use the Windows clipboard"). This replaces what the developer had copied. Returns
 * once the Windows clipboard holds the text.
 */
export async function copyTextInAnotherProgram(text: string): Promise<void> {
    // runPowerShell trims what it prints, so the clipboard's text is read between brackets, which
    // keep any space at either end of it.
    const printed = await runPowerShell(
        'Set-Clipboard -Value $env:E2E_CLIPBOARD_TEXT\n"[" + (Get-Clipboard -Raw) + "]"',
        { E2E_CLIPBOARD_TEXT: text },
        slowed(30000),
    );
    const held = printed.slice(1, -1);
    if (held !== text)
        throw new Error(
            `The Windows clipboard should hold "${text}" after copying it, but it holds "${held}".`,
        );
}

/**
 * What Bloom's clipboard holds now, for instance after a copy in Bloom. A form that is missing is
 * one it does not hold.
 */
export async function getClipboard(page: Page): Promise<IClipboardContents> {
    return fromJson(await apiGetJson<IE2eClipboardJson>(page, "e2e/clipboard"));
}

/** The contents that e2e/clipboard's JSON describes, without the forms it says are missing. */
function fromJson(json: IE2eClipboardJson): IClipboardContents {
    const contents: IClipboardContents = {};
    if (json.text !== null) contents.text = json.text;
    if (json.html !== null) contents.html = json.html;
    if (json.picturePath !== null) contents.picture = json.picturePath;
    if (json.files !== null) contents.files = json.files;
    return contents;
}

/**
 * Paste what Bloom's clipboard holds into whatever has the focus, as Ctrl+V does. Put the focus
 * there first, e.g. with clickInGroup.
 *
 * This sends the focused element the paste event a real Ctrl+V would produce: its clipboardData
 * holds the clipboard's text, its HTML, and its picture as an image file, which is how Chromium
 * offers a picture from the Windows clipboard. After a copyFromSelection on this page, it also
 * holds the copy's custom data types while Bloom's clipboard still holds that copy (see
 * customCopyData). Bloom's paste handling and CKEditor's then run as
 * they do for a person, and anything that asks Bloom's C# for the clipboard gets the same
 * contents. A paste event that nothing handles changes nothing, as with a script-sent event in
 * any browser, so this cannot paste into a plain input box.
 *
 * Returns as soon as the event has been sent; what the paste should do is the caller's question.
 */
export async function pasteFromClipboard(page: Page): Promise<void> {
    const contents = await getClipboard(page);
    const picture = contents.picture
        ? {
              name: Path.basename(contents.picture),
              type: pictureMimeType(contents.picture),
              base64: fs.readFileSync(contents.picture).toString("base64"),
          }
        : null;
    const copied = customCopyData.get(page);
    const custom =
        copied && copied.text === contents.text && copied.html === contents.html
            ? copied.data
            : {};
    const frame = await focusedFrame(page);
    const sent = await frame.evaluate(
        ({ text, html, picture, custom }) => {
            const target = document.activeElement;
            if (!target || target === document.body) return false;
            const transfer = new DataTransfer();
            if (text !== undefined) transfer.setData("text/plain", text);
            if (html !== undefined) transfer.setData("text/html", html);
            for (const [type, data] of Object.entries(custom))
                transfer.setData(type, data);
            if (picture) {
                const bytes = Uint8Array.from(atob(picture.base64), (c) =>
                    c.charCodeAt(0),
                );
                transfer.items.add(
                    new File([bytes], picture.name, { type: picture.type }),
                );
            }
            // A real paste event's clipboardData is read-only: setData and clearData do nothing.
            // A DataTransfer made here is writable, so make it read-only too. CKEditor writes its
            // own id (cke/id) into the clipboardData of every paste, and BloomField's
            // restoreHtmlMarkupIfNecessary takes an id that it can read back as a sign that the
            // paste came from a CKEditor in Bloom, and then skips CKEditor's paste filter.
            transfer.setData = () => {};
            transfer.clearData = () => {};
            target.dispatchEvent(
                new ClipboardEvent("paste", {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    clipboardData: transfer,
                }),
            );
            return true;
        },
        { text: contents.text, html: contents.html, picture, custom },
    );
    if (!sent)
        throw new Error(
            "pasteFromClipboard: nothing on the page has the focus, so a paste would go nowhere. " +
                "Click in the box to paste into first.",
        );
}

/**
 * Copy what is selected in the document that has the focus onto Bloom's clipboard, as Ctrl+C does,
 * and return what Bloom's clipboard then holds. Select something first, e.g. with Ctrl+A.
 *
 * This sends the element that has the focus the copy event that a real Ctrl+C would produce, with
 * an empty clipboardData. When a handler of the page cancels the event, as CKEditor or Bloom may,
 * what the handler put in clipboardData is the copy. Otherwise the copy is what the browser itself
 * would copy: the selection's text, and its HTML wrapped in the elements around it up to the text
 * box that holds it, so that a word inside a bold run still copies as bold. Either way it replaces
 * what Bloom's clipboard held, and the Windows clipboard is not touched.
 *
 * With nothing selected and no handler that supplies a copy, Bloom's clipboard keeps what it held,
 * as the Windows clipboard does when Ctrl+C is pressed with nothing selected.
 */
export async function copyFromSelection(
    page: Page,
): Promise<IClipboardContents> {
    const frame = await focusedFrame(page);
    const copied = await frame.evaluate(() => {
        const selection = document.getSelection();
        const range =
            selection && selection.rangeCount > 0
                ? selection.getRangeAt(0)
                : null;
        const startNode = range?.startContainer ?? null;
        const startElement =
            startNode instanceof Element
                ? startNode
                : (startNode?.parentElement ?? null);
        const target =
            document.activeElement && document.activeElement !== document.body
                ? document.activeElement
                : (startElement ?? document.body);
        const transfer = new DataTransfer();
        const event = new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            composed: true,
            clipboardData: transfer,
        });
        target.dispatchEvent(event);
        if (event.defaultPrevented) {
            const text = transfer.getData("text/plain");
            const html = transfer.getData("text/html");
            if (!text && !html) return null;
            const standard = ["text/plain", "text/html", "Files"];
            const custom: Record<string, string> = Object.fromEntries(
                transfer.types
                    .filter((type) => !standard.includes(type))
                    .map((type) => [type, transfer.getData(type)]),
            );
            return { text: text || undefined, html: html || undefined, custom };
        }
        if (!selection || !range || range.collapsed) return null;
        // The selection's HTML, wrapped in shallow copies of the elements around it up to the
        // editable root, as a browser's own copy keeps the formatting that those elements give.
        let copy: Node = range.cloneContents();
        const common = range.commonAncestorContainer;
        for (
            let around: Element | null =
                common instanceof Element ? common : common.parentElement;
            around instanceof HTMLElement &&
            around.parentElement?.isContentEditable;
            around = around.parentElement
        ) {
            const shell = around.cloneNode(false);
            shell.appendChild(copy);
            copy = shell;
        }
        const holder = document.createElement("div");
        holder.appendChild(copy);
        return {
            text: selection.toString(),
            html: holder.innerHTML,
            custom: {},
        };
    });
    if (!copied) return getClipboard(page);
    const { custom, ...contents } = copied;
    const held = await copyToClipboard(page, contents);
    if (Object.keys(custom).length > 0)
        customCopyData.set(page, {
            text: held.text,
            html: held.html,
            data: custom,
        });
    return held;
}

/**
 * Press Ctrl+C into whatever has the focus, and copy as copyFromSelection does. The keydown and
 * keyup reach every handler of the page, as a person's press does, but the browser's own copy is
 * cancelled, so the copy goes to Bloom's clipboard and not to the Windows one. Use this where the
 * test asks who gets the keys; for a copy that is only a step on the way, use copyFromSelection.
 * Returns what Bloom's clipboard then holds.
 */
export async function pressCopyKeys(page: Page): Promise<IClipboardContents> {
    const pageTookKey = await pressWithoutBrowserClipboard(page, "c");
    // A keydown that the page cancelled is one it handled itself, and the browser then sends no
    // copy event.
    if (pageTookKey) return getClipboard(page);
    return copyFromSelection(page);
}

/**
 * Press Ctrl+V into whatever has the focus, and paste as pasteFromClipboard does. The keydown and
 * keyup reach every handler of the page, as a person's press does (Bloom's own Ctrl+V handler
 * among them), but the browser's own paste from the Windows clipboard is cancelled. When one of the
 * page's handlers cancels the keydown itself, as Bloom does to paste a picture onto a canvas, no
 * paste event follows, as in a browser. Use this where the test asks who gets the keys; for a paste
 * that is only a step on the way, use pasteFromClipboard.
 */
export async function pressPasteKeys(page: Page): Promise<void> {
    const pageTookKey = await pressWithoutBrowserClipboard(page, "v");
    if (!pageTookKey) await pasteFromClipboard(page);
}

/** What pressWithoutBrowserClipboard keeps on the window of the frame while a key is pressed. */
interface IKeyWatch {
    capture: (e: KeyboardEvent) => void;
    bubble: (e: KeyboardEvent) => void;
    /** Whether a handler of the page cancelled the keydown. */
    pageCancelled: boolean;
}

/**
 * Press Ctrl and `letter` for real, with the browser's own copy or paste for it cancelled, and return whether a
 * handler of the page cancelled its keydown, which in a browser means that no copy or paste event
 * follows.
 *
 * Chromium copies or pastes for a key only when its keydown was not cancelled. So a window listener
 * in the bubble phase, which runs after the page's listeners, cancels the keydown of that key with
 * Ctrl held, and notes whether it was already cancelled. A listener in the capture phase, which
 * runs before the page's, makes the event's preventDefault note that the page called it, and
 * makes its stopPropagation and stopImmediatePropagation cancel the keydown, since the bubble
 * listener will not run after them.
 */
async function pressWithoutBrowserClipboard(
    page: Page,
    letter: "c" | "v",
): Promise<boolean> {
    const frame = await focusedFrame(page);
    const code = `Key${letter.toUpperCase()}`;
    await frame.evaluate((code) => {
        const cancel = Event.prototype.preventDefault;
        const watch: IKeyWatch = {
            pageCancelled: false,
            capture: (e: KeyboardEvent) => {
                if (!(e.ctrlKey && e.code === code)) return;
                e.preventDefault = () => {
                    watch.pageCancelled = true;
                    cancel.call(e);
                };
                for (const name of [
                    "stopPropagation",
                    "stopImmediatePropagation",
                ] as const) {
                    const stop = Event.prototype[name];
                    e[name] = () => {
                        cancel.call(e);
                        stop.call(e);
                    };
                }
            },
            bubble: (e: KeyboardEvent) => {
                if (!(e.ctrlKey && e.code === code)) return;
                // Cancelled already without our preventDefault: by returnValue = false.
                if (e.defaultPrevented) watch.pageCancelled = true;
                cancel.call(e);
            },
        };
        (
            window as unknown as { e2eClipboardKeyWatch: IKeyWatch }
        ).e2eClipboardKeyWatch = watch;
        window.addEventListener("keydown", watch.capture, { capture: true });
        window.addEventListener("keydown", watch.bubble);
    }, code);
    let pageCancelled = false;
    try {
        await page.keyboard.press(`Control+${letter}`);
    } finally {
        pageCancelled = await frame.evaluate(() => {
            const w = window as unknown as {
                e2eClipboardKeyWatch?: IKeyWatch;
            };
            const watch = w.e2eClipboardKeyWatch;
            if (!watch) return false;
            window.removeEventListener("keydown", watch.capture, {
                capture: true,
            });
            window.removeEventListener("keydown", watch.bubble);
            delete w.e2eClipboardKeyWatch;
            return watch.pageCancelled;
        });
    }
    return pageCancelled;
}

/**
 * The frame whose document holds the focused element: the focus passes from each document into
 * the frame element that has it, down to a document whose focused element is not a frame.
 */
async function focusedFrame(page: Page): Promise<Frame> {
    let frame = page.mainFrame();
    for (;;) {
        const active = await frame.evaluateHandle(() => document.activeElement);
        const element = active.asElement();
        const inner = element ? await element.contentFrame() : null;
        await active.dispose();
        if (!inner) return frame;
        frame = inner;
    }
}

function pictureMimeType(path: string): string {
    const extension = Path.extname(path).toLowerCase();
    switch (extension) {
        case ".png":
            return "image/png";
        case ".jpg":
        case ".jpeg":
            return "image/jpeg";
        case ".gif":
            return "image/gif";
        case ".bmp":
            return "image/bmp";
        default:
            throw new Error(
                `pasteFromClipboard: no picture type is known for "${extension}" files (${path}).`,
            );
    }
}
