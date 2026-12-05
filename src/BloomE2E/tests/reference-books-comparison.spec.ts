// compareStoredBooks, which the reference-book visit test relies on to tell a page that a visit
// changed from one that only moved a pixel or two, checked on pages drawn here for the purpose.
// Bloom's page serves only as a browser to decode the images in.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    compareStoredBooks,
    type IStoredBook,
} from "../helpers/referenceBooks";

test.use({
    collectionSpec: { name: "comparison", languages: ["en"] },
});

/** A PNG of a white 80x80 page with a 20x20 square at (left, 30) in `color`. */
async function drawPage(
    page: Page,
    left: number,
    color: string,
): Promise<Buffer> {
    const base64 = await page.evaluate(
        async ({ left, color }) => {
            const canvas = new OffscreenCanvas(80, 80);
            const context = canvas.getContext("2d")!;
            context.fillStyle = "white";
            context.fillRect(0, 0, 80, 80);
            context.fillStyle = color;
            context.fillRect(left, 30, 20, 20);
            const blob = await canvas.convertToBlob({ type: "image/png" });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (const byte of bytes) binary += String.fromCharCode(byte);
            return btoa(binary);
        },
        { left, color },
    );
    return Buffer.from(base64, "base64");
}

test("comparing stored books ignores small moves and faint shading, and reports real changes", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    const original = await drawPage(page, 30, "black");
    const html = '<div class="bloom-page" id="p"></div>';
    const before: IStoredBook = { images: new Map(), pages: new Map() };
    const after: IStoredBook = { images: new Map(), pages: new Map() };
    const addPage = (id: string, afterImage: Buffer, afterHtml = html) => {
        before.images.set(id, original);
        before.pages.set(id, html);
        after.images.set(id, afterImage);
        after.pages.set(id, afterHtml);
    };
    addPage("same", original);
    addPage("moved-2", await drawPage(page, 32, "black"));
    addPage("faint", await drawPage(page, 30, "rgb(40,40,40)"));
    addPage("moved-5", await drawPage(page, 35, "black"));
    addPage("recolored", await drawPage(page, 30, "red"));
    addPage("written", original, html.replace('id="p"', 'id="p" data-x="1"'));
    before.images.set("gone", original);
    before.pages.set("gone", html);

    expect(
        await drawPage(page, 32, "black"),
        "Sanity check: a moved square must not draw the same image",
    ).not.toEqual(original);

    const differences = await compareStoredBooks(page, before, after);
    expect(
        differences.map((d) => ({
            pageId: d.pageId,
            written: d.written,
            looksDifferent: d.looksDifferent,
        })),
    ).toEqual([
        { pageId: "moved-5", written: false, looksDifferent: true },
        { pageId: "recolored", written: false, looksDifferent: true },
        { pageId: "written", written: true, looksDifferent: false },
        { pageId: "gone", written: true, looksDifferent: true },
    ]);
    expect(
        differences.find((d) => d.pageId === "gone")?.differingPixels,
        "A page missing after the visit has no pixel count",
    ).toBe(-1);
    expect(
        differences.find((d) => d.pageId === "recolored")?.box,
        "The box holds the recolored square",
    ).toEqual({ left: 30, top: 30, right: 49, bottom: 49 });
});
