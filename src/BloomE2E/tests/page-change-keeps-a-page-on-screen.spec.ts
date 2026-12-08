// BL-787: changing pages in the Edit tab should never leave the page area empty, even for one
// painted frame. With One Page showing, the new page replaces the old one in the same frame, and
// for a frame or two between them the page area shows only the dark background, so the page
// blinks on every change.
//
// The test records every frame that WebView2 paints (a CDP screencast) while it clicks from page to
// page, and looks at the page's place in each frame. A blank frame is one in which nearly all of
// that place is the dark background.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getShownPageId,
    makeBookFromTemplate,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { clickPageThumbnail } from "../helpers/pageList";
import { slowed } from "../fixtures/slowMode";
import type { Page } from "@playwright/test";

test.use({
    collectionSpec: { name: "page-change-blink", languages: ["en"] },
});

interface IRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Where the page sits on screen, in the window's CSS pixels, and the window's width. */
async function getPageRectOnScreen(
    page: Page,
): Promise<{ rect: IRect; viewportWidth: number }> {
    return page.evaluate(() => {
        const frame = document.getElementById("page") as HTMLIFrameElement;
        const f = frame.getBoundingClientRect();
        const p = frame
            .contentDocument!.querySelector(".bloom-page")!
            .getBoundingClientRect();
        const left = Math.max(f.left, f.left + p.left);
        const top = Math.max(f.top, f.top + p.top);
        const right = Math.min(f.right, f.left + p.right);
        const bottom = Math.min(f.bottom, f.top + p.bottom);
        return {
            rect: { x: left, y: top, w: right - left, h: bottom - top },
            viewportWidth: window.innerWidth,
        };
    });
}

/** The share of the rect, in a JPEG frame of the whole window, that is near black. */
async function darkShareOfFrame(
    page: Page,
    jpegBase64: string,
    rect: IRect,
    viewportWidth: number,
): Promise<number> {
    return page.evaluate(
        async ({ jpegBase64, rect, viewportWidth }) => {
            const bytes = Uint8Array.from(atob(jpegBase64), (c) =>
                c.charCodeAt(0),
            );
            const bitmap = await createImageBitmap(
                new Blob([bytes], { type: "image/jpeg" }),
            );
            const scale = bitmap.width / viewportWidth;
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(rect.w * scale);
            canvas.height = Math.round(rect.h * scale);
            const context = canvas.getContext("2d")!;
            context.drawImage(
                bitmap,
                rect.x * scale,
                rect.y * scale,
                canvas.width,
                canvas.height,
                0,
                0,
                canvas.width,
                canvas.height,
            );
            const data = context.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
            ).data;
            let dark = 0;
            let total = 0;
            for (let i = 0; i < data.length; i += 4 * 7) {
                total++;
                if (data[i] + data[i + 1] + data[i + 2] < 200) dark++;
            }
            return dark / total;
        },
        { jpegBase64, rect, viewportWidth },
    );
}

test("changing pages never shows an empty page area (BL-787)", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image", 3);
    await waitForEditTabSettled(page);
    const pages = await getContentPages(page);
    const { rect, viewportWidth } = await getPageRectOnScreen(page);

    const frames: string[] = [];
    const cdp = await page.context().newCDPSession(page);
    cdp.on("Page.screencastFrame", (e) => {
        frames.push(e.data);
        void cdp
            .send("Page.screencastFrameAck", { sessionId: e.sessionId })
            .catch(() => undefined);
    });
    await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 80,
        everyNthFrame: 1,
    });

    const order = [...pages.slice(1), pages[0], pages[2]];
    for (const target of order) {
        await test.step(`click page ${target.id}`, async () => {
            await clickPageThumbnail(page, target.id);
            await expect
                .poll(() => getShownPageId(page), { timeout: slowed(30000) })
                .toBe(target.id);
            // The change is over once a frame painted after the new page arrived shows it.
            const framesWhenShown = frames.length;
            await expect
                .poll(
                    async () =>
                        frames.length > framesWhenShown &&
                        (await darkShareOfFrame(
                            page,
                            frames[frames.length - 1],
                            rect,
                            viewportWidth,
                        )) < 0.5,
                    { timeout: slowed(30000) },
                )
                .toBe(true);
        });
    }
    await cdp.send("Page.stopScreencast");

    const blankFrames: number[] = [];
    for (let i = 0; i < frames.length; i++) {
        if (
            (await darkShareOfFrame(page, frames[i], rect, viewportWidth)) >
            0.95
        )
            blankFrames.push(i);
    }
    expect(
        blankFrames,
        `of ${frames.length} painted frames, these showed no page`,
    ).toEqual([]);
});
