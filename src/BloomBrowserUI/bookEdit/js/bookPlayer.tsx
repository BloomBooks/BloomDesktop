import { css } from "@emotion/react";
import * as React from "react";
import { postString } from "../../utils/bloomApi";
import { makeListeners } from "../../utils/listeners";
import {
    IAbovePageControlsState,
    useAbovePageControlsState,
} from "./AbovePageControls";

// Play, for a page that belongs with other pages: a game with a script, or a page with buttons that lead to
// other pages, such as a menu. bloom-player covers the page being edited, and plays the whole book from the
// book's folder, starting at that page. So the reader's way from page to page can be tried without publishing.
//
// All of this belongs to the workspace. Bloom saves the page before it plays, and that loads the page
// again, so nothing in the page's frame could hold the player.

interface IPlaying {
    // The page on which the author chose Play. It is still the page being edited, whatever page the player shows.
    pageId: string;
    // undefined until Bloom has saved the page.
    bookUrl?: string;
}

let playing: IPlaying | undefined;
const listeners = makeListeners();

function setPlaying(value: IPlaying | undefined): void {
    playing = value;
    listeners.notify();
}

/** True from when the author chooses Play until the player is closed. */
export function isPlayingBook(): boolean {
    return !!playing;
}

export function useIsPlayingBook(): boolean {
    return React.useSyncExternalStore(listeners.listen, isPlayingBook);
}

/** Save the page being edited, which has this id, and play the book from there. */
export function playBookFromPage(pageId: string): void {
    if (playing) return;
    const thisPlay: IPlaying = { pageId };
    setPlaying(thisPlay);
    void postString("editView/saveAndGetBookUrl", pageId).then((result) => {
        // The author may have closed the player already.
        if (playing !== thisPlay) return;
        // There is no result when Bloom could not save the page, which it has then reported.
        setPlaying(result ? { pageId, bookUrl: result.data } : undefined);
    });
}

export function stopPlayingBook(): void {
    if (playing) setPlaying(undefined);
}

/** The page frame is about to load this page. The player stays when it is the same page, just saved. */
export function stopPlayingBookUnlessFrom(pageId: string | undefined): void {
    if (playing && playing.pageId !== pageId) stopPlayingBook();
}

/**
 * Where the player goes in the pane: on the page, as far as that is in view. A page that is wider than the pane
 * has an edge outside it, which gives a gap below 0. The author cannot scroll the player, so it stays
 * inside, and makes the page small enough to show all of it.
 */
export function getPlaceOfPlayer(
    controls: Pick<
        IAbovePageControlsState,
        "pageLeftGap" | "pageRightGap" | "pageTop" | "pageHeight"
    >,
): { left: number; right: number; top: number; height: number } {
    return {
        left: Math.max(controls.pageLeftGap ?? 0, 0),
        right: Math.max(controls.pageRightGap ?? 0, 0),
        top: Math.max(controls.pageTop ?? 0, 0),
        height: controls.pageHeight ?? 0,
    };
}

/** The player, in the place of the page. Its parent must cover the page frame exactly. */
export const BookPlayer: React.FunctionComponent = () => {
    const current = React.useSyncExternalStore(listeners.listen, () => playing);
    const controls = useAbovePageControlsState();
    // Saving the page loads it again, and until that is done nobody knows where the page is.
    const place = React.useRef({ left: 0, right: 0, top: 0, height: 0 });
    if (controls.pageLeftGap !== undefined) {
        place.current = getPlaceOfPlayer(controls);
    }
    if (!current?.bookUrl) return null;
    const url =
        "/bloom/bloom-player/dist/bloomplayer.htm?centerVertically=true&url=" +
        encodeURIComponent(`${current.bookUrl}#${current.pageId}`) +
        "&initiallyShowAppBar=false&allowToggleAppBar=false" +
        "&independent=false&host=bloomdesktop&roundPageWidthToNearestK=2&roundMarginToNearestK=2";
    const { left, right, top, height } = place.current;
    return (
        <iframe
            title="player"
            data-testid="book-player"
            src={url}
            css={css`
                position: absolute;
                background-color: white;
            `}
            style={{
                left,
                top,
                width: `calc(100% - ${left + right}px)`,
                height: `min(${height}px, calc(100% - ${top}px))`,
            }}
        />
    );
};
