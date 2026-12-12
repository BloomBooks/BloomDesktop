import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    // The attributes of the page's main div, by name.
    pageAttributes: {} as Record<string, string | undefined>,
    // How many narration players were made, and how many of them were told to listen.
    narrationPlayersMade: 0,
    listens: 0,
    stops: 0,
}));

vi.mock("../talkingBook/audioRecording", () => ({
    // Stands in for the Talking Book tool's player, which needs Bloom's audio API.
    default: class {
        constructor() {
            mocks.narrationPlayersMade++;
        }
        /** Does nothing: there is no #player to set up. */
        public setupForListen() {}
        /** Notes that the page's recordings were told to play. */
        public listenAsync() {
            mocks.listens++;
            return Promise.resolve();
        }
        /** Notes that the recordings were told to stop. */
        public stopListen() {
            mocks.stops++;
        }
    },
}));

vi.mock("../toolboxToolReactAdaptor", () => ({
    // The file's tool adaptor extends it, so it must stay a class.
    default: class {
        /** Reads the page's attributes from the test's own list. */
        public static getBloomPageAttrDecoded(name: string) {
            return mocks.pageAttributes[name];
        }
    },
}));

vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/shared")>()),
    getPageIFrame: () => ({ src: "http://localhost/book/page.htm" }),
}));

import { MusicToolControls } from "./musicToolControls";

// An audio element whose play() and pause() only note that they were called (jsdom plays nothing).
function makePlayer(id: string): HTMLMediaElement & {
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
} {
    const player = document.createElement("audio");
    player.id = id;
    document.body.appendChild(player);
    const fake = player as HTMLMediaElement & {
        play: ReturnType<typeof vi.fn>;
        pause: ReturnType<typeof vi.fn>;
    };
    fake.play = vi.fn();
    fake.pause = vi.fn();
    return fake;
}

beforeEach(() => {
    document.body.innerHTML = "";
    mocks.pageAttributes = { "data-backgroundaudio": "page song.mp3" };
    mocks.narrationPlayersMade = 0;
    mocks.listens = 0;
    mocks.stops = 0;
});

// The Motion tool's Preview plays the music this way, beside its own narration player, so a
// second narration player here would read the recordings twice (BL-17319).
describe("MusicToolControls.playPageMusic", () => {
    it("plays the page's music, and no recordings", () => {
        const player = makePlayer("pzMusicPlayer");

        MusicToolControls.playPageMusic(player);

        expect(player.play).toHaveBeenCalledTimes(1);
        expect(player.getAttribute("src")).toMatch(
            /^http:\/\/localhost\/book\/audio\/page%20song\.mp3\?nocache=/,
        );
        expect(mocks.narrationPlayersMade).toBe(0);
        expect(mocks.listens).toBe(0);
    });

    it("does nothing when the page starts no music of its own", () => {
        mocks.pageAttributes = {};
        const player = makePlayer("pzMusicPlayer");

        MusicToolControls.playPageMusic(player);

        expect(player.play).not.toHaveBeenCalled();
        expect(player.getAttribute("src")).toBeNull();
    });
});

describe("the Music tool's Play button", () => {
    // A Music tool that is not mounted: setState merges at once, as React would later.
    function makeControls(): MusicToolControls {
        const controls = new MusicToolControls({});
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const loose = controls as any;
        loose.setState = (newState: object) => {
            loose.state = { ...loose.state, ...newState };
        };
        return controls;
    }

    function clickPlay(controls: MusicToolControls) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (controls as any).previewMusic();
    }

    it("plays the music and reads the page's recordings along with it", () => {
        const player = makePlayer("musicPlayer");
        const controls = makeControls();

        clickPlay(controls);

        expect(player.play).toHaveBeenCalledTimes(1);
        expect(mocks.narrationPlayersMade).toBe(1);
        expect(mocks.listens).toBe(1);
        expect(controls.state.playing).toBe(true);
    });

    it("stops both the music and the recordings on a second click", () => {
        const player = makePlayer("musicPlayer");
        const controls = makeControls();
        clickPlay(controls);
        expect(controls.state.playing, "test setup problem").toBe(true);

        clickPlay(controls);

        expect(player.pause).toHaveBeenCalled();
        expect(mocks.stops).toBe(1);
        expect(controls.state.playing).toBe(false);
        expect(player.play).toHaveBeenCalledTimes(1);
    });
});
