import { isPageFrameLoading } from "../../bookEdit/js/pageFrame";
import { postJsonAsync } from "../../utils/bloomApi";
import { getBloomPageElement } from "../../utils/shared";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";
import { kWebSocketContext } from "./aiChatConversation";

// When the AI has changed the book, Bloom may only begin to load the page again after the round has ended. The page must stay
// the same one for this long before we take its picture.
const kPageStaysMs = 1000;

// In pixels. A larger page is shrunk to fit.
const kMaxPictureSide = 1200;

// Each time that the AI finishes what the person asked for, take one picture of the page in the Edit tab, for a saved
// transcript. The AI does not get it.
export function useTranscriptPageCapture() {
    useSubscribeToWebSocketForObject<{ messageId: string }>(
        kWebSocketContext,
        "roundEnded",
        (data) => {
            recordPage(data.messageId).catch((error) =>
                console.error("Could not take a picture of the page", error),
            );
        },
    );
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

async function getPageThatStays(): Promise<HTMLElement | null> {
    let page: HTMLElement | null;
    do {
        page = getBloomPageElement();
        await new Promise((resolve) => setTimeout(resolve, kPageStaysMs));
    } while (page !== getBloomPageElement() || isPageFrameLoading());
    return page;
}
