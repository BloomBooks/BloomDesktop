import { describe, it, expect, afterEach } from "vitest";
import { setPlayerUrlPrefixFromWindowLocationHref } from "bloom-player";
import {
    defaultWrongSoundUrl,
    preparePageForPlay,
    takePageOutOfPlayMode,
} from "./gamePlayMode";

// Play works with any tool open (BL-17392: with Talking Book open, Play asked Bloom for the book's
// right- and wrong-answer sounds at /bloom/audio/..., where they are not, because only the Game tool
// told bloom-player where the book is).

let page: HTMLElement | undefined;

function makeGamePageWithCorrectSound(soundFile: string): HTMLElement {
    document.body.innerHTML = "";
    const gamePage = document.createElement("div");
    gamePage.classList.add("bloom-page");
    gamePage.setAttribute("data-activity", "drag-letter-to-target");
    gamePage.setAttribute("data-correct-sound", soundFile);
    document.body.appendChild(gamePage);
    return gamePage;
}

/** The sounds that Play started loading on the page, by URL. */
function preloadedSoundUrls(gamePage: HTMLElement): string[] {
    return Array.from(
        gamePage.querySelectorAll<HTMLAudioElement>(
            "audio[data-preload-sound]",
        ),
    ).map((audio) => audio.dataset.preloadSound!);
}

describe("preparePageForPlay", () => {
    afterEach(() => {
        if (page) takePageOutOfPlayMode(page);
        page = undefined;
    });

    it("loads the page's sounds from its own book, whatever bloom-player was told before", () => {
        // As if the last thing to set it was some other frame, or nothing in this one.
        setPlayerUrlPrefixFromWindowLocationHref(
            "http://localhost:8089/bloom/somewhere-else/toolbox.html",
        );
        page = makeGamePageWithCorrectSound("tada #1.mp3");
        const href = page.ownerDocument.defaultView!.location.href;
        const bookFolderUrl = href.substring(0, href.lastIndexOf("/"));
        expect(
            preloadedSoundUrls(page),
            "test setup: nothing is loading before Play",
        ).toEqual([]);

        expect(preparePageForPlay(page)).toBe(true);

        expect(preloadedSoundUrls(page)).toEqual([
            bookFolderUrl + "/audio/" + encodeURIComponent("tada #1.mp3"),
            // The page names no wrong-answer sound, so Play uses the default one.
            defaultWrongSoundUrl,
        ]);
    });
});
