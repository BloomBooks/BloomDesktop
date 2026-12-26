#!/usr/bin/env node
// Lists the pictures of a book: their size, how sharp they are on their page, and their credits.
// It only reads the books. It needs Node 20 or later, and Microsoft Edge or Google Chrome to measure.

import path from "node:path";
import { numberOption, plural, runTool } from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { findBooks } from "../lib/books.mjs";
import {
    hasCredit,
    licenseName,
    readCredit,
    readPicturePlaces,
} from "../lib/pictures.mjs";
import { measureBook, withBrowser } from "./browser.mjs";

const kUsage = `Lists the pictures of a book or a collection. It only reads.

  node list-pictures.mjs <book or collection>... [--below <dots per inch>] [--estimate] [--json]

For each picture on the book's own pages, and the cover's: the file, its size in dots, how large it is on
the page, the resolution that this gives, and who made it. As a guide, a printed picture looks sharp from
near by at 150 dots per inch or more, and well printed books use 300. Places that still wait for a picture
(Bloom's placeHolder.png) are listed too. Page numbers are the ones printed on the pages.

A credit (artist, copyright, license) is kept twice: in the picture file and on the page. Bloom takes the
one in the file, and writes it over the one on the page. So a file without a credit loses the credit.

  --below <n>    only pictures with fewer dots per inch than this
  --estimate     do not measure in a browser, but estimate from the share of the page that the picture has.
                 That is quicker, and usually right to a tenth.
  --json         everything, for a program to read

Exit code: 0 done, 1 failed.`;

/** Runs in the page: how large each picture is drawn, in inches. A picture that is cropped counts whole. */
function measurePictures() {
    /* global document, getComputedStyle */
    const nameOf = (url) => {
        const last = url.split(/[?#]/)[0].split("/").at(-1);
        try {
            return decodeURIComponent(last);
        } catch {
            return last;
        }
    };
    return [...document.querySelectorAll(".bloom-page")].flatMap((page) => {
        const drawn = [];
        for (const e of page.querySelectorAll("*")) {
            const isImage = e.tagName === "IMG";
            const style = getComputedStyle(e);
            const url = isImage
                ? e.src
                : style.backgroundImage.match(/url\("(.*)"\)/)?.[1];
            const r = e.getBoundingClientRect();
            if (!url || !r.width) continue;
            let width = r.width;
            if (isImage && style.objectFit === "contain" && e.naturalWidth)
                width =
                    e.naturalWidth *
                    Math.min(
                        r.width / e.naturalWidth,
                        r.height / e.naturalHeight,
                    );
            drawn.push({
                pageId: page.id,
                name: nameOf(url),
                inches: width / 96,
            });
        }
        return drawn;
    });
}

/** What to say about a book's pictures. Their size on the page is measured in `browser`, or estimated without one. */
async function describePictures(pictures, folder, browser) {
    const drawn = browser
        ? (await measureBook(browser, folder, {}, measurePictures)).found
        : [];
    return pictures.map(
        ({ page, pageId, name, exists, bytes, size, credit, estimate }, i) => {
            const isSame = (d) =>
                d.pageId === pageId &&
                d.name.normalize("NFC") === name.normalize("NFC");
            const same = drawn.filter(isSame).map((d) => d.inches);
            // A page can show one file several times. Both lists have them in the order of the page. When some
            // are not drawn, nobody knows which, and the largest stands for all.
            const inches =
                same.length === pictures.filter(isSame).length
                    ? same[pictures.slice(0, i).filter(isSame).length]
                    : same.length
                      ? Math.max(...same)
                      : undefined;
            const inFile = bytes && readCredit(bytes);
            return {
                page,
                pageId,
                file: name,
                exists,
                kilobytes: bytes && Math.round(bytes.length / 1024),
                dots: size ?? null,
                widthOnPage: inches && Number((inches * 2.54).toFixed(1)),
                dotsPerInch:
                    size && inches
                        ? Math.round(size.width / inches)
                        : (estimate ?? null),
                isEstimate: !inches && !!estimate,
                creditInFile: inFile && {
                    ...inFile,
                    license: licenseName(inFile.license),
                },
                creditOnPage: {
                    artist: credit.creator,
                    copyright: credit.copyright,
                    license: credit.license,
                },
            };
        },
    );
}

const creditText = (c) =>
    [c.artist, c.copyright, c.license].filter(Boolean).join(", ") || "none";
const isSameCredit = (a, b) =>
    ["artist", "copyright", "license"].every((k) => a[k] === b[k]);

function describe(p) {
    if (!p.exists) return `   ${p.page}: ${p.file}: THE FILE IS MISSING`;
    const size = p.dots
        ? `${p.dots.width}x${p.dots.height}`
        : "size unknown (a drawing, or an unusual type)";
    const sharp = p.dotsPerInch
        ? `, ${p.isEstimate ? "about " : `${p.widthOnPage} cm wide on the page, `}${p.dotsPerInch} dots per inch`
        : "";
    let credit = creditText(p.creditInFile);
    if (!hasCredit(p.creditInFile))
        credit = hasCredit(p.creditOnPage)
            ? `NOT IN THE FILE, only on the page (${creditText(p.creditOnPage)})`
            : "none in the file, none on the page";
    else if (!isSameCredit(p.creditInFile, p.creditOnPage))
        credit += ` (the page says ${creditText(p.creditOnPage)})`;
    return `   ${p.page}: ${p.file}: ${size}${sharp}; credit: ${credit}`;
}

async function main(given, options) {
    const below = numberOption(options, "below", Infinity);
    const isWanted = (p) =>
        below === Infinity || (p.dotsPerInch && p.dotsPerInch < below);
    const folders = findBooks(given).map((b) => b.folder);
    const read = async (browser) => {
        const list = [];
        for (const folder of folders) {
            const places = readPicturePlaces(folder);
            const pictures = await describePictures(
                places.pictures,
                folder,
                browser,
            );
            list.push({
                book: path.basename(folder),
                pictures: pictures.filter(isWanted),
                emptyPictures: below === Infinity ? places.empty : [],
            });
        }
        return list;
    };
    const books = options.estimate ? await read() : await withBrowser(read);
    if (options.json) console.log(JSON.stringify(books, null, 1));
    else {
        for (const { book, pictures, emptyPictures } of books) {
            if (!pictures.length && !emptyPictures.length) continue;
            console.log(`== ${book}: ${plural(pictures.length, "picture")}`);
            for (const p of pictures) console.log(describe(p));
            for (const { page, count } of emptyPictures)
                console.log(
                    `   ${page}: NO PICTURE YET: ${plural(count, "empty picture box", "empty picture boxes")}`,
                );
        }
        const all = books.flatMap((b) => b.pictures);
        const licenses = [
            ...new Set(
                all.map(
                    (p) =>
                        p.creditInFile?.license ||
                        p.creditOnPage.license ||
                        "no license",
                ),
            ),
        ];
        console.log(
            `\n${plural(all.length, "picture")} in ${plural(books.length, "book")}. Licenses: ${licenses.join(", ") || "none"}.`,
        );
        if (licenses.some((l) => /-nd/.test(l)))
            console.log(
                "A license with -nd does not allow changed versions of the picture to be shared.",
            );
    }
}

await runTool(
    import.meta.url,
    kUsage,
    { below: { type: "string" }, estimate: { type: "boolean" } },
    outsideSandbox(import.meta.url, main),
);
