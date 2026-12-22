// Play a book's ActivePresenter widget in a headless browser, to see what a player sees.
//
//   node playOriginal.mjs <widget folder> [output folder]
//
// The widget folder holds index.html and rlprez.js: it is what the iframe of the book's widget page
// names, such as "activities/C_L Template 4_v1.02". Run from the command line, this opens the
// widget, saves its first screen as original-start.png and prints the objects that show, each by the
// label that click and drag take.
//
// To play it, write a script that imports openWidget. The worked example in unscramble.md has one.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser, serveFolders } from "../make-bloom-game/bookServer.mjs";

/**
 * Open the widget in a browser whose window is the size that ActivePresenter exports slides at.
 * Its shuffles use Math.random, so `seed` makes them come out the same on every run; another seed
 * gives another order. Each call starts with nothing saved from an earlier session.
 */
export async function openWidget(widgetFolder, { seed = 1 } = {}) {
    const server = await serveFolders({ "/": path.resolve(widgetFolder) });
    const browser = await launchBrowser();
    const page = await browser.newPage({
        viewport: { width: 1280, height: 720 },
    });
    await page.addInitScript((seed) => {
        let state = seed;
        Math.random = () => {
            state = (state * 16807) % 2147483647;
            return state / 2147483647;
        };
        window.heardSounds = [];
        window.sentMessages = [];
        const asked = new WeakSet();
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            // The widget can call play before it gives the sound its file, so name it once it plays.
            if (!asked.has(this)) {
                asked.add(this);
                const note = () => {
                    asked.delete(this);
                    window.heardSounds.push(this.currentSrc);
                };
                this.addEventListener("playing", note, { once: true });
            }
            return play.call(this);
        };
        // The widget's own arrows ask the program around it to turn the page.
        window.addEventListener("message", (e) =>
            window.sentMessages.push(e.data),
        );
    }, seed);
    page.on("pageerror", (e) => console.log("page error:", e.message));
    await page.goto(`${server.origin}/index.html`);
    await page.locator(".ap-slide").first().waitFor({ state: "attached" });

    // The labels, texts and places of the objects that show, back to front.
    const objects = () =>
        page.evaluate(() =>
            [...document.querySelectorAll(".ap-ctrl")]
                .filter((e) => e.checkVisibility({ visibilityProperty: true }))
                .map((e) => {
                    const r = e.getBoundingClientRect();
                    return {
                        label: e.getAttribute("aria-label") ?? "",
                        text: e.innerText?.trim() ?? "",
                        left: Math.round(r.x),
                        top: Math.round(r.y),
                        width: Math.round(r.width),
                        height: Math.round(r.height),
                    };
                })
                .filter((o) => o.width > 0 && o.height > 0),
        );
    // The object on top among those whose label or text is `name`, or undefined.
    const find = async (name) =>
        (await objects())
            .filter((o) => o.label === name || o.text === name)
            .pop();
    // The middle of the object named `name`, once it stands still: a pop-up's button bounces while it
    // appears, and a press that misses it does nothing.
    const middleOf = async (name) => {
        let before;
        for (let look = 0; look < 30; look++) {
            const now = await find(name);
            const place = now && [now.left, now.top, now.width, now.height];
            if (place && String(place) === String(before))
                return [now.left + now.width / 2, now.top + now.height / 2];
            before = place;
            await page.waitForTimeout(150);
        }
        throw new Error(
            before
                ? `"${name}" never stood still`
                : `Nothing shows named "${name}"`,
        );
    };
    const click = async (name) =>
        page.mouse.click(...(await middleOf(name)), { delay: 100 });
    let session; // for photograph
    return {
        page,
        objects,
        click,
        /** Press a pop-up's button, such as "Try Again", until the pop-up has gone. */
        dismiss: async (button) => {
            for (let press = 0; press < 8; press++) {
                await click(button);
                // The pop-up fades, and until it has gone it takes every click.
                await page.waitForTimeout(1200);
                if (!(await find(button))) return;
            }
            throw new Error(`"${button}" still shows after 8 presses`);
        },
        /** Drag an object with the real mouse onto another, given by name, or to a point [x, y]. */
        drag: async (name, onto) => {
            const from = await middleOf(name);
            const to = Array.isArray(onto) ? onto : await middleOf(onto);
            await page.mouse.move(...from);
            await page.mouse.down();
            await page.mouse.move(...to, { steps: 15 });
            await page.mouse.up();
        },
        /**
         * Jump to a slide by its id: the number after # in the decoded text ("SLIDE Slide 2 (#813)").
         * Throws for a slide of a random pool, which cannot be jumped to: use playUntil.
         */
        goToSlide: async (id) => {
            const shown = await page.evaluate(async (id) => {
                const [prez] = Object.values(window.AtomiAP.presentations);
                prez.showSlideById(id);
                await new Promise((r) => setTimeout(r, 1000));
                return prez.slideId(prez.slideIndex);
            }, id);
            if (shown !== id)
                throw new Error(`Slide ${id} did not open; ${shown} shows`);
        },
        /**
         * Go on as a player does until an object named `name` shows: call `goOn`, which answers the
         * slide that shows and leaves it, up to `most` times. For a slide that is drawn at random.
         */
        playUntil: async (name, goOn, most = 20) => {
            for (let slide = 0; slide <= most; slide++) {
                await page.waitForTimeout(1500);
                if (await find(name)) return;
                if (slide < most) await goOn();
            }
            throw new Error(`"${name}" never showed`);
        },
        /**
         * Photograph the slide at twice its size, without the objects that have one of the labels `hidden`: the buttons,
         * and the words that belong to no picture. Hiding them changes nothing in the widget. Photographs from before
         * and after a step show what the step changed (cutOutChange.mjs).
         */
        photograph: async (file, hidden = []) => {
            if (!session) {
                session = await page.context().newCDPSession(page);
                // It stays so: to set it back would also undo the size that Playwright gave the window.
                await session.send("Emulation.setDeviceMetricsOverride", {
                    width: 1280,
                    height: 720,
                    deviceScaleFactor: 2,
                    mobile: false,
                });
                await page.addStyleTag({
                    content:
                        ".photograph-hides, .photograph-hides * { visibility: hidden !important; }",
                });
            }
            const hide = (names) =>
                page.evaluate((names) => {
                    const same = (a, b) =>
                        a === b ||
                        a.startsWith(b + " ") ||
                        (b.length > 3 &&
                            a.replace(/\s+/g, "") === b.replace(/\s+/g, ""));
                    for (const e of document.querySelectorAll(".ap-ctrl")) {
                        const label = e.getAttribute("aria-label") ?? "";
                        e.classList.toggle(
                            "photograph-hides",
                            names.some((n) => same(label, n)),
                        );
                    }
                }, names);
            await hide(hidden);
            await page.waitForTimeout(150); // until the new size and the hiding are drawn
            const { data } = await session.send("Page.captureScreenshot", {
                format: "png",
            });
            writeFileSync(file, Buffer.from(data, "base64"));
            await hide([]);
        },
        /** The names of the sound files that have played since the widget opened, in order. */
        heard: () =>
            page.evaluate(() =>
                window.heardSounds.map((s) =>
                    decodeURIComponent(s.split("/").pop()),
                ),
            ),
        /** The messages that the widget sent to bloom-player. */
        sent: () => page.evaluate(() => window.sentMessages),
        close: async () => {
            await browser.close();
            server.close();
        },
    };
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    const [folder, out = "."] = process.argv.slice(2);
    const widget = await openWidget(folder);
    // Slides fade their objects in, and nothing says when a slide has finished doing so.
    await widget.page.waitForTimeout(3000);
    mkdirSync(out, { recursive: true });
    await widget.page.screenshot({
        path: path.join(out, "original-start.png"),
    });
    for (const o of await widget.objects())
        console.log(
            `${o.label} | ${o.text.replace(/\s+/g, " ")} | ${o.left},${o.top} ${o.width}x${o.height}`,
        );
    await widget.close();
}
