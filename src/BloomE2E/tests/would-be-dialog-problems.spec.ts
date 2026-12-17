// The fixture's handling of a NonFatalProblem that a person would have seen as a dialog (BL-17392).
//
// Under --e2e Bloom shows no problem to anyone; it writes each one to stderr instead, and marks
// those that would have been a dialog on this build's channel (NonFatalProblem.Report). The fixture
// keeps those apart from bloomApp.takeNonFatalProblems() and fails a test that leaves any, unless
// the test takes them with bloomApp.takeWouldBeDialogProblems().
//
// Bloom's /bloom/test-dialog address reports such a problem (ModalIf.All) on demand.

import { expect, test } from "../fixtures/bloomTest";
import { peekWouldBeDialogProblems } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiGet } from "../helpers/api";

// What Bloom reports for /bloom/test-dialog (BloomServer.cs).
const kTestDialogMessage = "Test of bringing dialog in front of Browser.";

/** Ask the Bloom on `httpPort` to report the test-dialog problem. */
async function reportTestDialogProblem(httpPort: number): Promise<void> {
    const response = await fetch(
        `http://localhost:${httpPort}/bloom/test-dialog`,
        { signal: AbortSignal.timeout(slowed(15000)) },
    );
    expect(
        response.status,
        `Bloom's /bloom/test-dialog answered: ${await response.text()}`,
    ).toBe(200);
}

/**
 * Take would-be dialogs with `take` until `count` have come, and return them. Bloom writes each
 * line as it reports the problem, but the line reaches the fixture through a pipe.
 */
async function takeWouldBeDialogsWhenTheyCome(
    take: () => string[],
    count: number,
    message: string,
): Promise<string[]> {
    const taken: string[] = [];
    await expect
        .poll(
            () => {
                taken.push(...take());
                return taken.length;
            },
            { message, timeout: slowed(15000) },
        )
        .toBe(count);
    return taken;
}

test.use({
    collectionSpec: { name: "would-be-dialog-problems", languages: ["en"] },
});

test("a problem that a person would see as a dialog comes to takeWouldBeDialogProblems, not takeNonFatalProblems", async ({
    bloomApp,
}) => {
    expect(
        bloomApp.takeWouldBeDialogProblems(),
        "test setup: no would-be dialog before the test asks for one",
    ).toEqual([]);
    bloomApp.takeNonFatalProblems();

    await reportTestDialogProblem(bloomApp.httpPort);

    expect(
        await takeWouldBeDialogsWhenTheyCome(
            bloomApp.takeWouldBeDialogProblems,
            1,
            "Bloom's test-dialog problem never came to takeWouldBeDialogProblems",
        ),
    ).toEqual([kTestDialogMessage]);
    expect(
        bloomApp.takeNonFatalProblems(),
        "a would-be dialog must not also come to takeNonFatalProblems, where a test could swallow it",
    ).toEqual([]);
});

test("a would-be dialog from an API handler that threw names the exception", async ({
    bloomApp,
    page,
}) => {
    bloomApp.takeWouldBeDialogProblems();
    // common/clickHereForHelp throws when its "problem" parameter is missing (ApiRequest's
    // RequiredParam), and ApiRequest reports what a handler throws as "Error in <url>".
    await expect(
        apiGet(page, "common/clickHereForHelp"),
        "Sanity check: the call without its parameter should fail",
    ).rejects.toThrow(/returned \d{3}/);

    const [line] = await takeWouldBeDialogsWhenTheyCome(
        bloomApp.takeWouldBeDialogProblems,
        1,
        "Bloom's report of the handler's exception never came to takeWouldBeDialogProblems",
    );
    // The exception's type, message and stack follow the short message on the one line.
    expect(line).toMatch(
        /^Error in \/bloom\/api\/common\/clickHereForHelp \| /,
    );
    expect(line).toContain(
        "System.ApplicationException: The query /bloom/api/common/clickHereForHelp should have parameter problem",
    );
    expect(line).toContain("RequiredParam");
});

test("the fixture fails a test that leaves a would-be dialog untaken", async ({
    bloomApp,
}) => {
    await reportTestDialogProblem(bloomApp.httpPort);
    // Wait, without taking it, until the problem has reached the fixture, so that the test does
    // not end before its line comes through the pipe and pass for that reason.
    await expect
        .poll(() => peekWouldBeDialogProblems(), {
            message: "Bloom's test-dialog problem never reached the fixture",
            timeout: slowed(15000),
        })
        .toEqual([kTestDialogMessage]);
    // Only now: the failure this expects is failOnBloomProblem's, as the test ends, and any
    // failure before this point (the problem never arriving) must fail the test outright.
    test.fail();
});
