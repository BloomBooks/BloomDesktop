// Drives a running Bloom from inside its own WebView2 page over CDP, so every call goes through
// Bloom's own HTTP API exactly as its UI does.
//
// Usage: node bloomPage.mjs <cdpPort> <command> [args]
//   font-rows                  Bloom's Fonts-panel data (stylesAndFonts/getDataRows) for the selected
//                              book, current and other languages: which style/language uses which font.
//   process-book <bookId>      external/process-book with reportOverflow on a book in the open
//                              collection; waits and prints the final status, whose "overflow" lists
//                              every text box the editor would mark as overflowing. Collection tab only.
//   select-book <bookId>       click that book's button on the Collection tab.
//   click <text>               click the first visible element with exactly this text (tabs, buttons).
//   open-collection <path to .bloomCollection>
//                              workspace/openCollection (what picking a collection in Other Collection
//                              does); waits until the Collection tab shows that collection.
//   shot <out.png>             screenshot of the Bloom window's web content.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../..",
);
const require = createRequire(
    path.join(repoRoot, "src/BloomBrowserUI/package.json"),
);
const { chromium } = require("playwright");

const [port, command, a1, a2] = process.argv.slice(2);
if (!port || !command) {
    console.error("usage: node bloomPage.mjs <cdpPort> <command> [args]");
    process.exit(2);
}

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
try {
    const page = browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => !p.url().startsWith("about:"));
    const inPage = (fn, arg) => page.evaluate(fn, arg);
    let result;
    switch (command) {
        case "font-rows":
            result = await inPage(async () => {
                const out = {};
                for (const languages of ["current", "other"]) {
                    const r = await fetch(
                        `/bloom/api/stylesAndFonts/getDataRows?languages=${languages}`,
                    );
                    out[languages] = (await r.json()).map(
                        (row) =>
                            `${row.style} | ${row.languageTag} | ${row.fontName} | ${row.pageDescription}`,
                    );
                }
                return out;
            });
            break;
        case "process-book":
            result = await inPage(async (id) => {
                const start = await fetch("/bloom/api/external/process-book", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id, reportOverflow: true }),
                });
                if (!start.ok)
                    return {
                        state: "failed to start",
                        error: await start.text(),
                    };
                const { jobId } = await start.json();
                for (;;) {
                    await new Promise((r) => setTimeout(r, 500));
                    const s = await (
                        await fetch(
                            `/bloom/api/external/process-book-status?jobId=${jobId}`,
                        )
                    ).json();
                    if (s.state !== "running") return s;
                }
            }, a1);
            break;
        case "select-book":
            await page.locator(`[data-book-id="${a1}"] button`).first().click();
            result = "selected " + a1;
            break;
        case "click":
            await page
                .getByText(a1, { exact: true })
                .locator("visible=true")
                .first()
                .click();
            result = "clicked " + a1;
            break;
        case "open-collection": {
            await inPage(
                (p) =>
                    fetch("/bloom/api/workspace/openCollection", {
                        method: "POST",
                        body: p,
                    }),
                a1,
            );
            // Bloom reloads its workspace page for the new collection, so reconnect until the
            // Collection tab's heading (the collection folder's name) is the new one.
            const folderName = path.basename(path.dirname(a1));
            const deadline = Date.now() + 120000;
            for (;;) {
                if (Date.now() > deadline)
                    throw new Error("Bloom did not show " + folderName);
                await new Promise((r) => setTimeout(r, 1000));
                const b = await chromium
                    .connectOverCDP(`http://127.0.0.1:${port}`)
                    .catch(() => null);
                if (!b) continue;
                const p = b
                    .contexts()
                    .flatMap((c) => c.pages())
                    .find((x) => !x.url().startsWith("about:"));
                const heading = await p
                    ?.evaluate(() =>
                        [...document.querySelectorAll("h1,h2")].map((h) =>
                            h.textContent.trim(),
                        ),
                    )
                    .catch(() => []);
                await b.close().catch(() => {});
                if (heading?.includes(folderName)) break;
            }
            result = "opened " + a1;
            break;
        }
        case "shot":
            await page.screenshot({ path: a1 });
            result = "saved " + a1;
            break;
        default:
            throw new Error("unknown command " + command);
    }
    console.log(
        typeof result === "string" ? result : JSON.stringify(result, null, 1),
    );
} finally {
    // Disconnects; Bloom's browser keeps running.
    await browser.close().catch(() => {});
}
