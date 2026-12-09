// A read from the Bloom Library sandbox (helpers/bloomLibraryServer.ts
// getFromSandboxRetryingServerErrors) tries again while the server answers 5xx or does not answer,
// and gives up at once on any other answer. No Bloom runs here, and nothing reaches the sandbox:
// a local server plays its part.
//
// BL-17406: the sandbox's parse-server answered 500, with no text, to one query of the
// permission-levels test, though the same query had been answered a minute before and the next
// test's queries were answered too. The test failed on that one answer.

import { expect, test } from "@playwright/test";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { getFromSandboxRetryingServerErrors } from "../helpers/bloomLibraryServer";

const read = (url: string) =>
    getFromSandboxRetryingServerErrors(
        url,
        {},
        "a query for books",
        [10, 10, 10],
    );

let server: http.Server | undefined;

test.afterEach(() => {
    server?.close();
    server = undefined;
});

/**
 * Start a local server that answers its requests with `statuses`, one per request in turn, and the
 * last one from then on. Returns its address and the number of requests it has had.
 */
async function startServer(
    statuses: number[],
): Promise<{ url: string; requests: () => number }> {
    let count = 0;
    server = http.createServer((_request, response) => {
        response.writeHead(statuses[Math.min(count++, statuses.length - 1)]);
        response.end();
    });
    await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    return { url: `http://127.0.0.1:${port}/`, requests: () => count };
}

test("a read that the server fails with 500 twice gets the third answer", async () => {
    const { url, requests } = await startServer([500, 500, 200]);
    expect((await read(url)).status).toBe(200);
    expect(requests()).toBe(3);
});

test("a read that the server fails on every try names each try's status", async () => {
    const { url, requests } = await startServer([500, 503]);
    await expect(read(url)).rejects.toThrow(
        "failed every one of 4 tries of a query for books: 500: ; 503: ; 503: ; 503: .",
    );
    expect(requests()).toBe(4);
});

test("a read that the server refuses with 4xx is not tried again", async () => {
    const { url, requests } = await startServer([400, 200]);
    expect((await read(url)).status).toBe(400);
    expect(requests()).toBe(1);
});

test("a read that reaches no server is tried again, then fails saying so", async () => {
    const { url } = await startServer([200]);
    server!.close();
    await expect(read(url)).rejects.toThrow(
        /failed every one of 4 tries of a query for books: no answer .*; no answer .*; no answer .*; no answer /,
    );
});
