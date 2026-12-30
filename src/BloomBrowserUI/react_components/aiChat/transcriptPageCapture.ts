import { isPageFrameLoading } from "../../bookEdit/js/pageFrame";
import { postJsonAsync } from "../../utils/bloomApi";
import { getBloomPageElement } from "../../utils/shared";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";
import {
    type AiChatStatus,
    type IAiChatConversation,
    kWebSocketContext,
} from "./aiChatConversation";

// When the AI has changed the book, Bloom may only begin to load the page again after the round has ended. The page must stay
// the same one for this long before we take its picture.
const kPageStaysMs = 1000;

// In pixels. A larger page is shrunk to fit.
const kMaxPictureSide = 1200;

// How long after the end of a round saving a transcript still waits for its picture. Drawing a page can go on forever, for
// example when it has a video with nothing to play. Bloom also keeps a picture that comes later.
const kMaxWaitMs = 10000;

interface IPagePicture {
    messageId: string;
    pagePicture: string;
}

// Of the latest round. Undefined if there is no picture.
let latestPicture: Promise<IPagePicture | undefined> | undefined;

// How often the person has pressed Undo. After that, the page does not show what the round did.
let undoCount = 0;

// Each time that the AI finishes what the person asked for, take one picture of the page in the Edit tab, for a saved
// transcript. The AI does not get it.
export function useTranscriptPageCapture() {
    useSubscribeToWebSocketForObject<{ status: AiChatStatus }>(
        kWebSocketContext,
        "status",
        (data) => {
            if (data.status === "undoing") undoCount++;
        },
    );
    useSubscribeToWebSocketForObject<{ messageId: string }>(
        kWebSocketContext,
        "roundEnded",
        (data) => {
            latestPicture = Promise.race([
                recordPage(data.messageId).catch((error) => {
                    console.error(
                        "Could not take a picture of the page",
                        error,
                    );
                    return undefined;
                }),
                new Promise<undefined>((resolve) =>
                    setTimeout(resolve, kMaxWaitMs),
                ),
            ]);
        },
    );
}

// The conversation with the picture of a round that has only just ended, for a transcript that the person saves right then.
export async function addLatestPagePicture(
    conversation: IAiChatConversation,
): Promise<IAiChatConversation> {
    const picture = await latestPicture;
    return {
        ...conversation,
        messages: conversation.messages.map((message) =>
            message.id === picture?.messageId
                ? { ...message, pagePicture: picture.pagePicture }
                : message,
        ),
    };
}

async function recordPage(
    messageId: string,
): Promise<IPagePicture | undefined> {
    const undoCountBefore = undoCount;
    const page = await getPageThatStays();
    // Only the Edit tab has one.
    if (!page || undoCount !== undoCountBefore) return undefined;
    const { domToJpeg } = await import("modern-screenshot");
    const picture = await domToJpeg(page, {
        width: page.offsetWidth,
        height: page.offsetHeight,
        scale: Math.min(
            1,
            kMaxPictureSide / Math.max(page.offsetWidth, page.offsetHeight),
        ),
        style: { transform: "none", margin: "0" },
        quality: 0.85,
    });
    const response = await postJsonAsync("aiChat/recordTranscriptPage", {
        messageId,
        picture,
    });
    const pagePicture: string | null = response!.data.pagePicture;
    return pagePicture ? { messageId, pagePicture } : undefined;
}

// Null if there is none, or if the person goes to another page meanwhile, which has nothing to do with the round.
async function getPageThatStays(): Promise<HTMLElement | null> {
    let page: HTMLElement | null;
    let idAtEndOfRound: string | undefined;
    do {
        page = getBloomPageElement();
        if (!isPageFrameLoading()) idAtEndOfRound ??= page?.id;
        await new Promise((resolve) => setTimeout(resolve, kPageStaysMs));
    } while (page !== getBloomPageElement() || isPageFrameLoading());
    return idAtEndOfRound === undefined || page?.id === idAtEndOfRound
        ? page
        : null;
}
