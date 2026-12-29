// Downloads one file for the build scripts (get-assistant-programs.mjs).
//
// A server such as raw.githubusercontent.com sometimes answers with a 503 for a moment, and one such answer
// must not stop a whole nightly test job. So a download that meets a server error, a 429 or a failed
// connection waits and tries again, up to kTries times in all. An answer that will not change, such as a
// 404, fails at once.

const kTries = 4;
const kFirstWaitMs = 2000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const mayPass = (status) => status === 429 || status >= 500;

/**
 * Fetches url and returns its bytes. Throws when the server still has not answered with success after
 * kTries tries. `fetch` and `wait` stand in for the real ones in tests.
 */
export async function download(
    url,
    { fetch: fetchUrl = fetch, wait = sleep } = {},
) {
    for (let tryNumber = 1; ; tryNumber++) {
        let failure;
        try {
            const response = await fetchUrl(url);
            if (response.ok) return Buffer.from(await response.arrayBuffer());
            failure = `${url}: HTTP ${response.status}`;
            if (!mayPass(response.status)) throw new Error(failure);
        } catch (error) {
            // A failed connection: fetch throws a TypeError ("fetch failed").
            if (!(error instanceof TypeError)) throw error;
            failure = `${url}: ${error.message}`;
        }
        if (tryNumber === kTries)
            throw new Error(`${failure} (after ${kTries} tries)`);
        const waitMs = kFirstWaitMs * 2 ** (tryNumber - 1);
        console.log(`${failure}; trying again in ${waitMs / 1000} s`);
        await wait(waitMs);
    }
}
