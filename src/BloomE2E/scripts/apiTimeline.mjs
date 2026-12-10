// Print the calls that Bloom's own UI made to its API during one test, in the order they started,
// from the test's Playwright trace.
//
//   node scripts/apiTimeline.mjs <trace.zip | test-results/<test>/ folder>
//
// When a test fails, what Bloom's UI asked of the C# side, and in what order, is often what says
// whether the test or Bloom is wrong. The trace records every request, but only behind the HTML
// report's GUI or inside trace.zip. This reads the zip, keeps the `bloom/api/` calls, and prints
// one line for each: the time from the first call, the clock time, method, status, duration, and
// the path with its query; a request body follows on a line of its own. The suite's global
// teardown writes the same timeline beside each failed test's trace
// (fixtures/apiTimelineTeardown.ts).
//
// It runs under plain `node`, so it is plain JavaScript that imports only Node's modules;
// apiTimeline.d.mts gives its types.

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import * as zlib from "node:zlib";

/**
 * The files of the zip in `zip`, by name, each as a function that reads it. A trace holds many
 * screenshots and responses that the timeline never reads, so a file is inflated only when it is
 * read. Handles stored and deflated files, which is all a Playwright trace uses. (helpers/spreadsheetEditing.ts and helpers/bulkBloomPub.ts read zips the
 * same way, but this script runs under plain `node`, which cannot load TypeScript.)
 */
function readZip(zip) {
    // The end-of-central-directory record is the last thing in the file, followed only by a
    // comment of up to 64 KB.
    let end = zip.length - 22;
    while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0)
        throw new Error("This is not a zip file: it has no central directory.");
    const count = zip.readUInt16LE(end + 10);
    let at = zip.readUInt32LE(end + 16);
    const files = new Map();
    for (let i = 0; i < count; i++) {
        if (zip.readUInt32LE(at) !== 0x02014b50)
            throw new Error(`Zip central directory entry ${i} is damaged.`);
        const method = zip.readUInt16LE(at + 10);
        const compressedSize = zip.readUInt32LE(at + 20);
        const nameLength = zip.readUInt16LE(at + 28);
        const extraLength = zip.readUInt16LE(at + 30);
        const commentLength = zip.readUInt16LE(at + 32);
        const localHeader = zip.readUInt32LE(at + 42);
        const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
        const dataStart =
            localHeader +
            30 +
            zip.readUInt16LE(localHeader + 26) +
            zip.readUInt16LE(localHeader + 28);
        const raw = zip.subarray(dataStart, dataStart + compressedSize);
        if (method !== 0 && method !== 8)
            throw new Error(
                `${name} in the zip uses compression method ${method}, which this cannot read.`,
            );
        files.set(name, () => (method === 0 ? raw : zlib.inflateRawSync(raw)));
        at += 46 + nameLength + extraLength + commentLength;
    }
    return files;
}

export const timelineFileName = "api-timeline.txt";

/** The longest request body shown, in characters. */
const maxBodyLength = 300;

function jsonLines(data) {
    return data
        .toString("utf8")
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line));
}

function decodeForReading(text) {
    try {
        return decodeURIComponent(text.replace(/\+/g, " "));
    } catch {
        return text;
    }
}

/** A request's body as text to show, read inline or from the trace's resources. */
function readBody(postData, files) {
    if (!postData) return undefined;
    const bytes = postData.text
        ? Buffer.from(postData.text, "utf8")
        : files.get(`resources/${postData._sha1}`)?.();
    if (!bytes || bytes.length === 0) return undefined;
    if (/x-www-form-urlencoded/i.test(postData.mimeType))
        return decodeForReading(bytes.toString("utf8"));
    if (/^text\/|json|xml|javascript/i.test(postData.mimeType))
        return bytes.toString("utf8");
    return `<${bytes.length} bytes of ${postData.mimeType}>`;
}

/**
 * The `bloom/api/` calls of the test that a trace.zip belongs to, in the order they started: from
 * every browser context in the trace (a test that restarts Bloom has more than one).
 *
 * Each context's `<n>-trace.network` holds what the context fetched since the worker connected to
 * it, so for every test after the first that used the same Bloom it also holds the earlier tests'
 * calls. The context's `<n>-trace.trace` starts with the context-options event of this test's
 * recording, and only the calls from then on are this test's.
 */
export function readApiTimeline(traceZip) {
    const files = readZip(fs.readFileSync(traceZip));
    const calls = [];
    for (const [name, read] of files) {
        const network = /^(.*)trace\.network$/.exec(name);
        if (!network) continue;
        const trace = files.get(`${network[1]}trace.trace`);
        const recordingStart =
            (trace &&
                jsonLines(trace()).find((e) => e.type === "context-options")
                    ?.monotonicTime) ??
            0;
        for (const event of jsonLines(read())) {
            if (event.type !== "resource-snapshot") continue;
            const snapshot = event.snapshot;
            const url = snapshot.request.url;
            const apiAt = url.indexOf("/bloom/api/");
            const monotonicTime = snapshot._monotonicTime ?? 0;
            if (apiAt < 0 || monotonicTime < recordingStart) continue;
            calls.push({
                startedAt: new Date(snapshot.startedDateTime),
                monotonicTime,
                method: snapshot.request.method,
                status: snapshot.response.status,
                failure: snapshot.response._failureText,
                durationMs: snapshot.time,
                path: url.substring(apiAt + "/bloom/api/".length),
                body: readBody(snapshot.request.postData, files),
            });
        }
    }
    calls.sort(
        (a, b) =>
            a.startedAt.getTime() - b.startedAt.getTime() ||
            a.monotonicTime - b.monotonicTime,
    );
    return calls;
}

function oneLine(text, maxLength) {
    const flat = text.replace(/\s*\n\s*/g, " ");
    return flat.length > maxLength
        ? `${flat.substring(0, maxLength)}… (${flat.length} characters)`
        : flat;
}

/** The timeline as text, one line for each call and one more for each request body. */
export function formatApiTimeline(calls, source) {
    const lines = [
        `Bloom API calls in ${source}, in the order they started (${calls.length}):`,
        "",
    ];
    const first = calls[0]?.startedAt.getTime();
    for (const call of calls) {
        const elapsed = ((call.startedAt.getTime() - first) / 1000).toFixed(3);
        const clock = call.startedAt.toISOString().substring(11, 23);
        const status =
            call.status > 0 ? String(call.status) : (call.failure ?? "failed");
        const duration =
            call.durationMs >= 0 ? `${Math.round(call.durationMs)}ms` : "-";
        lines.push(
            `${`+${elapsed}s`.padStart(10)}  ${clock}  ${call.method.padEnd(6)} ${status.padEnd(5)} ${duration.padStart(7)}  ${decodeForReading(call.path)}`,
        );
        if (call.body !== undefined)
            lines.push(
                `${" ".repeat(26)}body: ${oneLine(call.body, maxBodyLength)}`,
            );
    }
    return lines.join("\n") + "\n";
}

/**
 * Writes `api-timeline.txt` beside the trace.zip of each test output folder directly under
 * `outputDir` (Playwright's test-results folder) that has one and has no timeline yet. Playwright
 * keeps a trace only for a test that failed. Returns the files written. A trace that cannot be
 * read costs only its own timeline.
 */
export function writeApiTimelines(outputDir) {
    const written = [];
    if (!fs.existsSync(outputDir)) return written;
    for (const entry of fs.readdirSync(outputDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const folder = path.join(outputDir, entry.name);
        const traceZip = path.join(folder, "trace.zip");
        const timelinePath = path.join(folder, timelineFileName);
        if (!fs.existsSync(traceZip) || fs.existsSync(timelinePath)) continue;
        try {
            fs.writeFileSync(
                timelinePath,
                formatApiTimeline(readApiTimeline(traceZip), "trace.zip"),
            );
            written.push(timelinePath);
        } catch (error) {
            console.warn(
                `Could not write the API timeline of ${traceZip}: ${error}`,
            );
        }
    }
    return written;
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const target = process.argv[2];
    if (!target || process.argv.length > 3) {
        console.error(
            "Usage: node scripts/apiTimeline.mjs <trace.zip | test-results/<test>/ folder>",
        );
        process.exit(2);
    }
    const traceZip = fs.statSync(target).isDirectory()
        ? path.join(target, "trace.zip")
        : target;
    // A reader such as `| head` may close the pipe before the timeline ends; that is not a failure.
    process.stdout.on("error", (error) => {
        if (error.code === "EPIPE") process.exit(0);
        throw error;
    });
    process.stdout.write(
        formatApiTimeline(readApiTimeline(traceZip), traceZip),
    );
}
