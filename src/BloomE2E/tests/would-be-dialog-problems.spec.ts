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

    // Bloom writes the line as it reports the problem, but it reaches the fixture through a pipe.
    const taken: string[] = [];
    await expect
        .poll(
            () => {
                taken.push(...bloomApp.takeWouldBeDialogProblems());
                return taken;
            },
            {
                message:
                    "Bloom's test-dialog problem never came to takeWouldBeDialogProblems",
                timeout: slowed(15000),
            },
        )
        .toEqual([kTestDialogMessage]);
    expect(
        bloomApp.takeNonFatalProblems(),
        "a would-be dialog must not also come to takeNonFatalProblems, where a test could swallow it",
    ).toEqual([]);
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
