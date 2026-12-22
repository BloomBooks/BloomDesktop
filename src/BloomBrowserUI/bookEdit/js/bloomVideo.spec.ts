import { describe, expect, it } from "vitest";
import {
    handlePlayClick,
    removeTransientVideoTimestampParams,
    stripTransientVideoTimestampParam,
} from "./bloomVideo";

describe("bloomVideo transient video timestamp cleanup", () => {
    it("removes only the transient video timestamp param", () => {
        const cleaned = stripTransientVideoTimestampParam(
            "video.mp4?persist=true&bloomVideoTransientTimestamp=123#t=1,2",
        );

        expect(cleaned).toBe("video.mp4?persist=true#t=1,2");
    });

    it("leaves urls without the transient param unchanged", () => {
        const cleaned = stripTransientVideoTimestampParam(
            "video.mp4?persist=true#t=1,2",
        );

        expect(cleaned).toBe("video.mp4?persist=true#t=1,2");
    });

    it("cleans transient params from video sources in the page", () => {
        document.body.innerHTML =
            '<div><video src="movie.mp4?bloomVideoTransientTimestamp=7"></video><video><source src="clip.mp4?keep=1&bloomVideoTransientTimestamp=8#t=2,4"></source></video></div>';

        removeTransientVideoTimestampParams(document.body);

        const videos = Array.from(document.body.querySelectorAll("video"));
        expect(videos[0].getAttribute("src")).toBe("movie.mp4");
        expect(videos[1].querySelector("source")?.getAttribute("src")).toBe(
            "clip.mp4?keep=1#t=2,4",
        );
    });
});

describe("starting a video", () => {
    // jsdom plays no video, so each of these only remembers whether it was told to play.
    function makeTwoVideos(tabClass: string): HTMLVideoElement[] {
        const oneVideo =
            '<div class="bloom-videoContainer"><video></video></div>';
        document.body.innerHTML = `<div class="${tabClass}"><div class="bloom-page">${oneVideo}${oneVideo}</div></div>`;
        const videos = Array.from(document.body.querySelectorAll("video"));
        videos.forEach((video) => {
            let isPaused = true;
            Object.defineProperty(video, "paused", { get: () => isPaused });
            video.play = () => {
                isPaused = false;
                video.parentElement!.classList.add("playing");
                return Promise.resolve();
            };
            video.pause = () => {
                isPaused = true;
            };
        });
        return videos;
    }
    const clickPlay = (video: HTMLVideoElement) => {
        video.addEventListener("click", (e) => handlePlayClick(e), {
            once: true,
        });
        video.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    };

    it("in a game page's Play tab, stops the one that was playing", () => {
        const [first, second] = makeTwoVideos("drag-activity-play");
        clickPlay(first);
        expect(first.paused, "test setup: the first one plays").toBe(false);

        clickPlay(second);

        expect(second.paused).toBe(false);
        expect(first.paused).toBe(true);
        expect(first.parentElement!.classList.contains("playing")).toBe(false);
    });

    it("elsewhere, leaves the others playing", () => {
        const [first, second] = makeTwoVideos("");
        clickPlay(first);
        clickPlay(second);
        expect(first.paused).toBe(false);
        expect(second.paused).toBe(false);
    });
});
