import axios from "axios";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import WebSocketManager, {
    type IBloomWebSocketEvent,
} from "../../utils/WebSocketManager";
import {
    type IAiChatConversation,
    kWebSocketContext,
} from "./aiChatConversation";
import {
    useTranscriptPageCapture,
    waitForPagePicture,
} from "./transcriptPageCapture";

const frameState = vi.hoisted(() => ({ isLoading: false }));
vi.mock("../../bookEdit/js/pageFrame", () => ({
    isPageFrameLoading: () => frameState.isLoading,
}));
vi.stubGlobal("_SKIP_WEBSOCKET_CREATION_", true);

const Recorder: React.FunctionComponent = () => {
    useTranscriptPageCapture();
    return null;
};

const endRound = () =>
    WebSocketManager.mockSend(kWebSocketContext, {
        clientContext: kWebSocketContext,
        id: "roundEnded",
        messageId: "answer",
    } as IBloomWebSocketEvent);

let root: Root;
let frame: HTMLIFrameElement;
const post = vi.spyOn(axios, "post");
const get = vi.spyOn(axios, "get");
const conversation = { name: "as the sidebar has it" } as IAiChatConversation;

// As Bloom does when it loads the page.
function showPage(color: string, id = "page1") {
    const page = frame.contentDocument!.createElement("div");
    page.id = id;
    page.className = "bloom-page";
    page.style.cssText = `width:200px;height:160px;background:${color}`;
    frame.contentDocument!.body.replaceChildren(page);
}

async function expectOnePictureOfBluePage() {
    await vi.waitFor(() => expect(post).toHaveBeenCalled(), { timeout: 10000 });
    expect(post).toHaveBeenCalledTimes(1);
    const [url, data] = post.mock.calls[0] as [
        string,
        { messageId: string; picture: string },
    ];
    expect(url).toMatch(/aiChat\/recordTranscriptPage$/);
    expect(data.messageId).toBe("answer");
    const image = new Image();
    image.src = data.picture;
    await image.decode();
    expect([image.width, image.height]).toEqual([200, 160]);
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(image, 0, 0);
    const [red, , blue] = context.getImageData(100, 100, 1, 1).data;
    expect(red).toBeLessThan(10);
    expect(blue).toBeGreaterThan(245);
}

beforeEach(() => {
    post.mockReset().mockResolvedValue({});
    get.mockReset().mockResolvedValue({ data: { name: "with the picture" } });
    frameState.isLoading = false;
    // Vitest runs this file in a frame, and Bloom looks for the page's frame in the parent. See getPageIFrame.
    frame = parent.document.createElement("iframe");
    frame.id = "page";
    frame.style.height = "50px";
    parent.document.body.appendChild(frame);
    root = createRoot(document.createElement("div"));
    flushSync(() => root.render(React.createElement(Recorder)));
});
afterEach(() => {
    vi.useRealTimers();
    root.unmount();
    frame.remove();
});

it("takes one picture when a round ends, of the whole page as Bloom has loaded it again", async () => {
    showPage("red");
    endRound();
    showPage("blue");
    await expectOnePictureOfBluePage();
});

it.each(["the old page", "no page"])(
    "waits for a page that loads slowly, while the frame has %s",
    async (meanwhile) => {
        vi.useFakeTimers({ toFake: ["setTimeout"] });
        if (meanwhile === "the old page") showPage("red");
        frameState.isLoading = true;
        endRound();
        // Longer than a page has to stay the same.
        await vi.advanceTimersByTimeAsync(10000);
        showPage("blue");
        frameState.isLoading = false;
        await vi.advanceTimersByTimeAsync(10000);
        vi.useRealTimers();
        await expectOnePictureOfBluePage();
    },
);

it("takes none when the person goes to another page right after the round", async () => {
    showPage("red");
    endRound();
    showPage("blue", "page2");
    await waitForPagePicture(conversation);
    expect(post).not.toHaveBeenCalled();
});

it("lets a transcript that is saved right after the round wait for the picture", async () => {
    showPage("blue");
    expect(await waitForPagePicture(conversation)).toBe(conversation);
    endRound();
    const withPicture = await waitForPagePicture(conversation);
    expect(post).toHaveBeenCalledTimes(1);
    expect(withPicture.name).toBe("with the picture");
});
