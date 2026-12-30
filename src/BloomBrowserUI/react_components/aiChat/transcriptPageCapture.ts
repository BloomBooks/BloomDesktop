import { isPageFrameLoading } from "../../bookEdit/js/pageFrame";
import { getAsync, postJsonAsync } from "../../utils/bloomApi";
import { getBloomPageElement } from "../../utils/shared";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";
import {
    type IAiChatConversation,
    kWebSocketContext,
} from "./aiChatConversation";

// When the AI has changed the book, Bloom may only begin to load the page again after the round has ended. The page must stay
// the same one for this long before we take its picture.
const kPageStaysMs = 1000;

// In pixels. A larger page is shrunk to fit.
const kMaxPictureSide = 1200;

// How long saving a transcript waits for a picture. Drawing a page can go on forever, for example when it has a video with
// nothing to play.
const kMaxWaitMs = 5000;

let pendingPicture: Promise<void> | undefined;

// Each time that the AI finishes what the person asked for, take one picture of the page in the Edit tab, for a saved
// transcript. The AI does not get it.
export function useTranscriptPageCapture() {
    useSubscribeToWebSocketForObject<{ messageId: string }>(
        kWebSocketContext,
        "roundEnded",
        (data) => {
            const picture = recordPage(data.messageId)
                .catch((error) =>
                    console.error(
                        "Could not take a picture of the page",
                        error,
                    ),
                )
                .finally(() => {
                    if (pendingPicture === picture) pendingPicture = undefined;
                });
            pendingPicture = picture;
        },
    );
}

// The conversation with the picture of a round that has only just ended, for a transcript that the person saves right then.
export async function waitForPagePicture(
    conversation: IAiChatConversation,
): Promise<IAiChatConversation> {
    if (!pendingPicture) return conversation;
    await Promise.race([
        pendingPicture,
        new Promise((resolve) => setTimeout(resolve, kMaxWaitMs)),
    ]);
    return (await getAsync("aiChat/conversation")).data;
}

async function recordPage(messageId: string) {
    const page = await getPageThatStays();
    // Only the Edit tab has one.
    if (!page) return;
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
    await postJsonAsync("aiChat/recordTranscriptPage", {
        messageId,
        picture,
    });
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
