// scripts/apiTimeline.mjs, which prints the Bloom API calls that a failed test's trace recorded,
// and the global teardown's use of it. These need no Bloom: they write trace.zip files holding
// entries in the shape that a real trace's `<n>-trace.network` and `<n>-trace.trace` have.

import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import {
    formatApiTimeline,
    readApiTimeline,
    timelineFileName,
    writeApiTimelines,
} from "../scripts/apiTimeline.mjs";
import { writeZip } from "../helpers/spreadsheetEditing";

const scriptPath = Path.join(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "scripts",
    "apiTimeline.mjs",
);

/** The trace's monotonic clock, in the same seconds as the network entries' wall clock. */
const monotonic = (isoTime: string) => Date.parse(isoTime) / 1000;

function networkLine(
    startedDateTime: string,
    method: string,
    url: string,
    status: number,
    extra: {
        postData?: object;
        failureText?: string;
    } = {},
): string {
    return JSON.stringify({
        type: "resource-snapshot",
        snapshot: {
            startedDateTime,
            time: 12.4,
            request: { method, url, postData: extra.postData },
            response: { status, _failureText: extra.failureText },
            _monotonicTime: monotonic(startedDateTime),
        },
    });
}

function recordingStartLine(isoTime: string): string {
    return JSON.stringify({
        version: 8,
        type: "context-options",
        monotonicTime: monotonic(isoTime),
    });
}

const api = "http://localhost:8089/bloom/api/";

// Two browser contexts, as in a test that restarts Bloom, each file in its own order, with calls
// that are not to the API mixed in. Context 0 served an earlier test of the same worker too, so
// its network file starts with that test's call, from before this test's recording started.
const traceEntries = {
    "0-trace.trace": recordingStartLine("2026-12-03T03:56:05.000Z"),
    "0-trace.network": [
        networkLine(
            "2026-12-03T03:56:20.000Z",
            "GET",
            `${api}audio/checkForAnyRecording?ids=i69cdb056`,
            200,
        ),
        networkLine(
            "2026-12-03T03:56:01.000Z",
            "GET",
            `${api}audio/checkForAnyRecording?ids=earlierTest`,
            200,
        ),
        networkLine(
            "2026-12-03T03:56:10.000Z",
            "GET",
            `${api}audio/checkForAnyRecording?ids=i40279cf0`,
            200,
        ),
        networkLine(
            "2026-12-03T03:56:11.000Z",
            "GET",
            "http://localhost:8089/bloom/bookEdit/toolbox/toolbox.css",
            200,
        ),
    ].join("\n"),
    "1-trace.trace": recordingStartLine("2026-12-03T03:56:14.000Z"),
    "1-trace.network": [
        networkLine(
            "2026-12-03T03:56:15.000Z",
            "POST",
            `${api}fileIO/copyFile`,
            200,
            {
                postData: {
                    mimeType: "application/json; charset=UTF-8",
                    text: "",
                    _sha1: "abc123.json",
                },
            },
        ),
        networkLine(
            "2026-12-03T03:56:16.000Z",
            "POST",
            `${api}i18n/loadStrings`,
            200,
            {
                postData: {
                    mimeType:
                        "application/x-www-form-urlencoded; charset=UTF-8",
                    text: "Common.Close=Close+it%2C+please",
                },
            },
        ),
        networkLine(
            "2026-12-03T03:56:17.000Z",
            "GET",
            `${api}editView/pageContent`,
            -1,
            { failureText: "net::ERR_ABORTED" },
        ),
    ].join("\n"),
    "resources/abc123.json": '{"from":"x.mp3","to":"audio/i69cdb056.mp3"}',
};

/** Writes a trace.zip of `traceEntries` into `folder`, and returns its path. */
function writeTrace(folder: string): string {
    fs.mkdirSync(folder, { recursive: true });
    const zipPath = Path.join(folder, "trace.zip");
    fs.writeFileSync(
        zipPath,
        writeZip(
            Object.entries(traceEntries).map(([name, text]) => ({
                name,
                data: Buffer.from(text, "utf8"),
            })),
        ),
    );
    return zipPath;
}

let workDir: string;

test.beforeEach(() => {
    workDir = fs.mkdtempSync(Path.join(os.tmpdir(), "api-timeline-"));
});

test.afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
});

test("reads this test's API calls from every context of a trace.zip, in the order they started", () => {
    const calls = readApiTimeline(writeTrace(workDir));

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        "GET audio/checkForAnyRecording?ids=i40279cf0",
        "POST fileIO/copyFile",
        "POST i18n/loadStrings",
        "GET editView/pageContent",
        "GET audio/checkForAnyRecording?ids=i69cdb056",
    ]);
    // A body kept as a resource of the trace is read from it; one kept inline is used as it is.
    expect(calls[1].body).toBe('{"from":"x.mp3","to":"audio/i69cdb056.mp3"}');
    expect(calls[2].body).toBe("Common.Close=Close it, please");
    expect(calls[3].status).toBe(-1);
    expect(calls[3].failure).toBe("net::ERR_ABORTED");
});

test("prints one line for each call, with the time from the first and the body under it", () => {
    const text = formatApiTimeline(
        readApiTimeline(writeTrace(workDir)),
        "trace.zip",
    );
    const lines = text.trimEnd().split("\n");

    expect(lines[0]).toBe(
        "Bloom API calls in trace.zip, in the order they started (5):",
    );
    expect(lines[2]).toMatch(
        /^ +\+0\.000s +03:56:10\.000 +GET +200 +12ms +audio\/checkForAnyRecording\?ids=i40279cf0$/,
    );
    expect(lines[3]).toMatch(
        /^ +\+5\.000s +03:56:15\.000 +POST +200 .*fileIO\/copyFile$/,
    );
    expect(lines[4]).toBe(
        `${" ".repeat(26)}body: {"from":"x.mp3","to":"audio/i69cdb056.mp3"}`,
    );
    expect(lines[7]).toMatch(
        / GET +net::ERR_ABORTED +12ms +editView\/pageContent$/,
    );
    expect(lines[8]).toMatch(/^ +\+10\.000s .*ids=i69cdb056$/);
    expect(lines).toHaveLength(9);
});

test("the command line takes a test's output folder as well as its trace.zip", () => {
    const testFolder = Path.join(workDir, "some-test-chromium");
    const zipPath = writeTrace(testFolder);

    const run = (target: string) =>
        execFileSync(process.execPath, [scriptPath, target], {
            encoding: "utf8",
        });
    const fromFolder = run(testFolder);

    expect(fromFolder).toContain("fileIO/copyFile");
    expect(fromFolder).toBe(run(zipPath));
});

test("writes a timeline beside each trace in an output folder, and leaves the rest alone", () => {
    const failed = Path.join(workDir, "failed-test");
    const passed = Path.join(workDir, "passed-test");
    const alreadyDone = Path.join(workDir, "already-done");
    const broken = Path.join(workDir, "broken-trace");
    writeTrace(failed);
    fs.mkdirSync(passed);
    writeTrace(alreadyDone);
    fs.writeFileSync(Path.join(alreadyDone, timelineFileName), "kept");
    fs.mkdirSync(broken);
    fs.writeFileSync(Path.join(broken, "trace.zip"), "not a zip");

    const written = writeApiTimelines(workDir);

    expect(written).toEqual([Path.join(failed, timelineFileName)]);
    expect(
        fs.readFileSync(Path.join(failed, timelineFileName), "utf8"),
    ).toContain("fileIO/copyFile");
    expect(fs.existsSync(Path.join(passed, timelineFileName))).toBe(false);
    expect(
        fs.readFileSync(Path.join(alreadyDone, timelineFileName), "utf8"),
    ).toBe("kept");
    expect(fs.existsSync(Path.join(broken, timelineFileName))).toBe(false);
});
