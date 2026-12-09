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
const Screen: React.FunctionComponent = () => {
    const [progressState, setProgressState] = useState(ProgressState.Done);
    const [closePending, setClosePending] = useState(false);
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

async function sendMessage(progressKind: string, message: string) {
    await act(async () => {
        WebSocketManager.mockSend(context, {
            clientContext: context,
            id: "message",
            progressKind,
            message,
        });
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

beforeEach(async () => {
    answerTask = undefined;
    vi.spyOn(WebSocketManager, "notifyReady").mockImplementation(
        (_context, onReady) => onReady(),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => {
        renderRoot(<Screen />, container);
    });
});

afterEach(() => {
    unmountRoot(container);
    container.remove();
    vi.restoreAllMocks();
});

describe("PublishProgressDialog", () => {
    it("shows an error with its Close button when the error comes before the task's answer", async () => {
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

    // A Note can come after the user stopped publishing over USB, when the copy finishes.
    it.each([
        ["Progress", "Preparing Preview"],
        ["Note", "You can now read Un livre in Bloom Reader!"],
    ])(
        "stays closed when a %s comes after the task's answer",
        async (progressKind, message) => {
            await giveTaskAnswer();
            await sendMessage(progressKind, message);

            expect(closeButton()).toBeUndefined();
        },
    );
});
