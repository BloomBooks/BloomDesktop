// Tests of download.mjs, which the build scripts use to download a file.
// Run them with `node --test build/download.test.mjs`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { download } from "./download.mjs";

const url = "https://example.org/LICENSE";

// A fetch that gives each answer in turn: a number is a response with that status, an Error is thrown as
// fetch throws when the connection fails. It records how long each wait was asked to last, and waits for none of it.
// The body of each failed answer is a stream that adds its status to `cancelled` when it is cancelled.
function fakeServer(...answers) {
    const calls = [];
    const waits = [];
    const cancelled = [];
    return {
        calls,
        waits,
        cancelled,
        options: {
            fetch: async (requested) => {
                calls.push(requested);
                const answer = answers.shift();
                if (answer instanceof Error) throw answer;
                if (answer === 200)
                    return new Response("the license", { status: 200 });
                const stream = new ReadableStream({
                    cancel: () => {
                        cancelled.push(answer);
                    },
                });
                return new Response(stream, { status: answer });
            },
            wait: async (ms) => {
                waits.push(ms);
            },
        },
    };
}

test("returns the bytes of a file that the server sends at once", async () => {
    const server = fakeServer(200);
    const bytes = await download(url, server.options);
    assert.equal(bytes.toString(), "the license");
    assert.deepEqual(server.calls, [url]);
    assert.deepEqual(server.waits, []);
});

test("tries again after a server error, such as a 503 from raw.githubusercontent.com", async () => {
    const server = fakeServer(503, 502, 200);
    const bytes = await download(url, server.options);
    assert.equal(bytes.toString(), "the license");
    assert.deepEqual(server.calls, [url, url, url]);
    assert.equal(server.waits.length, 2);
    assert.ok(server.waits[1] > server.waits[0], "waits longer each time");
});

for (const [when, firstAnswer] of [
    ["the server asks it to slow down (429)", 429],
    ["the connection fails", new TypeError("fetch failed")],
]) {
    test(`tries again when ${when}`, async () => {
        const server = fakeServer(firstAnswer, 200);
        assert.equal(
            (await download(url, server.options)).toString(),
            "the license",
        );
        assert.equal(server.calls.length, 2);
    });
}

test("gives up after four tries, and says what the last one got", async () => {
    const server = fakeServer(503, 503, 503, 500, 200);
    await assert.rejects(download(url, server.options), {
        message: `${url}: HTTP 500 (after 4 tries)`,
    });
    assert.equal(server.calls.length, 4);
});

test("does not try again when the file is not there (404)", async () => {
    const server = fakeServer(404, 200);
    await assert.rejects(download(url, server.options), {
        message: `${url}: HTTP 404`,
    });
    assert.equal(server.calls.length, 1);
});

// Node keeps the connection of a response whose body nobody read, and that can keep the script running
// after the download it retried has come.
test("lets go of the body of every failed answer", async () => {
    const server = fakeServer(503, 503, 200);
    await download(url, server.options);
    const notFound = fakeServer(404);
    await assert.rejects(download(url, notFound.options));
    assert.deepEqual(server.cancelled, [503, 503]);
    assert.deepEqual(notFound.cancelled, [404]);
});
