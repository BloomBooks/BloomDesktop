import * as React from "react";
import { act, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import WebSocketManager from "../../utils/WebSocketManager";
import { PublishProgressDialog } from "./PublishProgressDialog";
import { ProgressState } from "./PublishProgressDialogInner";

// The answer to the task's POST, which each test gives when it chooses.
let answerTask: (() => void) | undefined;
vi.mock("../../utils/bloomApi", async (importOriginal) => {
    const original =
        await importOriginal<typeof import("../../utils/bloomApi")>();
    return {
        ...original,
        postData: (
            _url: string,
            _data: unknown,
            successCallback?: () => void,
        ) => {
            answerTask = successCallback;
            return Promise.resolve();
        },
    };
});

const context = "progress-dialog-test";
const licensingMessage =
    "The copyright holder of this book has not licensed it for publishing in French.";

// Holds the dialog's state as a publish screen does (ReaderPublishScreen, for one): the dialog
// starts out hidden in Done, and the task's answer asks the dialog to close unless it has
// something to show.
//
// With errorAsAnswerIsTakenIn, an Error comes in the moment that the screen has taken in the
// task's answer: the screen has rendered with closePending set, and the dialog's effect that acts
// on it has not run yet. A layout effect runs in that gap. On a busy machine a websocket message
// can land there.
const Screen: React.FunctionComponent<{ errorAsAnswerIsTakenIn?: boolean }> = (
    props,
) => {
    const [progressState, setProgressState] = useState(ProgressState.Done);
    const [closePending, setClosePending] = useState(false);
    React.useLayoutEffect(() => {
        if (props.errorAsAnswerIsTakenIn && closePending)
            mockProgressMessage("Error", licensingMessage);
    }, [closePending, props.errorAsAnswerIsTakenIn]);
    return (
        <PublishProgressDialog
            heading="Creating Digital Book"
            webSocketClientContext={context}
            apiForStartingTask="publish/bloompub/updatePreview"
            onTaskComplete={() => setClosePending(true)}
            closePending={closePending}
            setClosePending={setClosePending}
            progressState={progressState}
            setProgressState={setProgressState}
        />
    );
};

let container: HTMLDivElement;

async function mountScreen(errorAsAnswerIsTakenIn = false) {
    await act(async () => {
        renderRoot(
            <Screen errorAsAnswerIsTakenIn={errorAsAnswerIsTakenIn} />,
            container,
        );
    });
}
function mockProgressMessage(progressKind: string, message: string) {
    WebSocketManager.mockSend(context, {
        clientContext: context,
        id: "message",
        progressKind,
        message,
    });
}
async function sendMessage(progressKind: string, message: string) {
    await act(async () => {
        mockProgressMessage(progressKind, message);
    });
}
async function giveTaskAnswer() {
    expect(answerTask, "the dialog never started the task").toBeDefined();
    await act(async () => {
        answerTask!();
    });
}
function closeButton() {
    return Array.from(document.body.querySelectorAll("button")).find(
        (b) => b.textContent === "Close",
    );
}
function messagesShown() {
    return document.body.querySelector(".progress-messages")?.textContent;
}

beforeEach(() => {
    answerTask = undefined;
    vi.spyOn(WebSocketManager, "notifyReady").mockImplementation(
        (_context, onReady) => onReady(),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
});

afterEach(() => {
    unmountRoot(container);
    container.remove();
    vi.restoreAllMocks();
});

describe("PublishProgressDialog", () => {
    it("shows an error with its Close button when the error comes before the task's answer", async () => {
        await mountScreen();
        await sendMessage("Error", licensingMessage);
        await giveTaskAnswer();

        expect(
            closeButton(),
            "the dialog offered no Close button",
        ).toBeDefined();
        expect(messagesShown()).toContain(licensingMessage);
    });

    it.each(["Error", "Warning"])(
        "shows a %s with its Close button when it comes after the task's answer",
        async (progressKind) => {
            await mountScreen();
            await giveTaskAnswer();
            expect(
                closeButton(),
                "a task that said nothing should close the dialog",
            ).toBeUndefined();

            await sendMessage(progressKind, licensingMessage);

            expect(
                closeButton(),
                `the dialog closed and never showed the ${progressKind} that came after the task's answer`,
            ).toBeDefined();
            expect(messagesShown()).toContain(licensingMessage);
        },
    );

    it("shows an error with its Close button when the error comes as the screen takes in the task's answer", async () => {
        await mountScreen(true);
        await giveTaskAnswer();

        expect(
            closeButton(),
            "the dialog closed and never showed the error that came as the screen took in the task's answer",
        ).toBeDefined();
        expect(messagesShown()).toContain(licensingMessage);
    });

    // A Note can come after the user stopped publishing over USB, when the copy finishes.
    it.each([
        ["Progress", "Preparing Preview"],
        ["Note", "You can now read Un livre in Bloom Reader!"],
    ])(
        "stays closed when a %s comes after the task's answer",
        async (progressKind, message) => {
            await mountScreen();
            await giveTaskAnswer();
            await sendMessage(progressKind, message);

            expect(closeButton()).toBeUndefined();
        },
    );
});
