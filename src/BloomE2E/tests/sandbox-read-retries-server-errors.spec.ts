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

const shortDelays = [10, 10, 10];

/**
 * A local server that answers its requests with `statuses`, one per request in turn, and the last
 * one from then on. Returns its address and the number of requests it has had.
 */
async function startServer(
    statuses: number[],
): Promise<{ url: string; requests: () => number; close: () => void }> {
    let count = 0;
    const server = http.createServer((_request, response) => {
        const status = statuses[Math.min(count, statuses.length - 1)];
        count++;
        response.writeHead(status, { "Content-Type": "application/json" });
        response.end(status === 200 ? '{"results":[]}' : "");
    });
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    return {
        url: `http://127.0.0.1:${port}/parse/classes/books`,
        requests: () => count,
        close: () => server.close(),
    };
}

test("a read that the server fails with 500 twice gets the third answer", async () => {
    const server = await startServer([500, 500, 200]);
    try {
        const response = await getFromSandboxRetryingServerErrors(
            server.url,
            {},
            "a query for books",
            shortDelays,
        );
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ results: [] });
        expect(server.requests()).toBe(3);
    } finally {
        server.close();
    }
});

test("a read that the server fails on every try names each try's status", async () => {
    const server = await startServer([500, 503]);
    try {
        await expect(
            getFromSandboxRetryingServerErrors(
                server.url,
                {},
                "a query for books",
                shortDelays,
            ),
        ).rejects.toThrow(
            "failed 4 tries of a query for books, the last with 503: . Each try got: 500: ; 503: ; 503: ; 503: .",
        );
        expect(server.requests()).toBe(4);
    } finally {
        server.close();
    }
});

test("a read that the server refuses with 4xx is not tried again", async () => {
    const server = await startServer([400, 200]);
    try {
        const response = await getFromSandboxRetryingServerErrors(
            server.url,
            {},
            "a query for books",
            shortDelays,
        );
        expect(response.status).toBe(400);
        expect(server.requests()).toBe(1);
    } finally {
        server.close();
    }
});

test("a read that reaches no server is tried again, then fails saying so", async () => {
    const server = await startServer([200]);
    const url = server.url;
    server.close();
    await expect(
        getFromSandboxRetryingServerErrors(
            url,
            {},
            "a query for books",
            shortDelays,
        ),
    ).rejects.toThrow(
        /failed 4 tries of a query for books, the last with no answer/,
    );
});
