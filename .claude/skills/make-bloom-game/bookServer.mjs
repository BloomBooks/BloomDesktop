// A small web server for the files that are played, and the browser that plays them. playerShots.mjs and
// convert-activepresenter-game's playOriginal.mjs use both.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Playwright, from the package that Bloom's own component tests use, as run-bloom's helpers load it.
export const { chromium, devices } = createRequire(
    path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../src/BloomBrowserUI/react_components/component-tester/package.json",
    ),
)("playwright");

const mimeTypes = {
    ".htm": "text/html",
    // A widget page shows its index.html in an iframe.
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".gif": "image/gif",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".webm": "video/webm",
    ".mp4": "video/mp4",
};

/**
 * Serve folders on a free port, each under a path: { "/book/": "C:/books/x" }. Returns the server's
 * `origin` and `close`. It answers a request for a part of a file with that part, because Chrome gives
 * up on many videos when it gets the whole file.
 */
export async function serveFolders(folders) {
    const server = createServer((req, res) => {
        const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
        const prefix = Object.keys(folders).find((p) => url.startsWith(p));
        const file =
            prefix && path.join(folders[prefix], url.slice(prefix.length));
        const stats = file && statSync(file, { throwIfNoEntry: false });
        if (!stats?.isFile()) {
            res.writeHead(404).end();
            return;
        }
        const type = mimeTypes[path.extname(file).toLowerCase()];
        const headers = {
            "Accept-Ranges": "bytes",
            ...(type && { "Content-Type": type }),
        };
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
        const start = range ? Number(range[1]) : 0;
        const last = stats.size - 1;
        if (range && start > last) {
            res.writeHead(416, { "Content-Range": `bytes */${stats.size}` });
            res.end();
            return;
        }
        const end = range?.[2] ? Math.min(Number(range[2]), last) : last;
        if (range)
            headers["Content-Range"] = `bytes ${start}-${end}/${stats.size}`;
        headers["Content-Length"] = end - start + 1;
        res.writeHead(range ? 206 : 200, headers);
        if (stats.size === 0) {
            res.end();
            return;
        }
        const stream = createReadStream(file, { start, end });
        // The browser drops a request when it has enough of a video.
        res.on("close", () => stream.destroy());
        stream.pipe(res);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        // Any free port, so that this never answers for, or plays, another program's pages.
        server.listen(0, "127.0.0.1", resolve);
    });
    return {
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => {
            server.close();
            // Chrome holds connections open, which would keep the script from ending.
            server.closeAllConnections();
        },
    };
}

/**
 * Start the installed Chrome with no window, because Playwright's own Chromium cannot play the H.264
 * videos of most books. Without Chrome it starts Chromium, and says so.
 */
export async function launchBrowser() {
    try {
        return await chromium.launch({ channel: "chrome" });
    } catch (e) {
        console.warn(
            `Chrome did not start, so H.264 videos will not play: ${e.message.split("\n")[0]}`,
        );
        return chromium.launch();
    }
}
