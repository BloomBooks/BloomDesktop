import { afterEach, describe, expect, test, vi } from "vitest";

// The drop listener that a scripted page sets in bloom-player's drag code, so that a test can drop.
const mocks = vi.hoisted(() => ({
    dropListener: undefined as
        | ((piece: HTMLElement, target: HTMLElement | undefined) => unknown)
        | undefined,
}));
vi.mock("bloom-player", async (importOriginal) => {
    const original = await importOriginal<typeof import("bloom-player")>();
    return {
        ...original,
        setReportPieceDropped: (
            listener: (
                piece: HTMLElement,
                target: HTMLElement | undefined,
            ) => unknown,
        ) => {
            mocks.dropListener = listener;
            original.setReportPieceDropped(listener as never);
        },
    };
});

import {
    blockPagePlay,
    findReasonToRefuse,
    GameHost,
    GameScriptModule,
    isDragAnswerRight,
    makeScriptedPagePlay,
    PlayingTask,
    ReasonToRefuse,
    readTaskRows,
    readTextOf,
    recordDomState,
    ScriptedPagePlay,
    TaskValues,
    WhatGameNeeds,
} from "./scriptedGamePlay";

// Playing a scripted game page in the Play tab (design.md §3 and §4), with small scripts made here.

let play: ScriptedPagePlay | undefined;
afterEach(() => {
    play?.stop();
    play = undefined;
    document.body.innerHTML = "";
});

function makePage(attributes: Record<string, string> = {}): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.classList.add("drag-activity-play");
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    for (const [name, value] of Object.entries(attributes)) {
        page.setAttribute(name, value);
    }
    for (const className of [
        "check-button",
        "try-again-button",
        "show-correct-button",
    ]) {
        const button = document.createElement("button");
        button.classList.add(className, "game-button");
        page.appendChild(button);
    }
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
    return page;
}

const needsCheck: WhatGameNeeds = {
    expectTaskValues: {},
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
};

// A script whose every task is recorded, and whose answer the test decides.
function makeScript(
    needs: WhatGameNeeds,
    makeTask: (
        page: HTMLElement,
        host: GameHost,
        values: TaskValues,
    ) => PlayingTask = () => ({}),
) {
    const started: TaskValues[] = [];
    let host: GameHost | undefined;
    const module: GameScriptModule = {
        declareWhatGameNeeds: () => needs,
        startGame: (page, h, values) => {
            started.push(values);
            host = h;
            return makeTask(page, h, values);
        },
    };
    return { module, started, host: () => host! };
}

function startPlay(page: HTMLElement, module: GameScriptModule) {
    const endPlay = vi.fn();
    const restore = recordDomState(page);
    play = new ScriptedPagePlay(
        page,
        module,
        module.declareWhatGameNeeds(),
        readTaskRows(page),
        restore,
        {
            endPlay,
            getButtonWords: () => ({ next: "Next", playAgain: "Play again" }),
        },
    );
    play.start();
    return { endPlay };
}

const click = (element: Element | null) =>
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
const button = (page: HTMLElement, className: string) =>
    page.querySelector<HTMLButtonElement>(`.${className}`)!;
const wrapperHas = (page: HTMLElement, className: string) =>
    page.parentElement!.classList.contains(className);
// Lets the handlers of promises that have already resolved (an answer that the script returned,
// a video's play) run. It waits for no time, only for the microtasks already queued and those
// that they queue.
const settle = async () => {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve();
    }
};

describe("the table of tasks", () => {
    test("rows run in order with their values, with Next between them", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { count: 3 } },
                { values: { count: 6 } },
            ]),
        });
        const script = makeScript(
            { ...needsCheck, expectTaskValues: { count: "number" } },
            () => ({ isPlayersAnswerRight: () => true }),
        );
        startPlay(page, script.module);
        expect(script.started).toEqual([{ count: 3 }]);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        click(page.querySelector(".game-next-button"));

        expect(script.started).toEqual([{ count: 3 }, { count: 6 }]);
    });

    test("a page with no table plays one task with no values", () => {
        const page = makePage();
        const script = makeScript(needsCheck);
        startPlay(page, script.module);

        expect(script.started).toEqual([{}]);
    });

    test("the page is put back between tasks", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{}, {}]),
        });
        const script = makeScript(needsCheck, (p) => {
            const added = document.createElement("div");
            added.className = "added-by-script";
            p.appendChild(added);
            return { isPlayersAnswerRight: () => true };
        });
        startPlay(page, script.module);
        expect(page.querySelectorAll(".added-by-script").length).toBe(1);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        click(page.querySelector(".game-next-button"));

        expect(page.querySelectorAll(".added-by-script").length).toBe(1);
    });
});

describe("refusing a page", () => {
    test("a row that lacks a declared value refuses the page", () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { count: 3 } },
                { values: {} },
            ]),
        });
        const reason = findReasonToRefuse(
            page,
            { ...needsCheck, expectTaskValues: { count: "number" } },
            readTaskRows(page),
        );
        expect(reason?.detail).toBe("2 (count)");
    });

    test("a page with Check whose script cannot play with one is refused, and so is the opposite", () => {
        const page = makePage();
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        page.setAttribute(
            "data-game-settings",
            JSON.stringify({ showCheckButton: true }),
        );
        expect(findReasonToRefuse(page, noCheck, [{}])).toBeDefined();

        page.setAttribute(
            "data-game-settings",
            JSON.stringify({ showCheckButton: false }),
        );
        expect(findReasonToRefuse(page, needsCheck, [{}])).toBeDefined();
        expect(findReasonToRefuse(page, noCheck, [{}])).toBeUndefined();
    });

    test("a script that does its own dragging refuses a page with a Draggable element", () => {
        const page = makePage();
        const needs = { ...needsCheck, doesOwnDragging: true };
        expect(findReasonToRefuse(page, needs, [{}])).toBeUndefined();

        const piece = document.createElement("div");
        piece.setAttribute("data-draggable-id", "x");
        page.appendChild(piece);
        expect(findReasonToRefuse(page, needs, [{}])).toBeDefined();
    });

    test("a value of the wrong kind refuses the page", () => {
        const page = makePage();
        const needs = {
            ...needsCheck,
            expectTaskValues: {
                count: "number",
                beds: "elementIds",
            } as WhatGameNeeds["expectTaskValues"],
        };
        const good = { values: { count: 6, beds: ["a", "b"] } };
        expect(findReasonToRefuse(page, needs, [good])).toBeUndefined();

        const textCount = findReasonToRefuse(page, needs, [
            good,
            { values: { count: "6", beds: ["a"] } },
        ]);
        expect(textCount?.id).toBe(
            "EditTab.Toolbox.DragActivity.RefuseWrongKindOfValue",
        );
        expect(textCount?.detail).toBe("2 (count: number)");

        expect(
            findReasonToRefuse(page, needs, [
                { values: { count: 6, beds: "a" } },
            ])?.id,
        ).toBe("EditTab.Toolbox.DragActivity.RefuseWrongKindOfValue");
    });

    test("an empty table of tasks cannot be read", () => {
        const page = makePage({ "data-game-tasks": "[]" });
        expect(() => readTaskRows(page)).toThrow();
    });

    test("a page whose settings are not valid is refused, and the script does not start", () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: "two" }),
        });
        const script = makeScript(needsCheck);
        const result = makeScriptedPagePlay(
            page,
            script.module,
            needsCheck,
            () => {},
            {
                endPlay: () => {},
                getButtonWords: () => ({ next: "Next", playAgain: "Play" }),
            },
        );
        expect(result).not.toBeInstanceOf(ScriptedPagePlay);
        expect((result as ReasonToRefuse).id).toBe(
            "EditTab.Toolbox.DragActivity.RefuseUnreadable",
        );
        expect((result as ReasonToRefuse).detail).toContain(
            "allowTriesPerTask",
        );
        expect(script.started).toEqual([]);
    });

    test("a page that has what the script needs gets a play, ready to start", () => {
        const page = makePage();
        const script = makeScript(needsCheck);
        const result = makeScriptedPagePlay(
            page,
            script.module,
            needsCheck,
            () => {},
            {
                endPlay: () => {},
                getButtonWords: () => ({ next: "Next", playAgain: "Play" }),
            },
        );
        expect(result).toBeInstanceOf(ScriptedPagePlay);
        expect(script.started).toEqual([]);
    });
});

describe("Check and the reports", () => {
    test("Check stays disabled until the script enables it", () => {
        const page = makePage();
        let checked = 0;
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => {
                checked++;
                return true;
            },
        }));
        startPlay(page, script.module);

        expect(button(page, "check-button").disabled).toBe(true);
        click(button(page, "check-button"));
        expect(checked).toBe(0);

        script.host().enableCheckButton(true);
        expect(button(page, "check-button").disabled).toBe(false);
        click(button(page, "check-button"));
        expect(checked).toBe(1);
    });

    test("with a limit of two tries, a wrong answer offers Try Again, and the second ends the page", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 2 }),
        });
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => false,
        }));
        startPlay(page, script.module);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        expect(wrapperHas(page, "drag-activity-wrong")).toBe(true);
        expect(wrapperHas(page, "game-page-finished")).toBe(false);

        click(button(page, "try-again-button"));
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        expect(wrapperHas(page, "game-page-finished")).toBe(true);
        expect(page.querySelector(".game-next-button")).not.toBeNull();
        expect(page.querySelector(".game-play-again-button")).not.toBeNull();
    });

    test("a row's allowTries replaces the page's limit", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 3 }),
            "data-game-tasks": JSON.stringify([{ allowTries: 1 }]),
        });
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => false,
        }));
        startPlay(page, script.module);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        expect(wrapperHas(page, "game-page-finished")).toBe(true);
    });

    test("the default Try Again starts the task again with the same values", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{ values: { count: 6 } }]),
        });
        const stops = vi.fn();
        const script = makeScript(
            { ...needsCheck, expectTaskValues: { count: "number" } },
            () => ({ isPlayersAnswerRight: () => false, stopGame: stops }),
        );
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        click(button(page, "try-again-button"));

        expect(stops).toHaveBeenCalledTimes(1);
        expect(script.started).toEqual([{ count: 6 }, { count: 6 }]);
        expect(button(page, "check-button").disabled).toBe(true);
    });

    test("Try Again that keeps the work calls removeWhatCheckShowed and leaves the page alone", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({
                tryAgainKeepsPlayersWork: true,
            }),
        });
        const removed = vi.fn();
        const script = makeScript(needsCheck, (p) => ({
            isPlayersAnswerRight: () => {
                p.setAttribute("data-player-work", "3 beans");
                return false;
            },
            removeWhatCheckShowed: removed,
        }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        click(button(page, "try-again-button"));

        expect(removed).toHaveBeenCalledTimes(1);
        expect(script.started.length).toBe(1);
        expect(page.getAttribute("data-player-work")).toBe("3 beans");
        expect(button(page, "check-button").disabled).toBe(false);
    });

    test("Try Again on a page that keeps the work is a fresh start for a script that cannot keep it", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({
                tryAgainKeepsPlayersWork: true,
            }),
        });
        const stops = vi.fn();
        const script = makeScript(needsCheck, (p) => ({
            isPlayersAnswerRight: () => {
                p.setAttribute("data-player-work", "puppy's bed");
                return false;
            },
            stopGame: stops,
        }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        click(button(page, "try-again-button"));

        expect(stops).toHaveBeenCalledTimes(1);
        expect(script.started.length).toBe(2);
        expect(page.hasAttribute("data-player-work")).toBe(false);
    });

    test("Try Again on a page that keeps the work leaves the pieces where they are after Bloom's own check", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({
                tryAgainKeepsPlayersWork: true,
            }),
        });
        const stops = vi.fn();
        // No isPlayersAnswerRight: Bloom checks the pieces. Its target wants two beans, and the page
        // has only one, so the answer is wrong.
        const target = document.createElement("div");
        target.setAttribute("data-target-of", "bean");
        target.setAttribute("data-target-count", "2");
        Object.defineProperty(target, "offsetWidth", { value: 100 });
        const piece = document.createElement("div");
        piece.setAttribute("data-draggable-id", "bean");
        page.append(target, piece);
        const script = makeScript(needsCheck, () => ({ stopGame: stops }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        expect(wrapperHas(page, "drag-activity-wrong")).toBe(true);
        piece.setAttribute("data-player-work", "moved");

        click(button(page, "try-again-button"));

        expect(stops).not.toHaveBeenCalled();
        expect(script.started.length).toBe(1);
        expect(piece.getAttribute("data-player-work")).toBe("moved");
    });

    test("a move reported wrong uses no try", () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 1 }),
        });
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);

        script.host().playerMovedWrong();
        script.host().playerMovedWrong();

        expect(wrapperHas(page, "game-page-finished")).toBe(false);
        expect(play!.movesWrong).toBe(2);
        script.host().playerAnsweredWrong();
        expect(wrapperHas(page, "game-page-finished")).toBe(true);

        // The page is finished, so a late report of a move counts for nothing.
        script.host().playerMovedWrong();
        script.host().playerMovedRight();
        expect(play!.movesWrong).toBe(2);
        expect(play!.movesRight).toBe(0);
    });

    test("a page without Check shows none, and the script's report finishes the answer", () => {
        const page = makePage();
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);

        expect(wrapperHas(page, "game-page-hides-check")).toBe(true);
        expect(wrapperHas(page, "game-page-judges-nothing")).toBe(false);
        script.host().playerAnsweredRight();
        expect(wrapperHas(page, "drag-activity-correct")).toBe(true);
        expect(play!.tasksRight).toBe(1);
    });

    test("a page whose script judges nothing shows no button and no result screen", () => {
        const page = makePage();
        const script = makeScript({
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: false,
            judgesAnswers: false,
        });
        startPlay(page, script.module);

        expect(wrapperHas(page, "game-page-judges-nothing")).toBe(true);
        script.host().playerAnsweredRight();
        expect(wrapperHas(page, "drag-activity-correct")).toBe(false);

        // Nor does the script's finishPage add Next and Play again.
        script.host().finishPage();
        expect(page.querySelector(".game-finished-buttons")).toBeNull();

        play!.stop();
        expect(wrapperHas(page, "game-page-judges-nothing")).toBe(false);
    });

    test("Next on the finished page ends play, and Play again starts from the first task", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { n: 1 } },
                { values: { n: 2 } },
            ]),
        });
        const script = makeScript(
            { ...needsCheck, expectTaskValues: { n: "number" } },
            () => ({ isPlayersAnswerRight: () => true }),
        );
        const { endPlay } = startPlay(page, script.module);
        for (let i = 0; i < 2; i++) {
            script.host().enableCheckButton(true);
            click(button(page, "check-button"));
            await settle();
            if (i === 0) click(page.querySelector(".game-next-button"));
        }
        expect(play!.tasksRight).toBe(2);

        click(page.querySelector(".game-play-again-button"));
        expect(script.started.map((v) => v.n)).toEqual([1, 2, 1]);
        expect(play!.tasksRight).toBe(0);

        for (let i = 0; i < 2; i++) {
            script.host().enableCheckButton(true);
            click(button(page, "check-button"));
            await settle();
            if (i === 0) click(page.querySelector(".game-next-button"));
        }
        click(page.querySelector(".game-next-button"));
        expect(endPlay).toHaveBeenCalledTimes(1);
    });
});

describe("Bloom's dragging on a scripted page", () => {
    test("pieceWasDropped hears each drop, and false sends the piece back", () => {
        const page = makePage();
        const heard: [HTMLElement, HTMLElement | undefined][] = [];
        const script = makeScript(needsCheck, () => ({
            pieceWasDropped: (piece, target) => {
                heard.push([piece, target]);
                return false;
            },
        }));
        startPlay(page, script.module);
        const piece = document.createElement("div");
        const target = document.createElement("div");

        const answer = mocks.dropListener!(piece, target);

        expect(heard).toEqual([[piece, target]]);
        expect(answer).toBe(false);
    });

    test("Bloom's own check is used when the script gives no isPlayersAnswerRight", async () => {
        const page = makePage();
        const script = makeScript(needsCheck);
        startPlay(page, script.module);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        // No piece has a target, so every piece is where it belongs.
        expect(wrapperHas(page, "drag-activity-correct")).toBe(true);
        expect(isDragAnswerRight(page)).toBe(true);
    });
});

describe("blockPagePlay", () => {
    test("the page's buttons and pieces hear nothing until play is unblocked", () => {
        const page = makePage();
        const check = button(page, "check-button");
        const piece = document.createElement("div");
        page.appendChild(piece);
        const heard: string[] = [];
        check.addEventListener("click", () => heard.push("check"));
        piece.addEventListener("pointerdown", () => heard.push("drag"), {
            capture: true,
        });

        const unblock = blockPagePlay(page);
        click(check);
        piece.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(heard).toEqual([]);

        unblock();
        click(check);
        piece.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(heard).toEqual(["check", "drag"]);
    });
});

describe("videos", () => {
    test("each task plays the page's videos from their beginning", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{}, {}]),
        });
        const video = document.createElement("video");
        page.appendChild(video);
        const played: number[] = [];
        video.pause = () => {};
        video.play = () => {
            played.push(video.currentTime);
            return Promise.resolve();
        };
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => true,
        }));
        startPlay(page, script.module);
        await settle();
        expect(played).toEqual([0]);

        video.currentTime = 5;
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        click(button(page, "game-next-button"));
        await settle();

        expect(played).toEqual([0, 0]);
    });

    test("a trimmed video starts at its clip's start, and a result video waits for its answer", async () => {
        const page = makePage();
        const makeVideo = (parent: HTMLElement, src: string) => {
            const video = document.createElement("video");
            const source = document.createElement("source");
            source.setAttribute("src", src);
            video.appendChild(source);
            parent.appendChild(video);
            return video;
        };
        const instruction = makeVideo(page, "video/abc.mp4#t=4.5,10");
        const wrongItem = document.createElement("div");
        wrongItem.classList.add("drag-item-wrong");
        page.appendChild(wrongItem);
        const hint = makeVideo(wrongItem, "video/def.mp4");
        const played: string[] = [];
        for (const [name, video] of [
            ["instruction", instruction],
            ["hint", hint],
        ] as const) {
            video.pause = () => {};
            video.play = () => {
                played.push(`${name} at ${video.currentTime}`);
                return Promise.resolve();
            };
        }
        startPlay(page, makeScript(needsCheck).module);
        await settle();

        expect(played).toEqual(["instruction at 4.5"]);
    });
});

describe("readTextOf", () => {
    test("returns the text of the language that the page shows", () => {
        const box = document.createElement("div");
        box.innerHTML = `<div class="bloom-editable" lang="fr">chat</div>
            <div class="bloom-editable bloom-visibility-code-on" lang="en"> cat </div>`;

        expect(readTextOf(box)).toBe("cat");
    });
});

describe("recordDomState", () => {
    test("puts back attributes, text and children", () => {
        const root = document.createElement("div");
        root.innerHTML = `<p class="a">one</p><p>two</p>`;
        const restore = recordDomState(root);
        const first = root.firstElementChild!;
        first.setAttribute("class", "b");
        first.firstChild!.nodeValue = "changed";
        root.appendChild(document.createElement("span"));
        root.lastElementChild!.previousElementSibling!.remove();

        restore();

        expect(root.innerHTML).toBe(`<p class="a">one</p><p>two</p>`);
        expect(root.firstElementChild).toBe(first);
    });
});

describe("reports that come too late", () => {
    test("an answer that the script works out after play ended changes nothing", async () => {
        const page = makePage();
        let answer: (isRight: boolean) => void = () => {};
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () =>
                new Promise<boolean>((resolve) => (answer = resolve)),
        }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));

        play!.stop();
        play = undefined;
        answer(true);
        await settle();

        expect(wrapperHas(page, "drag-activity-correct")).toBe(false);
        expect(page.querySelector(".game-finished-buttons")).toBeNull();
    });

    test("a report from the host after play ended changes nothing", () => {
        const page = makePage();
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);
        const host = script.host();

        play!.stop();
        play = undefined;
        host.playerAnsweredRight();
        host.finishPage();

        expect(wrapperHas(page, "drag-activity-correct")).toBe(false);
        expect(page.querySelector(".game-finished-buttons")).toBeNull();
    });

    test("a report from a task that Try Again replaced does not count for the new one", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 2 }),
        });
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);
        const firstHost = script.host();
        firstHost.playerAnsweredWrong();
        click(button(page, "try-again-button"));
        expect(script.host(), "test setup: a new task").not.toBe(firstHost);

        firstHost.playerAnsweredWrong();

        expect(wrapperHas(page, "drag-activity-wrong")).toBe(false);
        expect(wrapperHas(page, "game-page-finished")).toBe(false);
    });
});

describe("a page that shows no result screens", () => {
    test("goes on playing after a wrong answer with tries left", () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ showResultScreens: false }),
        });
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);

        script.host().playerAnsweredWrong();
        expect(wrapperHas(page, "drag-activity-wrong")).toBe(false);

        script.host().playerAnsweredRight();
        expect(play!.tasksRight).toBe(1);
    });
});
