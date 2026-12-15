// What a page of a book shows of its pictures and words, wherever the page is drawn: the Edit tab,
// Bloom Player's BloomPUB preview or the ePUB preview. Also the same facts read from a book's
// HTML, so a test can compare what a page shows with what the book file held.
//
// Each place draws a picture its own way. The Edit tab and the ePUB use an <img>; Bloom Player
// makes every picture the CSS background of its container (BloomPubMaker.ConvertImagesToBackground,
// which marks the element `bloom-background-image-in-style-attr`). These read both.

import type { Locator, Page } from "@playwright/test";

/** A picture a page shows: the name of its file, and whether the file loaded. */
export interface IShownPagePicture {
    file: string;
    loaded: boolean;
}

/**
 * The pictures `pageElement` (a `.bloom-page`) shows in its picture boxes, by file name, and
 * whether each loaded: an <img> whose file arrived, or a box whose CSS background is the picture
 * and whose file the browser can load. A picture that is hidden is left out, and so are Bloom's own
 * controls and a subscription's branding, which are not in picture boxes.
 */
export async function getShownPagePictures(
    pageElement: Locator,
): Promise<IShownPagePicture[]> {
    return pageElement.evaluate(async (pageEl) => {
        const fileOf = (url: string) =>
            decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? "");
        const results: { file: string; loaded: boolean }[] = [];
        for (const img of pageEl.querySelectorAll<HTMLImageElement>(
            ".bloom-imageContainer img, .bloom-canvas img",
        )) {
            if (!img.checkVisibility({ visibilityProperty: true })) continue;
            if (!img.complete) await img.decode().catch(() => undefined);
            results.push({
                file: fileOf(img.getAttribute("src") ?? ""),
                loaded: img.naturalWidth > 0,
            });
        }
        for (const el of pageEl.querySelectorAll<HTMLElement>(
            ".bloom-imageContainer, .bloom-canvas, .bloom-background-image-in-style-attr",
        )) {
            const url = /url\(["']?([^"')]+)["']?\)/.exec(
                el.style.backgroundImage,
            )?.[1];
            if (!url || !el.checkVisibility({ visibilityProperty: true }))
                continue;
            const probe = new Image();
            probe.src = new URL(url, document.baseURI).href;
            const loaded = await probe
                .decode()
                .then(() => probe.naturalWidth > 0)
                .catch(() => false);
            results.push({ file: fileOf(url), loaded });
        }
        return results;
    });
}

/**
 * The words `pageElement` (a `.bloom-page`) shows in the language with this tag: the text of its
 * visible boxes in that language, run together with spaces.
 */
export async function getShownPageWords(
    pageElement: Locator,
    languageTag: string,
): Promise<string> {
    return pageElement.evaluate(
        (pageEl, lang) =>
            [...pageEl.querySelectorAll<HTMLElement>(".bloom-editable")]
                .filter(
                    (box) =>
                        box.getAttribute("lang") === lang &&
                        box.checkVisibility({ visibilityProperty: true }),
                )
                .map((box) => box.innerText)
                .join(" "),
        languageTag,
    );
}

/** A numbered page of a book file: its pictures' files, and its words in one language. */
export interface IStoryPageOnDisk {
    pictures: string[];
    words: string;
}

/**
 * The numbered pages (`.bloom-page.numberedPage`, which leaves out the front and back matter) of a
 * book's HTML, in order: the files of each page's pictures and its words in the language with this
 * tag. Given the text of a book file read before Bloom opened the book, it says what the book held
 * then. `page` is used only as a DOM parser.
 */
export async function readStoryPagesOfHtml(
    page: Page,
    html: string,
    languageTag: string,
): Promise<IStoryPageOnDisk[]> {
    return page.evaluate(
        ({ source, lang }) => {
            const dom = new DOMParser().parseFromString(source, "text/html");
            return [...dom.querySelectorAll(".bloom-page.numberedPage")].map(
                (p) => ({
                    pictures: [
                        ...p.querySelectorAll(".bloom-imageContainer img"),
                    ].map((img) =>
                        decodeURIComponent(
                            (img.getAttribute("src") ?? "").split(/[?#]/)[0],
                        ),
                    ),
                    words: [...p.querySelectorAll(".bloom-editable")]
                        .filter((box) => box.getAttribute("lang") === lang)
                        .map((box) => box.textContent ?? "")
                        .join(" "),
                }),
            );
        },
        { source: html, lang: languageTag },
    );
}
