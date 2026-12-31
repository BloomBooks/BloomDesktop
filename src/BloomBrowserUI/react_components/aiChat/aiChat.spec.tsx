import * as React from "react";
import { act } from "react";
import * as ReactDOM from "react-dom/client";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    MockInstance,
    vi,
} from "vitest";

import * as bloomApi from "../../utils/bloomApi";
import * as webSockets from "../../utils/WebSocketManager";
import * as featureStatus from "../featureStatus";
import * as l10nHooks from "../l10nHooks";
import {
    IOnlineService,
    IServiceKeyCheck,
} from "../onlineServices/ServiceKeyForm";
import { announceSettingsClosed } from "../onlineServices/useConnectService";
import * as workspaceFrames from "../../bookEdit/js/workspaceFrames";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { AiChatComposer, SelectedBook } from "./AiChatComposer";
import { kAiChatExampleGroups } from "./aiChatExampleGroups";
import { describeAge } from "./AiChatList";
import { AiChatMessages } from "./AiChatMessages";
import { AiChatModelChooser } from "./AiChatModelChooser";
import { AiChatSettings } from "./AiChatSettings";
import * as aiChatOpen from "./aiChatOpen";
import { setAiChatOpen } from "./aiChatOpen";
import { AiChatSidebar } from "./AiChatSidebar";
import { SideTabs } from "../sideTabs/SideTabs";
import { AiChatUsage } from "./AiChatUsage";
import { OpenRouterCreditInChat } from "./OpenRouterCredit";
import {
    AiAssistantId,
    AiChatStatus,
    IAiAssistantInfo,
    IAiChatMessage,
    IAiCredit,
    IAiHow,
    IAiModels,
    IAiReadiness,
    IAiSetup,
    IPreviousChat,
    IUnsent,
    describeChecked,
    readChecked,
    splitIntoParts,
    useAiChatConversation,
} from "./aiChatConversation";

const kReady: IAiReadiness = {
    hasHelperPrograms: true,
    hasAi: true,
    isSetUp: true,
    downloadSize: "37 MB",
};

let root: ReactDOM.Root | undefined;

function show(element: React.ReactElement): HTMLElement {
    root = ReactDOM.createRoot(getTestRoot());
    act(() => root!.render(element));
    return getTestRoot();
}

afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    removeTestRoot();
    setAiChatOpen(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

// Returns what gets called when something opens the settings of the collection.
function catchOpeningOfSettings() {
    const openSettings = vi.fn();
    vi.spyOn(workspaceFrames, "getWorkspaceBundleExports").mockReturnValue({
        showCollectionSettingsDialog: openSettings,
    } as never);
    return openSettings;
}

// The person closes the settings, in which OpenRouter accepted a key if there is a check.
const closeSettings = (check?: IServiceKeyCheck | "removed") => {
    let changes = {};
    if (check)
        changes = { OpenRouter: check === "removed" ? undefined : check };
    return act(async () => announceSettingsClosed(changes));
};

describe("splitIntoParts", () => {
    it("shows a path on a line of its own, between the words around it", () => {
        expect(
            splitIntoParts("Here it is:\n\nC:\\work\\page 1.png\n\nDone."),
        ).toEqual([
            { kind: "words", text: "Here it is:" },
            { kind: "picture", path: "C:\\work\\page 1.png" },
            { kind: "words", text: "Done." },
        ]);
    });

    it.each([
        "`C:\\work\\a.html`",
        "[the page](C:/work/a.html)",
        "- file:///C:/work/a.html",
    ])("sees a web page through the decoration of %s", (line) => {
        const parts = splitIntoParts(line);
        expect(parts.length).toBe(1);
        expect(parts[0].kind).toBe("webPage");
    });

    it.each([
        ["file:///C:/my%20work/a%231.png", "C:/my work/a#1.png"],
        ["file:///C:/work/100% sure.png", "C:/work/100% sure.png"],
        ["C:/work/a%20b.png", "C:/work/a%20b.png"],
    ])("gives the path of the file for %s", (line, path) => {
        expect(splitIntoParts(line)).toEqual([{ kind: "picture", path }]);
    });

    it("leaves a path inside a sentence alone", () => {
        const text = "I saved C:\\work\\a.png for you";
        expect(splitIntoParts(text)).toEqual([{ kind: "words", text }]);
    });

    it.each([
        [
            "pictures",
            "- ![Sky](<C:/my work/sky (1).png>)\n- ![Red sunset](file:///C:/my%20work/sunset.png)",
            [
                { name: "Sky", path: "C:/my work/sky (1).png" },
                { name: "Red sunset", path: "C:/my work/sunset.png" },
            ],
        ],
        [
            "words",
            "\n* **Quiz** & more\n\n* Drag `game`\n",
            [{ name: "Quiz & more" }, { name: "Drag game" }],
        ],
        [
            "a numbered list",
            "1. Quiz\r\n2. Drag game",
            [{ name: "Quiz" }, { name: "Drag game" }],
        ],
    ])("reads choices that are %s", (_, list, choices) => {
        expect(splitIntoParts(`Which?\n<!--choose-->\n${list}`)).toEqual([
            { kind: "words", text: "Which?" },
            { kind: "choices", choices },
        ]);
    });

    it("keeps what comes after the choices", () => {
        expect(splitIntoParts("<!-- Choose -->\n- A\n- B\n\nOr type.")).toEqual(
            [
                { kind: "choices", choices: [{ name: "A" }, { name: "B" }] },
                { kind: "words", text: "Or type." },
            ],
        );
    });

    it.each([
        ["one item", "- Quiz"],
        ["no list", "Quiz or drag game"],
        ["a list in a list", "- Quiz\n  - hard\n- Drag game"],
        ["two items with the same name", "- Quiz\n- Quiz"],
        ["a picture from elsewhere", "- ![A](https://example.com/a.png)\n- B"],
    ])("shows %s after the line for choices as it is", (_, list) => {
        expect(splitIntoParts(`Which?\n<!--choose-->\n${list}`)).toEqual([
            { kind: "words", text: `Which?\n\n${list}` },
        ]);
    });

    it("reads check boxes: the name in bold, or else the whole item, and the explanation after it", () => {
        const items = [
            "**Bigger *text***: It is `small`.",
            "__Less red:__ Too much",
            "[ ] **Gray**",
            "Quiz & **more**",
        ];
        expect(
            splitIntoParts(
                `Which?\n\`<!-- Check -->\`\n${items.map((i) => `- ${i}\n`).join("")}\nOr type.`,
            ),
        ).toEqual([
            { kind: "words", text: "Which?" },
            {
                kind: "checkBoxes",
                items: [
                    {
                        name: "Bigger text",
                        text: items[0],
                        explanation: "It is small.",
                    },
                    {
                        name: "Less red",
                        text: items[1],
                        explanation: "Too much",
                    },
                    { name: "Gray", text: "**Gray**", explanation: "" },
                    { name: "Quiz & more", text: items[3], explanation: "" },
                ],
            },
            { kind: "words", text: "Or type." },
        ]);
    });

    it("reads a check box that is alone", () => {
        expect(splitIntoParts("<!--check-->\n- A")).toEqual([
            {
                kind: "checkBoxes",
                items: [{ name: "A", text: "A", explanation: "" }],
            },
        ]);
    });

    it.each([
        ["no list", "Quiz or drag game"],
        ["nothing", ""],
        ["a list in a list", "- Quiz\n  - hard\n- Drag game"],
        ["two items with the same name", "- **Quiz**: a\n- **Quiz**: b"],
    ])("shows %s after the line for check boxes as it is", (_, list) => {
        expect(splitIntoParts(`Which?\n<!--check-->\n${list}`)).toEqual([
            { kind: "words", text: `Which?\n\n${list}`.trim() },
        ]);
    });

    it("keeps the words of a second list to click", () => {
        expect(
            splitIntoParts(
                "<!--check-->\n- A\n- B\n\nAnd?\n<!--choose-->\n- C\n- D",
            ).at(-1),
        ).toEqual({ kind: "words", text: "And?\n\n- C\n- D" });
    });

    it("ends a list to click where another begins", () => {
        const [first, second] = splitIntoParts(
            "<!--check-->\n- A\n- B\n\n<!--choose-->\n- C\n- D",
        );
        expect(first).toMatchObject({
            kind: "checkBoxes",
            items: [{ name: "A" }, { name: "B" }],
        });
        expect(second).toEqual({ kind: "words", text: "- C\n- D" });
    });

    it.each([
        [["Words"]],
        [["Words; and the dialect"]],
        [["Words", "Words; and the dialect"]],
        [["Words; and the dialect", "Colors"]],
        [["Words", "Words; and the dialect", "Colors"]],
    ])("reads back that %j were checked", (names) => {
        const items = ["Words", "Words; and the dialect", "Colors"].map(
            (name) => ({ name, text: name, explanation: "" }),
        );
        expect(readChecked(items, describeChecked(names))).toEqual(names);
    });

    it.each([
        ["on a line of its own", "Connect it:\n\n<!--connect:OpenRouter-->"],
        ["as code, with spaces", "Connect it:\n`<!-- Connect: OpenRouter -->`"],
        ["at the end of a line", "Connect it: <!--connect:OpenRouter-->"],
    ])("reads the line to connect a service %s", (_, text) => {
        expect(splitIntoParts(text)).toEqual([
            { kind: "words", text: "Connect it:" },
            { kind: "connect", service: "OpenRouter" },
        ]);
    });

    it("reads the lines to correct a book, to upload one and to return", () => {
        const address = "https://bloomlibrary.org/book/o6ey7DCHpP";
        expect(splitIntoParts(`I get it.\n<!--correct:${address}-->`)).toEqual([
            { kind: "words", text: "I get it." },
            { kind: "correct", address },
        ]);
        // An AI may mark the line as code.
        expect(
            splitIntoParts("Here.\n`<!-- upload: C:\\My books\\A -- B -->`"),
        ).toEqual([
            { kind: "words", text: "Here." },
            { kind: "upload", folder: "C:\\My books\\A -- B" },
        ]);
        expect(splitIntoParts("Done.\n<!--return-->")).toEqual([
            { kind: "words", text: "Done." },
            { kind: "return" },
        ]);
    });

    it.each([
        ["<!--connect:OpenRouter-->", "<!--co"],
        ["<!--correct:https://bloomlibrary.org/book/o6ey7DCHpP-->", "<!--co"],
        ["<!--upload:C:/My books/The cat-->", "<!--u"],
        ["<!--return-->", "<!--r"],
    ])("shows nothing of the line %s while it arrives", (line, start) => {
        const text = "Connect it:\n" + line;
        // C# hides what comes before that.
        const first = text.indexOf(start) + start.length;
        for (let end = first; end <= text.length; end++)
            expect(splitIntoParts(text.substring(0, end), true)).toEqual([
                { kind: "words", text: "Connect it:" },
            ]);
    });

    it("shows a list of pictures without names as pictures", () => {
        expect(
            splitIntoParts(
                "<!--choose-->\n- ![](<C:/a.png>)\n- ![](<C:/b.png>)",
            ),
        ).toEqual([
            { kind: "picture", path: "C:/a.png" },
            { kind: "picture", path: "C:/b.png" },
        ]);
    });
});

it("getBloomLocalFileUrl encodes what a URL cannot hold", () => {
    expect(bloomApi.getBloomLocalFileUrl("C:\\my work\\a#1.png")).toBe(
        "/bloom/C%3A/my%20work/a%231.png",
    );
});

describe("AiChatMessages", () => {
    const message = (
        id: string,
        kind: IAiChatMessage["kind"],
        more?: Partial<IAiChatMessage>,
    ): IAiChatMessage => ({ id, kind, text: id, images: [], ...more });

    const makeMessages = (
        messages: IAiChatMessage[],
        assistant: AiAssistantId = "claude",
        status: AiChatStatus = "idle",
        activity?: { words: string },
    ) => (
        <AiChatMessages
            conversation={{
                activity,
                assistant,
                readiness: kReady,
                account: "",
                status,
                messages,
                usage: [],
                models: { assistant, models: [], model: "", thinking: "" },
                inTeamCollection: false,
            }}
        />
    );
    const showMessages = (...args: Parameters<typeof makeMessages>) =>
        show(makeMessages(...args));

    beforeEach(() => {
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
    });

    it.each<[AiChatStatus, IAiChatMessage[], boolean]>([
        ["off", [], false],
        ["starting", [], false],
        ["idle", [], false],
        // The person did not wait for the AI's program.
        ["starting", [message("a", "person")], true],
        ["working", [message("a", "person")], true],
    ])(
        "greets the person while the AI is %s with %o, and shows that it is at work: %s",
        (status, messages, isAtWork) => {
            const page = showMessages(messages, "claude", status);
            expect(
                page.querySelector('[data-testid="ai-chat-greeting"]'),
            ).not.toBeNull();
            expect(!!page.querySelector('[role="status"]')).toBe(isAtWork);
        },
    );

    describe("when the AI is silent for long", () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });
        afterEach(() => {
            vi.useRealTimers();
        });
        const wait = (seconds: number) =>
            act(() => vi.advanceTimersByTime(seconds * 1000));
        const update = (
            messages: IAiChatMessage[],
            activity?: { words: string },
        ) =>
            act(() =>
                root!.render(
                    makeMessages(messages, "claude", "working", activity),
                ),
            );
        const getWords = (page: HTMLElement) =>
            page.querySelector('[data-testid="ai-chat-what-it-does"]')
                ?.textContent;
        const request = message("a", "person");

        it("says that it still works, and for how many minutes", () => {
            const page = showMessages([request], "claude", "working");
            wait(19);
            expect(getWords(page)).toBe("");
            wait(1);
            expect(getWords(page)).toBe("Still working");
            wait(39);
            expect(getWords(page)).toBe("Still working");
            wait(1);
            expect(getWords(page)).toBe("Still working, 1 minute");
            wait(60);
            expect(getWords(page)).toBe("Still working, 2 minutes");
        });

        it("counts again from the latest words of the AI", () => {
            const page = showMessages([request], "claude", "working");
            for (const text of ["I'm", "I'm reading"]) {
                wait(30);
                expect(getWords(page)).toBe("Still working");
                update([request, message("b", "assistant", { text })]);
                expect(getWords(page)).toBe("");
                wait(19);
                expect(getWords(page)).toBe("");
            }
        });

        it("shows what the AI does for a short time, and for how long it has been silent, hidden from screen readers", () => {
            const messages = [request];
            const page = showMessages(messages, "claude", "working");
            update(messages, { words: "Looking at pictures" });
            expect(getWords(page)).toBe("Looking at pictures");
            wait(19);
            expect(getWords(page)).toBe("Looking at pictures");
            wait(1);
            expect(getWords(page)).toBe("Still working");
            wait(40);
            // The same again.
            update(messages, { words: "Looking at pictures" });
            expect(getWords(page)).toBe("Looking at pictures · 1 minute");
            wait(20);
            expect(getWords(page)).toBe("Still working, 1 minute");
            expect(
                page
                    .querySelector('[data-testid="ai-chat-what-it-does"]')
                    ?.getAttribute("aria-hidden"),
            ).toBe("true");
        });

        it("says nothing while it waits for the person's permission, and counts from the answer", () => {
            const page = showMessages([request], "claude", "working");
            wait(30);
            expect(getWords(page)).toBe("Still working");
            update([request, message("b", "permission", { answer: "asking" })]);
            wait(90);
            expect(getWords(page)).toBeUndefined();
            update([
                request,
                message("b", "permission", { answer: "allowed" }),
            ]);
            wait(19);
            expect(getWords(page)).toBe("");
            wait(1);
            expect(getWords(page)).toBe("Still working");
        });
    });

    it("makes links of addresses that an AI writes as code, and of those in other messages", () => {
        const post = vi
            .spyOn(bloomApi, "postString")
            .mockImplementation(() => undefined as never);
        const page = showMessages([
            message("a", "person", {
                text: "Fix https://example.com/a, not file:///C:/work/a.exe.",
            }),
            message("b", "note", { text: "See www.example.com" }),
            message("c", "problem", { text: "Look at https://example.com/c." }),
            message("d", "assistant", {
                text: "It is `https://example.com/d?x=1&y=2`, not `a.exe`.",
            }),
        ]);
        const links = Array.from(page.querySelectorAll("a"));
        expect(links.map((a) => a.getAttribute("href"))).toEqual([
            "https://example.com/a",
            "http://www.example.com",
            "https://example.com/c",
            "https://example.com/d?x=1&y=2",
        ]);
        expect(page.textContent).toContain(
            "Fix https://example.com/a, not file:///C:/work/a.exe.",
        );
        act(() => links[0].click());
        expect(post.mock.calls).toEqual([["link", "https://example.com/a"]]);
    });

    it("makes links only of web pages and email addresses in what an AI says", () => {
        const post = vi
            .spyOn(bloomApi, "postString")
            .mockImplementation(() => undefined as never);
        const page = showMessages([
            message("a", "assistant", {
                text: [
                    "See [this](https://example.com/a), www.example.com, <mailto:a@example.com>",
                    "or [this](C:/Windows/System32/calc.exe), [this](<C:\\work\\a.bat>), <C:/work/a.lnk>,",
                    "[this](file:///C:/work/a.cmd), [this](\\\\server\\share\\a.exe), [this](//server/share/a.exe),",
                    "[this](ms-settings:display), [this](a.exe), [this][1] and ![this](C:/work/a.exe).",
                    "",
                    "[1]: C:/work/b.exe",
                ].join("\n"),
            }),
        ]);
        const links = Array.from(page.querySelectorAll("a"));
        expect(links.map((a) => a.getAttribute("href"))).toEqual([
            "https://example.com/a",
            "http://www.example.com",
            "mailto:a@example.com",
        ]);
        expect(page.querySelectorAll("img[src*='exe']").length).toBe(0);
        act(() => links[0].click());
        expect(post.mock.calls).toEqual([["link", "https://example.com/a"]]);
    });

    describe("how the AI did it", () => {
        const step = (
            label: string,
            more?: Partial<IAiHow["steps"][number]>,
        ) => ({ label, skills: [], ...more });
        const how = (more: Partial<IAiHow>): Partial<IAiChatMessage> => ({
            how: { steps: [], madePictures: [], ...more },
        });
        const totals = {
            seconds: 48,
            ai: "Claude Code",
            model: "Opus 5.6",
            thinking: "xhigh",
            tokensIn: 34000,
            tokensOut: 4300,
            spent: 0,
        };
        const find = (page: HTMLElement, id: string) =>
            Array.from(
                page.querySelectorAll<HTMLElement>(
                    `[data-testid="ai-chat-how${id}"]`,
                ),
            );
        // Opens the only one there is, and returns what it shows.
        const open = (page: HTMLElement) => {
            const buttons = find(page, "");
            expect(buttons.length).toBe(1);
            act(() => buttons[0].click());
            return find(page, "-details")[0].textContent;
        };

        it("has a button only where there is something to tell", () => {
            const page = showMessages([
                message("a", "person"),
                message("of an older chat", "assistant"),
                message("b", "assistant", how({ seconds: 3 })),
                message("c", "assistant", how({ steps: [step("Look")] })),
                message("d", "assistant", how({ totals })),
                message("e", "assistant", {
                    ...how({ totals }),
                    text: "Look:\nC:/a.png\nNice?",
                }),
                message("f", "assistant", {
                    ...how({ totals }),
                    text: "C:/a.png",
                }),
            ]);
            expect(
                find(page, "").map((b) =>
                    b.parentElement!.textContent!.replace("\n", ""),
                ),
            ).toEqual(["c", "d", "Nice?", ""]);
        });

        it("opens and closes", () => {
            const page = showMessages([
                message("a", "assistant", how({ steps: [step("Look")] })),
            ]);
            const [button] = find(page, "");
            expect(find(page, "-details").length).toBe(0);
            expect(button.getAttribute("aria-expanded")).toBe("false");
            act(() => button.click());
            expect(button.textContent).toBe("");
            expect(button.getAttribute("aria-expanded")).toBe("true");
            expect(find(page, "-details").length).toBe(1);
            act(() => button.click());
            expect(button.textContent).toBe("");
            expect(find(page, "-details").length).toBe(0);
        });

        it("says each thing once, and then the steps", () => {
            const page = showMessages([
                message(
                    "a",
                    "assistant",
                    how({
                        seconds: 125,
                        steps: [
                            step("Read", {
                                seconds: 0.2,
                                skills: ["games", "pictures"],
                            }),
                            step("Crop", {
                                seconds: 2.4,
                                skills: ["games"],
                                pictureProgram: "ImageMagick",
                            }),
                            step("Clean", {
                                seconds: 65,
                                pictureProgram: "ImageMagick",
                            }),
                            step("Stopped"),
                        ],
                        madePictures: [
                            { model: "Nano Banana", cost: 0.25 },
                            { model: null, cost: 0 },
                        ],
                    }),
                ),
            ]);
            expect(open(page)).toContain(
                "2 minutes 5 seconds. Read about games and pictures. Used ImageMagick. Pictures made with the AI Image Editor (Nano Banana, US$0.25). Pictures made with the AI Image Editor.",
            );
            expect(find(page, "-step").map((s) => s.textContent)).toEqual([
                "< 1 sRead",
                "2 sCrop ImageMagick",
                "1:05Clean ImageMagick",
                "Stopped",
            ]);
        });

        it("shows the exact command of a step after a click on it", () => {
            const page = showMessages([
                message(
                    "a",
                    "assistant",
                    how({
                        steps: [
                            step("Crop", { command: "magick a.png b.png" }),
                            step("Read about games"),
                        ],
                    }),
                ),
            ]);
            open(page);
            const [crop, read] = find(page, "-step");
            expect((read as HTMLButtonElement).disabled).toBe(true);
            expect(find(page, "-command").length).toBe(0);
            act(() => crop.click());
            expect(find(page, "-command").map((c) => c.textContent)).toEqual([
                "magick a.png b.png",
            ]);
            act(() => crop.click());
            expect(find(page, "-command").length).toBe(0);
        });

        const kTokens = `${(34000).toLocaleString()} new in, ${(4300).toLocaleString()} out`;
        it.each([
            [
                "all",
                { ...totals, spent: 0.75 },
                `Whole job48 secondsAIClaude Code, Opus 5.6, extra high thinkingTokens${kTokens}MoneyUS$0.75 for pictures`,
            ],
            [
                "no money when none was spent",
                { ...totals, thinking: null },
                `Whole job48 secondsAIClaude Code, Opus 5.6Tokens${kTokens}`,
            ],
            [
                "only what Bloom knows",
                { seconds: 0.4, ai: "ChatGPT", spent: 0 },
                "Whole jobLess than a secondAIChatGPT",
            ],
        ])("shows %s in the totals", (_, given, expected) => {
            expect(
                open(
                    showMessages([
                        message("a", "assistant", how({ totals: given })),
                    ]),
                ),
            ).toBe(expected);
        });

        it("shows the totals and the steps of an answer with one bubble, and the time once", () => {
            const page = showMessages([
                message(
                    "a",
                    "assistant",
                    how({ seconds: 48, totals, steps: [step("Look")] }),
                ),
            ]);
            expect(open(page)).toMatch(/^Whole job48 seconds.*Look$/);
            expect(find(page, "-details")[0].textContent).toBe(
                `Whole job48 secondsAIClaude Code, Opus 5.6, extra high thinkingTokens${kTokens}Look`,
            );
        });
    });

    it("offers Undo only for the latest change that is not undone", () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        const page = showMessages([
            message("first", "assistant", { undo: "available" }),
            message("second", "assistant", { undo: "available" }),
            message("third", "assistant", { undo: "undone" }),
        ]);
        const buttons = page.querySelectorAll<HTMLElement>(
            '[data-testid="ai-chat-undo"]',
        );
        expect(buttons.length).toBe(1);
        act(() => buttons[0].click());
        expect(post).toHaveBeenCalledWith("aiChat/undo", {
            id: "second",
            overwriteLaterEdits: false,
        });
    });

    it("asks before it also undoes what the person changed", () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        const page = showMessages([
            message("a", "assistant", { undo: "changedSince" }),
        ]);
        expect(page.textContent).toContain("You have changed this book");
        act(() =>
            page
                .querySelector<HTMLElement>('[data-testid="ai-chat-undo"]')!
                .click(),
        );
        expect(post).toHaveBeenCalledWith("aiChat/undo", {
            id: "a",
            overwriteLaterEdits: true,
        });
    });

    it("offers no Undo while the AI may be changing the same books", () => {
        const button = showMessages(
            [message("a", "assistant", { undo: "available" })],
            "claude",
            "working",
        ).querySelector<HTMLButtonElement>('[data-testid="ai-chat-undo"]')!;
        expect(button.disabled).toBe(true);
    });

    it("cannot be told to undo again while it is undoing", () => {
        const button = showMessages(
            [message("a", "assistant", { undo: "undoing" })],
            "claude",
            "undoing",
        ).querySelector<HTMLButtonElement>('[data-testid="ai-chat-undo"]')!;
        expect(button.disabled).toBe(true);
        expect(button.textContent).toBe("Undoing…");
    });

    it("shows how much of the week an answer took, if Bloom knows", () => {
        const page = showMessages([
            message("a", "assistant", { feedback: "offered" }),
            message("b", "assistant", {
                feedback: "happy",
                usedOfWeek: "1.3%",
            }),
        ]);
        expect(
            Array.from(
                page.querySelectorAll('[data-testid="ai-chat-used-of-week"]'),
            ).map((e) => e.textContent),
        ).toEqual(["1.3% of week"]);
    });

    describe("feedback", () => {
        const find = (page: HTMLElement, testId: string) =>
            page.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
        const showAnswer = () => {
            const post = vi
                .spyOn(bloomApi, "postJson")
                .mockImplementation(() => undefined as never);
            const page = showMessages([
                message("earlier", "assistant"),
                message("a", "assistant", { feedback: "offered" }),
            ]);
            expect(
                page.querySelectorAll('[data-testid="ai-chat-happy"]').length,
            ).toBe(1);
            const click = (testId: string) =>
                act(() => find(page, testId)!.click());
            return { post, page, click };
        };

        it("asks nothing when the person is happy", () => {
            const { post, page, click } = showAnswer();
            click("ai-chat-happy");
            expect(post.mock.calls).toEqual([
                ["aiChat/feedback", { id: "a", feeling: "happy" }],
            ]);
            expect(find(page, "ai-chat-ask-feedback")).toBeNull();
        });

        it.each([
            ["ai-chat-send-feedback", [["aiChat/reportProblem", { id: "a" }]]],
            ["ai-chat-no-feedback", []],
            [
                "ai-chat-happy",
                [["aiChat/feedback", { id: "a", feeling: "happy" }]],
            ],
        ])(
            "asks once when the person is sad, and %s ends the question",
            (answer, expectedPosts) => {
                const { post, page, click } = showAnswer();
                click("ai-chat-sad");
                expect(post.mock.calls).toEqual([
                    ["aiChat/feedback", { id: "a", feeling: "sad" }],
                ]);
                expect(find(page, "ai-chat-ask-feedback")).not.toBeNull();
                post.mockClear();

                click(answer);

                expect(post.mock.calls).toEqual(expectedPosts);
                expect(find(page, "ai-chat-ask-feedback")).toBeNull();
            },
        );
    });

    it("puts Claude's symbol beside the first of its messages in a row, and never beside Codex's", () => {
        const messages = [
            message("a", "assistant"),
            message("b", "assistant"),
            message("c", "person"),
            message("d", "assistant"),
        ];
        const avatars = '[data-testid="claude-avatar"]';
        expect(showMessages(messages).querySelectorAll(avatars).length).toBe(2);
        act(() => root!.unmount());
        expect(
            showMessages(messages, "codex").querySelectorAll(avatars).length,
        ).toBe(0);
    });
});

const say = (
    id: string,
    kind: IAiChatMessage["kind"],
    text: string,
    more?: Partial<IAiChatMessage>,
): IAiChatMessage => ({ id, kind, text, images: [], ...more });

describe("check boxes", () => {
    const kText =
        "Check the ones you want.\n<!--check-->\n- **Bigger text**: It is small.\n- **Gray; not black**: It is loud.\n- More space";
    const ask = (more?: Partial<IAiChatMessage>) =>
        say("question", "assistant", kText, { feedback: "offered", ...more });
    const render = (messages: IAiChatMessage[], status: AiChatStatus) => (
        <AiChatMessages
            conversation={{
                assistant: "claude",
                readiness: kReady,
                account: "",
                status,
                messages,
                usage: [],
                models: { models: [], model: "", thinking: "" },
                inTeamCollection: false,
            }}
        />
    );
    const showMessages = (
        messages: IAiChatMessage[],
        status: AiChatStatus = "idle",
    ) => show(render(messages, status));
    const update = (messages: IAiChatMessage[], status: AiChatStatus) =>
        act(() => root!.render(render(messages, status)));

    const findBoxes = () =>
        Array.from(
            getTestRoot().querySelectorAll<HTMLInputElement>(
                'input[type="checkbox"]',
            ),
        );
    const getChecked = () =>
        findBoxes()
            .filter((b) => b.checked)
            .map((b) => b.getAttribute("aria-label"));
    const findDoIt = () =>
        getTestRoot().querySelector<HTMLButtonElement>(
            '[data-testid="ai-chat-do-it"]',
        );
    // As a person does, on the words.
    const clickItem = (index: number) =>
        act(() =>
            findBoxes()
                [index].closest("label")!
                .querySelector<HTMLElement>("p")!
                .click(),
        );
    const mockSend = (isTaken: boolean) =>
        vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue({ data: isTaken } as never);
    const expectLocked = () => {
        expect(findBoxes().length).toBe(3);
        expect(findBoxes().every((b) => b.disabled)).toBe(true);
        expect(findDoIt()).toBeNull();
    };

    beforeEach(() => {
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
    });

    it("show each item once, with its name and explanation for screen readers", () => {
        const page = showMessages([ask()]);
        expect(
            findBoxes().map((b) => [
                b.getAttribute("aria-label"),
                b.getAttribute("aria-description"),
            ]),
        ).toEqual([
            ["Bigger text", "It is small."],
            ["Gray; not black", "It is loud."],
            ["More space", null],
        ]);
        expect(page.textContent!.split("Bigger text").length).toBe(2);
    });

    it("send what is checked in the order of the list, once, and then stay as they were", async () => {
        const post = mockSend(true);
        showMessages([ask()]);
        expect(getChecked()).toEqual([]);
        expect(findDoIt()!.disabled).toBe(true);
        clickItem(2);
        clickItem(0);
        clickItem(1);
        clickItem(0);
        clickItem(0);
        clickItem(1);
        expect(getChecked()).toEqual(["Bigger text", "More space"]);
        await act(async () => findDoIt()!.click());
        const text = "Do these: Bigger text; More space";
        expect(post.mock.calls).toEqual([
            ["aiChat/send", { text, images: [], keepUnsent: true }],
        ]);
        // Before the message of the person comes back from Bloom, and after.
        expectLocked();
        expect(getChecked()).toEqual(["Bigger text", "More space"]);
        update([ask(), say("answer", "person", text)], "working");
        expectLocked();
        expect(getChecked()).toEqual(["Bigger text", "More space"]);
    });

    it("can be sent again if Bloom did not take the message", async () => {
        mockSend(false);
        showMessages([ask()]);
        clickItem(1);
        await act(async () => findDoIt()!.click());
        expect(getChecked()).toEqual(["Gray; not black"]);
        expect(findDoIt()!.disabled).toBe(false);
    });

    it("appear only when the answer is complete, and can be sent only while the AI waits", () => {
        const page = showMessages(
            [say("question", "assistant", kText)],
            "working",
        );
        expect(page.textContent).toContain("Check the ones you want.");
        expect(page.textContent).not.toMatch(/<!--|Bigger/);
        expect(findBoxes()).toEqual([]);
        update([ask()], "idle");
        clickItem(0);
        expect(findDoIt()!.disabled).toBe(false);
        for (const status of [
            "working",
            "undoing",
            "starting",
            "off",
        ] as const) {
            update([ask()], status);
            expect(findDoIt()!.disabled).toBe(true);
        }
    });

    it("cannot be checked in an answer that the person stopped", () => {
        showMessages([ask({ feedback: undefined })]);
        expectLocked();
    });

    // What a chat has when the person opens it again.
    it.each<[string, string[], string[]]>([
        ["one", ["Do this: Gray; not black"], ["Gray; not black"]],
        [
            "all",
            ["Do these: Bigger text; Gray; not black; More space"],
            ["Bigger text", "Gray; not black", "More space"],
        ],
        [
            "only the first answer",
            ["Do this: More space", "Do this: Bigger text"],
            ["More space"],
        ],
        ["none after typed words", ["Bigger text"], []],
        [
            "none when an answer comes after typed words",
            ["Why?", "Do this: More space"],
            [],
        ],
        ["none for a thing not in the list", ["Do this: Sing"], []],
    ])(
        "show from the messages alone what was checked: %s",
        (_, replies, expected) => {
            showMessages([
                ask(),
                ...replies.map((text, index) =>
                    say(`r${index}`, "person", text),
                ),
            ]);
            expectLocked();
            expect(getChecked()).toEqual(expected);
        },
    );

    it("lose what was checked when the person types a message instead", () => {
        showMessages([ask()]);
        clickItem(0);
        expect(getChecked()).toEqual(["Bigger text"]);
        update([ask(), say("typed", "person", "Make it blue")], "working");
        expectLocked();
        expect(getChecked()).toEqual([]);
    });
});

describe("choices", () => {
    const kPictures =
        "Which color?\n<!--choose-->\n- ![Sky](<C:/work/sky.png>)\n- ![Sunset](<C:/work/sunset.png>)";
    const kWords = "Which game?\n<!--choose-->\n- Quiz\n- Drag game";
    const ask = (text: string) =>
        say("question", "assistant", text, { feedback: "offered" });

    const render = (messages: IAiChatMessage[], status: AiChatStatus) => (
        <AiChatMessages
            conversation={{
                assistant: "claude",
                readiness: kReady,
                account: "",
                status,
                messages,
                usage: [],
                models: { models: [], model: "", thinking: "" },
                inTeamCollection: false,
            }}
        />
    );
    const showMessages = (
        messages: IAiChatMessage[],
        status: AiChatStatus = "idle",
    ) => show(render(messages, status));
    const update = (messages: IAiChatMessage[], status: AiChatStatus) =>
        act(() => root!.render(render(messages, status)));

    const findButtons = () =>
        Array.from(
            getTestRoot().querySelectorAll<HTMLButtonElement>(
                '[data-testid="ai-chat-choice"]',
            ),
        );
    // The names of those that the person can click, and of those that are marked as chosen.
    const getClickable = () =>
        findButtons()
            .filter((b) => !b.disabled)
            .map((b) => b.getAttribute("aria-label"));
    const getChosen = () =>
        findButtons()
            .filter((b) => b.getAttribute("aria-pressed") === "true")
            .map((b) => b.getAttribute("aria-label"));

    beforeEach(() => {
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
    });

    it("that are pictures show nothing else, and those in words show the words", () => {
        showMessages([ask(kPictures)]);
        expect(findButtons().map((b) => b.textContent)).toEqual(["", ""]);
        expect(
            findButtons().map((b) =>
                b.querySelector("img")!.getAttribute("src"),
            ),
        ).toEqual([
            bloomApi.getBloomLocalFileUrl("C:/work/sky.png"),
            bloomApi.getBloomLocalFileUrl("C:/work/sunset.png"),
        ]);
        expect(getClickable()).toEqual(["Sky", "Sunset"]);
        update([ask(kWords)], "idle");
        expect(findButtons().map((b) => b.textContent)).toEqual([
            "Quiz",
            "Drag game",
        ]);
    });

    it("show the name of a picture that cannot be shown, which can still be chosen", () => {
        showMessages([ask(kPictures)]);
        const [first] = findButtons();
        act(() => {
            first.querySelector("img")!.dispatchEvent(new Event("error"));
        });
        expect(findButtons().map((b) => b.textContent)).toEqual(["Sky", ""]);
        expect(getClickable()).toEqual(["Sky", "Sunset"]);
    });

    it("appear only when the answer is complete, and can be clicked only while the AI waits", () => {
        const growing = say("question", "assistant", kWords);
        const page = showMessages([growing], "working");
        expect(page.textContent).toContain("Which game?");
        expect(page.textContent).not.toMatch(/choose|Quiz/);
        expect(findButtons()).toEqual([]);
        // Bloom sends the end of the answer before the status.
        update([ask(kWords)], "working");
        expect(findButtons().length).toBe(2);
        for (const status of [
            "working",
            "undoing",
            "starting",
            "off",
        ] as const) {
            update([ask(kWords)], status);
            expect(getClickable()).toEqual([]);
        }
        update([ask(kWords)], "idle");
        expect(getClickable()).toEqual(["Quiz", "Drag game"]);
    });

    it("cannot be clicked in an answer that the person stopped", () => {
        showMessages([say("question", "assistant", kWords)]);
        expect(findButtons().length).toBe(2);
        expect(getClickable()).toEqual([]);
    });

    it("can be clicked after a problem or news from Bloom, and after an answer without choices", () => {
        showMessages([
            ask(kWords),
            say("p", "problem", "Your message was not sent."),
            say("n", "note", "News"),
        ]);
        expect(getClickable()).toEqual(["Quiz", "Drag game"]);
        update(
            [
                ask(kWords),
                say("later", "assistant", "Done.", { feedback: "offered" }),
            ],
            "idle",
        );
        expect(getClickable()).toEqual(["Quiz", "Drag game"]);
    });

    it.each([
        ["pictures", kPictures, "Sunset"],
        ["words", kWords, "Drag game"],
    ])(
        "that are %s go to the AI like a typed message, once",
        async (_, text, name) => {
            const post = vi
                .spyOn(bloomApi, "postJson")
                .mockResolvedValue({ data: true } as never);
            showMessages([ask(text)]);
            await act(async () => findButtons()[1].click());
            expect(post.mock.calls).toEqual([
                ["aiChat/send", { text: name, images: [], keepUnsent: true }],
            ]);
            // Before the message of the person comes back from Bloom.
            expect(getChosen()).toEqual([name]);
            expect(getClickable()).toEqual([]);
            act(() => findButtons()[0].click());
            expect(post).toHaveBeenCalledTimes(1);

            // It is there, and the AI works on it. The other choice can take its place.
            const first = say("answer", "person", name);
            update([ask(text), first], "working");
            expect(getChosen()).toEqual([name]);
            const [other] = getClickable();
            expect(getClickable()).toEqual([other]);
            act(() => findButtons()[1].click());
            expect(post).toHaveBeenCalledTimes(1);
            await act(async () => findButtons()[0].click());
            expect(post.mock.calls[1]).toEqual([
                "aiChat/send",
                { text: other, images: [], keepUnsent: true },
            ]);
            expect(getChosen()).toEqual([other]);
            update([ask(text), first, say("b", "person", other!)], "working");
            expect(getChosen()).toEqual([other]);
            expect(getClickable()).toEqual([name]);
        },
    );

    it("can be clicked again if Bloom did not take the message", async () => {
        vi.spyOn(bloomApi, "postJson").mockResolvedValue({
            data: false,
        } as never);
        showMessages([ask(kWords)]);
        await act(async () => findButtons()[1].click());
        expect(getChosen()).toEqual([]);
        expect(getClickable()).toEqual(["Quiz", "Drag game"]);
    });

    // What a chat has when the person opens it again.
    it("show from the messages alone what the person chose, also in their own message", () => {
        const page = showMessages([
            ask(kPictures),
            say("answer", "person", "Sunset"),
            say("question2", "assistant", kWords, { feedback: "offered" }),
            say("answer2", "person", "Quiz"),
        ]);
        expect(getChosen()).toEqual(["Sunset", "Quiz"]);
        expect(getClickable()).toEqual(["Drag game"]);
        // The question has two pictures, and the person's message one.
        expect(
            Array.from(page.querySelectorAll('img[alt="Sunset"]')).map(
                (i) => !!i.closest("button"),
            ),
        ).toEqual([true, false]);
        expect(page.querySelectorAll('img[alt="Sky"]').length).toBe(1);
    });

    it("are over without a chosen one when the person typed something else", () => {
        const page = showMessages([
            ask(kPictures),
            say("answer", "person", "Something green"),
        ]);
        expect(findButtons().length).toBe(2);
        expect(getChosen()).toEqual([]);
        expect(getClickable()).toEqual([]);
        expect(page.textContent).toContain("Something green");
    });

    describe("after the person has chosen one", () => {
        const kChosen = [ask(kPictures), say("answer", "person", "Sky")];
        const kDone = say("done", "assistant", "Done.", {
            feedback: "offered",
        });

        it.each<[AiChatStatus, string[]]>([
            ["idle", ["Sunset"]],
            ["working", ["Sunset"]],
            ["starting", ["Sunset"]],
            ["off", []],
        ])("can be changed while the AI is %s: %s", (status, clickable) => {
            showMessages([...kChosen, kDone], status);
            expect(getChosen()).toEqual(["Sky"]);
            expect(getClickable()).toEqual(clickable);
        });

        it("mark only the latest, with its picture in each message of the person", () => {
            const page = showMessages([
                ...kChosen,
                kDone,
                say("again", "person", "Sunset"),
                { ...kDone, id: "done2" },
            ]);
            expect(getChosen()).toEqual(["Sunset"]);
            expect(getClickable()).toEqual(["Sky"]);
            expect(
                Array.from(page.querySelectorAll("img"))
                    .filter((i) => !i.closest("button"))
                    .map((i) => i.alt),
            ).toEqual(["Sky", "Sunset"]);
        });

        it.each<[string, IAiChatMessage[]]>([
            ["typed something", [say("t", "person", "Now a book")]],
            [
                "typed something, and then the name of a choice",
                [
                    say("t", "person", "What is this?"),
                    say("t2", "person", "Sunset"),
                ],
            ],
            [
                "sent a picture with the name of a choice",
                [say("t", "person", "Sunset", { images: ["C:/work/a.png"] })],
            ],
            [
                "got other choices",
                [say("q2", "assistant", "And?\n<!--choose-->\n- A\n- B")],
            ],
        ])("are locked when the person has %s", (_, later) => {
            showMessages([...kChosen, kDone, ...later]);
            expect(getChosen()).toEqual(["Sky"]);
            expect(getClickable()).toEqual([]);
        });
    });

    describe("in the large view", () => {
        const kMagnifiers = '[data-testid="ai-chat-enlarge-choice"]';
        const enlarge = (index: number) =>
            act(() =>
                getTestRoot()
                    .querySelectorAll<HTMLElement>(kMagnifiers)
                    [index].click(),
            );
        const getLarge = () =>
            document.querySelector<HTMLImageElement>(
                '[data-testid="ai-chat-large-picture"]',
            )?.alt;
        const findInView = (label: string) =>
            Array.from(
                document.querySelectorAll<HTMLElement>(
                    '[role="dialog"] button',
                ),
            ).find(
                (b) =>
                    b.getAttribute("aria-label") === label ||
                    b.textContent === label,
            );
        const press = (key: string) =>
            act(() => {
                document
                    .querySelector('[role="dialog"]')!
                    .dispatchEvent(
                        new KeyboardEvent("keydown", { key, bubbles: true }),
                    );
            });
        const mockSend = () =>
            vi
                .spyOn(bloomApi, "postJson")
                .mockResolvedValue({ data: true } as never);

        it("show each picture of the question, and closing it chooses none", () => {
            const post = mockSend();
            showMessages([ask(kPictures)]);
            enlarge(1);
            expect(getLarge()).toBe("Sunset");
            act(() => findInView("Previous picture")!.click());
            expect(getLarge()).toBe("Sky");
            act(() => findInView("Next picture")!.click());
            expect(getLarge()).toBe("Sunset");
            press("ArrowRight");
            expect(getLarge()).toBe("Sky");
            press("ArrowLeft");
            expect(getLarge()).toBe("Sunset");
            act(() => findInView("Close")!.click());
            expect(getLarge()).toBeFalsy();
            enlarge(0);
            press("Escape");
            expect(getLarge()).toBeFalsy();
            expect(post).not.toHaveBeenCalled();
            expect(getChosen()).toEqual([]);
        });

        it("can be chosen, which closes it", async () => {
            const post = mockSend();
            showMessages([ask(kPictures)]);
            enlarge(0);
            press("ArrowRight");
            await act(async () => findInView("Choose this one")!.click());
            expect(post.mock.calls).toEqual([
                [
                    "aiChat/send",
                    { text: "Sunset", images: [], keepUnsent: true },
                ],
            ]);
            expect(getLarge()).toBeFalsy();
            expect(getChosen()).toEqual(["Sunset"]);
        });

        it("offer no choice of the chosen one, nor of any when they are locked", () => {
            const chosen = [ask(kPictures), say("answer", "person", "Sky")];
            showMessages(chosen);
            enlarge(0);
            expect(getLarge()).toBe("Sky");
            expect(findInView("Choose this one")).toBeUndefined();
            press("ArrowRight");
            expect(findInView("Choose this one")).toBeDefined();
            update([...chosen, say("t", "person", "Something else")], "idle");
            expect(getLarge()).toBe("Sunset");
            expect(findInView("Choose this one")).toBeUndefined();
        });

        it("are only the pictures that can be shown", () => {
            showMessages([ask(kPictures)]);
            act(() => {
                findButtons()[0]
                    .querySelector("img")!
                    .dispatchEvent(new Event("error"));
            });
            const labels = () =>
                Array.from(getTestRoot().querySelectorAll(kMagnifiers)).map(
                    (b) => b.getAttribute("aria-label"),
                );
            expect(labels()).toEqual(["See Sunset large"]);
            update([ask(kWords)], "idle");
            expect(labels()).toEqual([]);
        });
    });
});

describe("a button to connect a service", () => {
    const kService: IOnlineService = {
        id: "OpenRouter",
        name: "OpenRouter",
        logo: "data:,",
        stepUrls: [],
        isConnected: false,
    };
    const kAccepted: IServiceKeyCheck = {
        problem: null,
        amountLeft: "US$9.50",
    };
    const say = (
        id: string,
        kind: IAiChatMessage["kind"],
        text: string,
    ): IAiChatMessage => ({
        id,
        kind,
        text,
        images: [],
        feedback: kind === "assistant" ? "offered" : undefined,
    });
    const kAsk = say(
        "ask",
        "assistant",
        "It costs 12 cents.\n<!--connect:openrouter-->",
    );

    const render = (messages: IAiChatMessage[], status: AiChatStatus) => (
        <AiChatMessages
            conversation={{
                assistant: "claude",
                readiness: kReady,
                account: "",
                status,
                messages,
                usage: [],
                models: { models: [], model: "", thinking: "" },
                inTeamCollection: false,
            }}
        />
    );
    const showMessages = (
        messages: IAiChatMessage[],
        status: AiChatStatus = "idle",
    ) => show(render(messages, status));
    const update = (messages: IAiChatMessage[], status: AiChatStatus) =>
        act(() => root!.render(render(messages, status)));

    const findButton = (label: string) =>
        Array.from(getTestRoot().querySelectorAll("button")).find(
            (b) => b.textContent === label,
        );
    const findConnect = () => findButton("Connect OpenRouter…");
    const kTellsAi = [
        "aiChat/send",
        {
            text: "I have connected OpenRouter.",
            images: [],
            keepUnsent: true,
        },
    ];
    let post: MockInstance;
    let openSettings: MockInstance;
    const offer = (service: IOnlineService) =>
        vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
            if (url === "serviceKeys/services")
                callback({ data: [service] } as never);
        });

    beforeEach(() => {
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        // The English, and not the ids. That of a service's texts is only in the XLF.
        const inXlf: Record<string, string> = {
            "OnlineServices.OpenRouter.Purpose": "Makes pictures.",
            "OnlineServices.OpenRouter.CreditLeft": "{0} left",
        };
        vi.spyOn(l10nHooks, "useL10n").mockImplementation(
            (english, id, _comment, param0) =>
                (english || inXlf[id!]).replace("{0}", param0 ?? "{0}"),
        );
        offer(kService);
        post = vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue({ data: true } as never);
        openSettings = catchOpeningOfSettings();
    });

    it("leads to the service in the settings, and tells the AI once when they have closed", async () => {
        const page = showMessages([kAsk]);
        expect(page.textContent).toContain("Makes pictures.");
        expect(page.textContent).not.toContain("connect:");
        act(() => findConnect()!.click());
        expect(openSettings.mock.calls).toEqual([["advanced", "OpenRouter"]]);
        expect(post).not.toHaveBeenCalled();

        await closeSettings(kAccepted);
        expect(post.mock.calls).toEqual([kTellsAi]);
        expect(page.textContent).toContain("Connected · US$9.50 left");
        expect(page.querySelector('[role="group"] button')).toBeNull();

        // The person opens and closes them again for something else.
        await closeSettings();
        expect(post).toHaveBeenCalledOnce();
    });

    it("stays when the person closes the settings without connecting, and the AI hears nothing", async () => {
        showMessages([kAsk]);
        act(() => findConnect()!.click());
        await closeSettings();
        expect(findConnect()).toBeDefined();
        expect(post).not.toHaveBeenCalled();
    });

    it("tells no AI when the person has gone to another chat", async () => {
        showMessages([kAsk]);
        act(() => findConnect()!.click());
        update([say("other", "assistant", "Another chat.")], "idle");
        await closeSettings(kAccepted);
        expect(post).not.toHaveBeenCalled();
    });

    it.each([
        ["before this showed", true],
        ["without this button", false],
    ])(
        "lets the person go on when they connected it %s",
        async (_, isConnected) => {
            offer({ ...kService, isConnected });
            const page = showMessages([kAsk]);
            if (!isConnected) await closeSettings(kAccepted);
            expect(page.textContent).toContain("Connected");
            expect(findConnect()).toBeUndefined();
            expect(post).not.toHaveBeenCalled();

            await act(async () => findButton("Go on")!.click());
            expect(post.mock.calls).toEqual([kTellsAi]);
            expect(findButton("Go on")).toBeUndefined();
        },
    );

    it("offers to connect again when the person has removed the key", async () => {
        offer({ ...kService, isConnected: true });
        showMessages([kAsk]);
        expect(findConnect()).toBeUndefined();
        await closeSettings("removed");
        expect(findConnect()).toBeDefined();
        expect(findButton("Go on")).toBeUndefined();
        expect(post).not.toHaveBeenCalled();
    });

    it("lets the person go on again if Bloom did not take the message", async () => {
        offer({ ...kService, isConnected: true });
        post.mockResolvedValue({ data: false });
        showMessages([kAsk]);
        await act(async () => findButton("Go on")!.click());
        expect(findButton("Go on")).toBeDefined();
    });

    it("does not show for a service that this Bloom does not offer", () => {
        offer({ ...kService, id: "DeepL" });
        const page = showMessages([kAsk]);
        expect(page.textContent).toContain("It costs 12 cents.");
        expect(
            page.querySelector('[data-testid="ai-chat-connect"]'),
        ).toBeNull();
        expect(page.textContent).not.toMatch(/openrouter/i);
    });

    it("shows when the answer is complete, and cannot be used while the AI works", () => {
        showMessages([{ ...kAsk, feedback: undefined }], "working");
        expect(findConnect()).toBeUndefined();
        update([kAsk], "idle");
        expect(findConnect()!.disabled).toBe(false);
        const question = say("q", "person", "What is a key?");
        update([kAsk, question], "working");
        expect(findConnect()!.disabled).toBe(true);
    });

    it("is only a line of words once the AI has said something else", () => {
        const page = showMessages([kAsk, say("b", "assistant", "Hello")]);
        expect(findConnect()).toBeUndefined();
        expect(page.textContent).toContain("OpenRouter");
    });
});

describe("uploading a book", () => {
    const kFolder = "C:\\My books\\The cat";
    const say = (
        id: string,
        kind: IAiChatMessage["kind"],
        text: string,
    ): IAiChatMessage => ({ id, kind, text, images: [] });
    const kOffer = say(
        "offer",
        "assistant",
        `Here it is.\n<!--upload:${kFolder}-->`,
    );
    const showMessages = (messages: IAiChatMessage[]) =>
        show(
            <AiChatMessages
                conversation={{
                    assistant: "claude",
                    readiness: kReady,
                    account: "",
                    status: "idle",
                    messages,
                    usage: [],
                    models: { models: [], model: "", thinking: "" },
                    inTeamCollection: false,
                }}
            />,
        );
    const findButton = (label: string) =>
        Array.from(getTestRoot().querySelectorAll("button")).find(
            (b) => b.textContent === label,
        );
    const findUpload = () => findButton("Upload to Bloom Library");
    let sendAgreements: (result: unknown) => void;

    beforeEach(() => {
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        vi.spyOn(bloomApi, "useApiData").mockImplementation(
            (url, defaultValue) => {
                expect(url).toBe("aiChat/uploadAgreements");
                const [value, setValue] = React.useState(defaultValue);
                sendAgreements = setValue as never;
                return value;
            },
        );
    });

    it("shows what the person agrees to, with links, before they can upload", () => {
        const page = showMessages([kOffer]);
        expect(page.textContent).toContain("The cat");
        expect(page.textContent).not.toContain("upload:");
        expect(findUpload()!.disabled).toBe(true);

        act(() =>
            sendAgreements([
                "I agree. (https://bloomlibrary.org/terms)",
                "Two",
            ]),
        );

        expect(
            Array.from(page.querySelectorAll("li")).map((li) => li.textContent),
        ).toEqual(["I agree. (https://bloomlibrary.org/terms)", "Two"]);
        expect(page.querySelector("li a")!.getAttribute("href")).toBe(
            "https://bloomlibrary.org/terms",
        );
        expect(findUpload()!.disabled).toBe(false);
    });

    it("gives Bloom the folder, and lets the person try again if the upload fails", async () => {
        let reply: (result: unknown) => void = () => {};
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(
                () => new Promise((resolve) => (reply = resolve)) as never,
            );
        const page = showMessages([kOffer]);
        act(() => sendAgreements(["One"]));

        act(() => findUpload()!.click());
        expect(post.mock.calls).toEqual([
            ["aiChat/uploadBook", { folder: kFolder }],
        ]);
        expect(page.querySelector("[role=progressbar]")).not.toBeNull();
        expect(findUpload()!.disabled).toBe(true);
        expect(findButton("Cancel")!.disabled).toBe(true);

        await act(async () => reply({ data: false }));
        expect(page.querySelector("[role=progressbar]")).toBeNull();
        expect(findUpload()!.disabled).toBe(false);
    });

    it("tells the AI when the person cancels", async () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue({ data: true } as never);
        showMessages([kOffer]);
        act(() => sendAgreements(["One"]));
        await act(async () => findButton("Cancel")!.click());
        expect(post.mock.calls).toEqual([
            ["aiChat/send", { text: "Cancel", images: [], keepUnsent: true }],
        ]);
        expect(findUpload()!.disabled).toBe(true);
    });

    it.each([
        ["the upload failed", say("p", "problem", "No"), true],
        ["the book is uploaded", say("n", "note", "It is there."), false],
        ["the AI has gone on", say("b", "assistant", "Hello"), false],
    ])("when %s, the buttons are there: %s", (_, after, areThere) => {
        showMessages([kOffer, after as IAiChatMessage]);
        expect(!!findUpload()).toBe(areThere);
    });
});

describe("correcting a book of Bloom Library", () => {
    const kAddress = "https://bloomlibrary.org/book/o6ey7DCHpP";
    const say = (
        id: string,
        kind: IAiChatMessage["kind"],
        text: string,
    ): IAiChatMessage => ({ id, kind, text, images: [] });
    const kOffer = say(
        "offer",
        "assistant",
        `I will get it.\n<!--correct:${kAddress}-->`,
    );
    const kDone = say("done", "assistant", "It is done.\n<!--return-->");
    const kNote = say("note", "note", "Bloom has opened the book.");

    const showMessages = (
        messages: IAiChatMessage[],
        returnTo?: string,
        status: AiChatStatus = "idle",
    ) =>
        show(
            <AiChatMessages
                conversation={{
                    assistant: "claude",
                    readiness: kReady,
                    account: "",
                    status,
                    messages,
                    returnTo,
                    usage: [],
                    models: { models: [], model: "", thinking: "" },
                    inTeamCollection: false,
                }}
            />,
        );
    const findButton = (label: string) =>
        Array.from(getTestRoot().querySelectorAll("button")).find(
            (b) => b.textContent === label,
        );
    const findSwitch = () => findButton("Switch and continue");

    beforeEach(() => {
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
    });

    it("gives Bloom the address, and lets the person try again if Bloom cannot get the book", async () => {
        let reply: (result: unknown) => void = () => {};
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(
                () => new Promise((resolve) => (reply = resolve)) as never,
            );
        const page = showMessages([kOffer]);
        expect(page.textContent).not.toContain("correct:");

        act(() => findSwitch()!.click());
        expect(post.mock.calls).toEqual([
            ["aiChat/correctBook", { address: kAddress }],
        ]);
        expect(page.textContent).toContain("Getting the book");
        expect(findSwitch()!.disabled).toBe(true);
        expect(findButton("Cancel")!.disabled).toBe(true);

        await act(async () => reply({ data: false }));
        expect(page.textContent).not.toContain("Getting the book");
        expect(findSwitch()!.disabled).toBe(false);
    });

    it("tells the AI when the person cancels", async () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue({ data: true } as never);
        showMessages([kOffer]);
        await act(async () => findButton("Cancel")!.click());
        expect(post.mock.calls).toEqual([
            ["aiChat/send", { text: "Cancel", images: [], keepUnsent: true }],
        ]);
        expect(findSwitch()!.disabled).toBe(true);
    });

    it.each([
        ["Bloom could not get the book", [say("p", "problem", "No")], true],
        ["the person has answered", [say("c", "person", "Cancel")], false],
        ["Bloom has switched", [kNote], false],
        ["the AI has gone on", [say("b", "assistant", "Hello")], false],
    ])("when %s, the buttons are there: %s", (_, after, areThere) => {
        showMessages([kOffer, ...after]);
        expect(!!findSwitch()).toBe(areThere);
        expect(!!findButton("Cancel")).toBe(areThere);
    });

    it("offers to return, unless there is nowhere to go", () => {
        const post = vi
            .spyOn(bloomApi, "post")
            .mockImplementation(() => undefined);
        showMessages([kDone], "My animals");
        act(() => findButton("Return to My animals")!.click());
        expect(post.mock.calls).toEqual([["aiChat/returnToCollection"]]);
        act(() => root!.unmount());

        expect(showMessages([kDone]).querySelector("button")).toBeNull();
    });

    it.each([true, false])(
        "opens the panel only if Bloom has switched for a chat: %s",
        (mustOpen) => {
            vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
                if (url === "aiChat/mustOpen")
                    callback({ data: mustOpen } as never);
            });
            vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
                visible: true,
                enabled: true,
            } as featureStatus.FeatureStatus);
            const open = vi.spyOn(aiChatOpen, "setAiChatOpen");
            show(<SideTabs isEditTab={false} />);
            expect(open.mock.calls).toEqual(mustOpen ? [[true]] : []);
        },
    );
});

describe("AiChatSidebar", () => {
    const mockCollection = (inTeamCollection: boolean) => {
        vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
            callback({
                data: {
                    assistant: "claude",
                    readiness: kReady,
                    status: "off",
                    messages: [],
                    usage: [],
                    models: { models: [], model: "", thinking: "" },
                    inTeamCollection,
                },
            } as never),
        );
        vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
            visible: true,
            enabled: true,
        } as featureStatus.FeatureStatus);
    };

    it("is there from the moment it opens until it has shrunk, unless the person opens it again meanwhile", () => {
        vi.useFakeTimers();
        try {
            // One without a chat, which this does not need.
            mockCollection(true);
            const page = show(<AiChatSidebar />);
            const has = (testId: string) =>
                !!page.querySelector(`[data-testid="${testId}"]`);
            const open = (value: boolean) => act(() => setAiChatOpen(value));
            expect(has("ai-chat-sidebar")).toBe(false);

            open(true);
            expect(has("ai-chat-sidebar")).toBe(true);

            open(false);
            expect(has("ai-chat-sidebar")).toBe(true);
            open(true);
            act(() => vi.runAllTimers());
            expect(has("ai-chat-sidebar")).toBe(true);

            // jsdom has no transitions, so no event says that one ended.
            open(false);
            act(() => vi.runAllTimers());
            expect(has("ai-chat-sidebar")).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        ["in a Team Collection says so and starts no AI", true],
        ["in another collection opens the latest chat", false],
    ])("%s", (_, inTeamCollection) => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        mockCollection(inTeamCollection);
        setAiChatOpen(true);
        const page = show(<AiChatSidebar />);

        const has = (selector: string) => !!page.querySelector(selector);
        expect(has('[data-testid="ai-chat-sidebar"]')).toBe(true);
        expect(has('[data-testid="ai-chat-not-in-team-collections"]')).toBe(
            inTeamCollection,
        );
        expect(has("textarea")).toBe(!inTeamCollection);
        expect(has('[data-testid="ai-chat-settings"]')).toBe(!inTeamCollection);
        expect(post.mock.calls.map((call) => call[0])).toEqual(
            inTeamCollection ? [] : ["aiChat/openChat"],
        );
    });
});

describe("going back to earlier chats", () => {
    const find = (page: HTMLElement, testId: string) =>
        page.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);

    const showSidebar = (
        status: AiChatStatus,
        messages: Partial<IAiChatMessage>[] = [
            { id: "a", kind: "person", text: "Make it blue", images: [] },
        ],
        previousChat?: IPreviousChat,
    ) => {
        const post = vi
            .spyOn(bloomApi, "post")
            .mockImplementation(() => undefined as never);
        const postJson = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        vi.spyOn(bloomApi, "get").mockImplementation((url, callback) =>
            callback({
                data:
                    url === "aiChat/chats"
                        ? [
                              {
                                  id: "2",
                                  name: "Blue cat",
                                  lastUsed: Date.now(),
                              },
                              {
                                  id: "1",
                                  name: "A quiz",
                                  lastUsed: Date.now() - 3 * 60 * 60 * 1000,
                              },
                          ]
                        : {
                              assistant: "claude",
                              readiness: kReady,
                              status,
                              name: messages.length ? "Blue cat" : null,
                              previousChat,
                              messages,
                              usage: [],
                              models: { models: [], model: "", thinking: "" },
                          },
            } as never),
        );
        vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
            visible: true,
            enabled: true,
        } as featureStatus.FeatureStatus);
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        setAiChatOpen(true);
        return { page: show(<AiChatSidebar />), post, postJson };
    };

    it("lists the chats with their age, and opens the one that the person clicks", () => {
        const { page, postJson } = showSidebar("idle");
        expect(find(page, "ai-chat-title")!.textContent).toBe("Blue cat");
        act(() => find(page, "ai-chat-list-button")!.click());
        const chats = Array.from(
            find(page, "ai-chat-list")!.querySelectorAll("button"),
        );
        expect(chats.map((c) => c.textContent)).toEqual([
            "Blue catjust now",
            "A quiz3 hours ago",
        ]);

        act(() => chats[1].click());

        expect(postJson.mock.calls).toEqual([["aiChat/openChat", { id: "1" }]]);
        expect(find(page, "ai-chat-list")).toBeNull();
        expect(page.querySelector("textarea")).not.toBeNull();
    });

    it.each<[string, IPreviousChat, string]>([
        [
            "its book",
            { id: "1", name: "Blue cat", bookTitle: "The Cat" },
            "Continue “Blue cat”from The Cat",
        ],
        [
            "no book",
            { id: "1", name: "Blue cat", bookTitle: null },
            "Continue “Blue cat”",
        ],
    ])(
        "offers to continue the chat that Bloom left by itself, with %s, and opens it",
        (_, previousChat, words) => {
            const { page, postJson } = showSidebar("idle", [], previousChat);
            const button = find(page, "ai-chat-continue")!;
            expect(button.parentElement!.textContent).toBe(words);

            act(() => button.click());

            expect(postJson.mock.calls).toEqual([
                ["aiChat/openChat", { id: "1" }],
            ]);
        },
    );

    it("offers no chat to continue in a new chat that the person asked for, nor after they have sent something", () => {
        expect(
            find(showSidebar("idle", []).page, "ai-chat-continue"),
        ).toBeNull();
        act(() => root!.unmount());
        const { page } = showSidebar("idle", undefined, {
            id: "1",
            name: "Blue cat",
        });
        expect(find(page, "ai-chat-continue")).toBeNull();
    });

    it.each<[AiChatStatus, boolean]>([
        ["working", true],
        ["undoing", true],
        ["idle", false],
        ["off", false],
    ])(
        "while the AI is %s, the button for the list is off: %s",
        (status, isOff) => {
            const { page } = showSidebar(status);
            expect(find(page, "ai-chat-list-button")!.disabled).toBe(isOff);
        },
    );

    it("goes back to the open chat from the list", () => {
        const { page, post, postJson } = showSidebar("idle");
        act(() => find(page, "ai-chat-list-button")!.click());
        expect(find(page, "ai-chat-list")).not.toBeNull();

        act(() => find(page, "ai-chat-back")!.click());

        expect(find(page, "ai-chat-list")).toBeNull();
        expect(find(page, "ai-chat-title")!.textContent).toBe("Blue cat");
        expect(post).not.toHaveBeenCalled();
        expect(postJson).not.toHaveBeenCalled();
    });

    it.each([
        [59 * 1000, "just now"],
        [60 * 1000, "1 minute ago"],
        [47 * 60 * 60 * 1000, "1 day ago"],
        [70 * 24 * 60 * 60 * 1000, "2 months ago"],
    ])("describes the age %s as %s", (age, expected) => {
        expect(describeAge(age)).toBe(expected);
    });
});

describe("AiChatSidebar as an experimental feature", () => {
    it.each<[string, Partial<featureStatus.FeatureStatus> | undefined]>([
        ["Bloom has not said whether it is on", undefined],
        ["it is off", { visible: false, enabled: true }],
        ["it is off, without the subscription", {}],
    ])("shows and asks nothing while %s", (_, status) => {
        const post = vi
            .spyOn(bloomApi, "post")
            .mockImplementation(() => undefined as never);
        const get = vi
            .spyOn(bloomApi, "get")
            .mockImplementation(() => undefined as never);
        vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue(
            status as featureStatus.FeatureStatus,
        );
        // The person had it open before they turned it off.
        setAiChatOpen(true);

        expect(show(<AiChatSidebar />).childElementCount).toBe(0);
        expect(get).not.toHaveBeenCalled();
        expect(post).not.toHaveBeenCalled();
    });

    it("that is on says which subscription it needs, and starts no AI without it", () => {
        const post = vi
            .spyOn(bloomApi, "post")
            .mockImplementation(() => undefined as never);
        vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
            callback({
                data: {
                    assistant: "claude",
                    readiness: kReady,
                    status: "off",
                    messages: [],
                    usage: [],
                    models: { models: [], model: "", thinking: "" },
                    inTeamCollection: false,
                },
            } as never),
        );
        vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
            visible: true,
            enabled: false,
        } as featureStatus.FeatureStatus);
        setAiChatOpen(true);
        const page = show(<AiChatSidebar />);

        expect(
            page.querySelector('[data-testid="ai-chat-sidebar"]')?.textContent,
        ).toContain("Subscription.RequiredTierForFeatureSentence");
        expect(page.querySelector("textarea")).toBeNull();
        expect(post).not.toHaveBeenCalled();
    });
});

describe("AiChatSidebar's settings", () => {
    it("take the place of the chat until the person goes back, and choosing another AI does not close them", () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        const account = {
            id: "",
            email: "ann@home.org",
            offersGoodModel: true,
        };
        vi.spyOn(bloomApi, "useApiBoolean").mockReturnValue([false, vi.fn()]);
        vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
            if (url === "aiChat/conversation")
                callback({
                    data: {
                        assistant: "claude",
                        readiness: kReady,
                        account: "",
                        status: "idle",
                        messages: [],
                        usage: [],
                        models: { models: [], model: "", thinking: "" },
                        inTeamCollection: false,
                    },
                } as never);
            if (url.startsWith("aiChat/assistants"))
                callback({
                    data: ["claude", "gemini"].map((id) => ({
                        id,
                        installed: true,
                        accounts: [account],
                    })),
                } as never);
        });
        vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
            visible: true,
            enabled: true,
        } as featureStatus.FeatureStatus);
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        vi.useFakeTimers();
        setAiChatOpen(true);
        const page = show(<AiChatSidebar />);
        const find = (testId: string) =>
            page.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
        const click = (testId: string) => act(() => find(testId)!.click());
        const radio = (index: number) =>
            page.querySelectorAll<HTMLElement>('input[type="radio"]')[index];

        const hasBadge = () =>
            !!page
                .querySelector("header")!
                .textContent?.includes("Experimental");

        expect(hasBadge()).toBe(true);
        click("ai-chat-settings");
        expect(hasBadge()).toBe(false);
        expect(find("ai-chat-messages")).toBeNull();
        expect(find("ai-chat-settings")).toBeNull();
        act(() => radio(1).click());
        act(() => vi.runAllTimers());
        expect(post.mock.calls).toEqual([
            ["aiChat/choose", { assistant: "gemini", account: "" }],
        ]);
        expect(find("ai-chat-messages")).toBeNull();

        click("ai-chat-back");
        expect(hasBadge()).toBe(true);
        expect(find("ai-chat-messages")).not.toBeNull();
        expect(find("ai-chat-settings")).not.toBeNull();
        vi.useRealTimers();
    });
});

describe("AiChatSettings", () => {
    it.each([true, false])(
        "shows whether chats go to the developers (%s), and lets the person change that",
        (sends) => {
            vi.spyOn(bloomApi, "get").mockImplementation(
                () => undefined as never,
            );
            const setSends = vi.fn();
            const useApiBoolean = vi
                .spyOn(bloomApi, "useApiBoolean")
                .mockReturnValue([sends, setSends]);
            const page = show(
                <AiChatSettings
                    readiness={kReady}
                    chosen="claude"
                    chosenAccount=""
                    models={{ models: [], model: "", thinking: "" }}
                    status="idle"
                    choose={vi.fn()}
                />,
            );
            const box = page.querySelector<HTMLInputElement>(
                '[data-testid="ai-chat-send-transcripts"] input',
            )!;
            expect(useApiBoolean).toHaveBeenCalledWith(
                "aiChat/sendTranscripts",
                false,
            );
            expect(box.checked).toBe(sends);

            act(() => box.click());

            expect(setSends.mock.calls).toEqual([[!sends]]);
        },
    );

    it("copies the prompt for an AI outside Bloom, from a card that nobody can choose", () => {
        vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
            if (url.startsWith("aiChat/assistants"))
                callback({ data: [] } as never);
            if (url === "external/assistant-prompt")
                callback({ data: { words: "Please help" } } as never);
        });
        const postJson = vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue(undefined);
        const page = show(
            <AiChatSettings
                readiness={{ ...kReady, hasAi: false, isSetUp: false }}
                startChatting={vi.fn()}
                chosen=""
                chosenAccount=""
                models={{ models: [], model: "", thinking: "" }}
                status="off"
                choose={vi.fn()}
            />,
        );
        const card = page.querySelector(
            '[data-testid="ai-chat-card-outside-bloom"]',
        )!;
        expect(card.querySelector("input")).toBeNull();
        act(() => card.querySelector("button")!.click());
        expect(postJson.mock.calls).toEqual([
            ["common/clipboardText", { text: "Please help" }],
        ]);
        expect(card.textContent).toContain("Copied");
    });

    describe("snapshots", () => {
        const showSnapshots = (
            sizes: Record<string, string | null | undefined>,
            status: AiChatStatus,
            settingUpWith?: IAiReadiness,
        ) => {
            vi.spyOn(bloomApi, "useApiBoolean").mockReturnValue([
                false,
                vi.fn(),
            ]);
            vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
                const which = url.split("snapshotStorage?which=")[1];
                // Undefined is for one that is not measured yet.
                if (which && sizes[which] !== undefined)
                    callback({ data: { size: sizes[which] } } as never);
            });
            const postJson = vi
                .spyOn(bloomApi, "postJson")
                .mockResolvedValue(undefined);
            const page = show(
                <AiChatSettings
                    readiness={settingUpWith ?? kReady}
                    startChatting={settingUpWith && vi.fn()}
                    chosen="claude"
                    chosenAccount=""
                    models={{ models: [], model: "", thinking: "" }}
                    status={status}
                    choose={vi.fn()}
                />,
            );
            const row = (which: string) =>
                page.querySelector(
                    `[data-testid="ai-chat-snapshots-${which}"]`,
                );
            const button = (which: string, name: string) =>
                Array.from(row(which)!.querySelectorAll("button")).find(
                    (b) => b.textContent === name,
                );
            return { postJson, row, button };
        };

        it("are deleted only after the person has confirmed it, and then all the sizes are measured again", async () => {
            const sizes = {
                this: "5 MB",
                deleted: "1 MB",
                all: "8 MB",
            } as Record<string, string | null>;
            const { postJson, row, button } = showSnapshots(sizes, "idle");
            act(() => button("this", "Delete")!.click());
            act(() => button("this", "Cancel")!.click());
            expect(button("this", "Cancel")).toBeUndefined();
            act(() => button("this", "Delete")!.click());
            expect(postJson).not.toHaveBeenCalled();

            Object.assign(sizes, { this: null, all: "3 MB" });
            await act(async () => button("this", "Delete")!.click());

            expect(postJson.mock.calls).toEqual([
                ["aiChat/deleteSnapshots?which=this", {}],
            ]);
            expect(row("this")!.textContent).toContain("None");
            expect(button("this", "Delete")).toBeUndefined();
            expect(row("all")!.textContent).toContain("3 MB");
        });

        it("have a row for deleted collections only if there are any, and each row waits for its own size", () => {
            const { row, button } = showSnapshots(
                { deleted: null, all: "8 MB" },
                "idle",
            );
            expect(row("deleted")).toBeNull();
            expect(row("this")!.textContent).toContain("…");
            expect(button("this", "Delete")).toBeUndefined();
            expect(button("all", "Delete")).toBeTruthy();
        });

        it.each<[string, string | null, boolean, boolean]>([
            ["there are some", "8 MB", true, true],
            ["there are none", null, true, false],
            // Without them Bloom cannot delete any.
            ["the helper programs are missing", "8 MB", false, false],
        ])(
            "during the set-up, when %s",
            (_, all, hasHelperPrograms, areShown) => {
                const { row } = showSnapshots({ all }, "off", {
                    ...kReady,
                    hasHelperPrograms,
                    hasAi: false,
                    isSetUp: false,
                });
                expect(!!row("all")).toBe(areShown);
            },
        );

        it.each<[AiChatStatus, boolean]>([
            ["off", true],
            ["working", false],
            ["undoing", false],
        ])("can be deleted while the AI is %s: %s", (status, canDelete) => {
            const { button } = showSnapshots({ this: "5 MB" }, status);
            expect(!button("this", "Delete")!.disabled).toBe(canDelete);
        });
    });

    describe("cards", () => {
        const assistant = (
            id: AiAssistantId,
            more?: Partial<IAiAssistantInfo>,
        ): IAiAssistantInfo => ({
            id,
            name: {
                claude: "Claude Code",
                codex: "ChatGPT/Codex",
                gemini: "Gemini",
                openrouter: "OpenRouter",
            }[id],
            installed: true,
            accounts: [],
            asksBeforeEachStep: false,
            ...more,
        });
        const kWork = {
            id: "C:\\work",
            email: "ann@work.org",
            plan: "plus",
            offersGoodModel: true,
        };
        const kHome = {
            id: "C:\\home",
            email: "ann@home.org",
            plan: "free",
            offersGoodModel: true,
        };

        // What Bloom finds, which a test can change before Bloom looks again.
        let found: IAiAssistantInfo[];
        let tellSetup: (data: unknown) => void;
        let tellDescribed: () => void;

        const kNoModels = { models: [], model: "", thinking: "" };
        const kModels: IAiModels = {
            models: [
                {
                    id: "big",
                    name: "Big",
                    description: "For hard work",
                    thinkingLevels: ["low", "max"],
                },
            ],
            model: "big",
            thinking: "low",
        };

        const showSettings = (
            assistants: IAiAssistantInfo[],
            models: IAiModels = kNoModels,
            status: AiChatStatus = "idle",
        ) => {
            found = assistants;
            vi.useFakeTimers();
            vi.spyOn(bloomApi, "useApiBoolean").mockReturnValue([
                false,
                vi.fn(),
            ]);
            vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
                if (url.startsWith("aiChat/assistants"))
                    callback({ data: found } as never);
            });
            vi.spyOn(
                webSockets,
                "useSubscribeToWebSocketForObject",
            ).mockImplementation((_context, event, listener) => {
                if (event === "described")
                    tellDescribed = listener as () => void;
                else tellSetup = listener as (data: unknown) => void;
            });
            const post = vi
                .spyOn(bloomApi, "postString")
                .mockImplementation(() => undefined as never);
            const postJson = vi
                .spyOn(bloomApi, "postJson")
                .mockImplementation(() => undefined as never);
            const choose = vi.fn();
            const page = show(
                <AiChatSettings
                    readiness={kReady}
                    chosen="codex"
                    chosenAccount={kWork.id}
                    models={models}
                    status={status}
                    choose={choose}
                />,
            );
            const radios = () =>
                Array.from(
                    page.querySelectorAll<HTMLInputElement>(
                        'input[type="radio"]',
                    ),
                );
            const find = (testId: string) =>
                page.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
            return { page, post, postJson, choose, radios, find };
        };
        afterEach(() => {
            vi.useRealTimers();
        });

        it("has one for each account, and one for each AI without an account, which cannot be chosen", () => {
            const { page, radios } = showSettings([
                assistant("claude", { installed: false }),
                assistant("codex", { accounts: [kWork, kHome] }),
                assistant("gemini"),
            ]);
            expect(radios().map((r) => [r.checked, r.disabled])).toEqual([
                [false, true],
                [true, false],
                [false, false],
                [false, true],
            ]);
            // A person who cannot see the card hears which account it is.
            expect(radios()[2].labels![0].textContent).toContain(
                "ann@home.org · Free plan",
            );
            expect(page.querySelector('[role="radiogroup"]')).not.toBeNull();
        });

        it.each<[AiAssistantId, string | undefined, string]>([
            ["claude", "team", "Anthropic"],
            ["codex", "plus", "OpenAI"],
            ["codex", "free", "OpenAI"],
            ["gemini", "pro", "Google"],
            [
                "gemini",
                "free",
                "Google. The free plan is enough for a few jobs a week.",
            ],
            // Such as an account with a key, which may have no plan at all.
            ["claude", undefined, "Anthropic. Needs a paid Claude plan."],
        ])(
            "of %s with the plan %s does not say what the person needs to begin",
            (id, plan, expected) => {
                const { find } = showSettings([
                    assistant(id, {
                        accounts: [
                            {
                                id: "",
                                email: "ann@home.org",
                                plan,
                                offersGoodModel: true,
                            },
                        ],
                    }),
                ]);
                const lines = find(`ai-chat-card-${id}`)!.querySelectorAll(
                    "label > div > div",
                );
                expect(lines[lines.length - 1].textContent).toBe(expected);
            },
        );

        it("without an account says what the person needs to begin", () => {
            const { find } = showSettings([assistant("codex")]);
            expect(find("ai-chat-card-codex")!.textContent).toContain(
                "OpenAI. Needs a paid ChatGPT plan.",
            );
        });

        it("says why the free plan is not enough, until it knows the plan", () => {
            const { find } = showSettings([assistant("codex")]);
            expect(find("ai-chat-info")).not.toBeNull();
        });

        it("does not say so to somebody who has a plan", () => {
            const { find } = showSettings([
                assistant("codex", { accounts: [kWork] }),
            ]);
            expect(find("ai-chat-card-codex")).not.toBeNull();
            expect(find("ai-chat-info")).toBeNull();
        });

        it("tells the choice when it has settled, and not each card that the arrow keys pass", () => {
            const { choose, radios } = showSettings([
                assistant("claude", { accounts: [kHome] }),
                assistant("codex", { accounts: [kWork, kHome] }),
            ]);
            act(() => radios()[0].click());
            expect(radios()[0].checked).toBe(true);
            act(() => radios()[2].click());
            expect(radios()[2].checked).toBe(true);
            expect(choose).not.toHaveBeenCalled();

            act(() => vi.runAllTimers());

            expect(choose.mock.calls).toEqual([["codex", kHome.id]]);
        });

        const findModels = (page: HTMLElement) =>
            page.querySelector('[data-testid="ai-chat-model"]');
        const kTwo = [
            assistant("claude", { accounts: [kHome] }),
            assistant("codex", { accounts: [kWork] }),
        ];

        it("holds the choice of models when it is chosen, and says so while Bloom does not know them yet", () => {
            const { page, radios, find } = showSettings(kTwo, kModels);
            const codex = find("ai-chat-card-codex")!;
            expect(codex.contains(findModels(page))).toBe(true);
            expect(codex.textContent).toContain("For hard work");

            act(() => radios()[0].click());
            // Those that we have are not Claude's.
            const ofClaude = find("ai-chat-card-claude")!.querySelector(
                '[role="group"]',
            )!;
            expect(ofClaude.getAttribute("aria-busy")).toBe("true");
            expect(ofClaude.textContent).toContain(
                "Asking Claude Code for its models",
            );
            act(() => vi.runAllTimers());
            expect(
                page.querySelectorAll('[data-testid="ai-chat-model"]').length,
            ).toBe(1);
        });

        it("does not wait for the models of an AI that could not start", () => {
            const { page } = showSettings(kTwo, kNoModels, "off");
            expect(findModels(page)).toBeNull();
        });

        it("is not chosen by a click or a key in the choice of models", () => {
            const { page, choose, radios } = showSettings(kTwo, kModels);
            const box = page.querySelector<HTMLElement>(
                '[data-testid="ai-chat-thinking"] [role="combobox"]',
            )!;
            act(() => {
                box.focus();
                box.dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true, button: 0 }),
                );
                box.click();
            });
            const option =
                document.querySelector<HTMLElement>('[role="option"]')!;
            act(() => {
                option.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        key: "ArrowUp",
                        bubbles: true,
                    }),
                );
                vi.advanceTimersByTime(5000);
            });
            expect(choose).not.toHaveBeenCalled();
            expect(radios().map((r) => r.checked)).toEqual([false, true]);
            // A click on the label chooses the card.
            expect(box.closest("label")).toBeNull();
        });

        it("tells the choice at once when the person leaves the settings", () => {
            const { choose, radios } = showSettings([
                assistant("claude", { accounts: [kHome] }),
                assistant("codex", { accounts: [kWork] }),
            ]);
            act(() => radios()[0].click());
            act(() => root!.unmount());
            root = undefined;
            act(() => vi.runAllTimers());
            expect(choose.mock.calls).toEqual([["claude", kHome.id]]);
        });

        it("offers to install, and then to sign in", () => {
            const { post, postJson, find } = showSettings([
                assistant("claude", { installed: false }),
                assistant("gemini"),
            ]);
            act(() => find("ai-chat-install-claude")!.click());
            expect(post.mock.calls).toEqual([["aiChat/install", "claude"]]);
            act(() => find("ai-chat-sign-in-gemini")!.click());
            expect(postJson.mock.calls).toEqual([
                ["aiChat/signIn", { assistant: "gemini", account: null }],
            ]);
        });

        it.each([true, false])(
            "of an account can be chosen only if its models are good enough: %s",
            (isGood) => {
                const { page, radios, find } = showSettings([
                    assistant("codex", {
                        accounts: [
                            kWork,
                            { ...kHome, offersGoodModel: isGood },
                        ],
                    }),
                ]);
                expect(radios()[1].disabled).toBe(!isGood);
                const other = find("ai-chat-other-account-codex");
                expect(!!other).toBe(!isGood);
                if (isGood) return;
                expect(page.textContent).toContain(
                    "come with the free plan are not good enough for working on books. You need a paid ChatGPT plan.",
                );
            },
        );

        it("says that another account replaces this one before it lets the person sign in, also when they try again", () => {
            const { page, postJson, find } = showSettings([
                assistant("codex", {
                    accounts: [{ ...kHome, offersGoodModel: false }],
                }),
            ]);
            const kWarning = "This replaces ann@home.org in Codex";
            const click = (testId: string) => act(() => find(testId)!.click());
            const kSignIn = [
                "aiChat/signIn",
                { assistant: "codex", account: kHome.id },
            ];

            click("ai-chat-other-account-codex");
            expect(page.textContent).toContain(kWarning);
            click("ai-chat-keep-account-codex");
            expect(page.textContent).not.toContain(kWarning);
            expect(postJson).not.toHaveBeenCalled();

            click("ai-chat-other-account-codex");
            click("ai-chat-replace-account-codex");
            expect(postJson.mock.calls).toEqual([kSignIn]);

            act(() =>
                tellSetup({
                    id: "codex",
                    setup: { step: "signingIn", problem: "Not finished." },
                }),
            );
            expect(page.textContent).not.toContain(kWarning);
            click("ai-chat-try-again-codex");
            expect(page.textContent).toContain(kWarning);
            expect(postJson.mock.calls).toEqual([kSignIn]);
            click("ai-chat-replace-account-codex");
            expect(postJson.mock.calls).toEqual([kSignIn, kSignIn]);
        });

        it("does not blame the free plan for the weak models of another plan", () => {
            const { page } = showSettings([
                assistant("codex", {
                    accounts: [
                        { ...kWork, plan: "go", offersGoodModel: false },
                    ],
                }),
            ]);
            expect(page.textContent).toContain(
                "models that this account offers are not good enough",
            );
        });

        it.each([true, false])(
            "of the account in use is chosen only if its models are good enough: %s",
            (isGood) => {
                const { radios } = showSettings([
                    assistant("codex", {
                        accounts: [{ ...kWork, offersGoodModel: isGood }],
                    }),
                ]);
                expect([radios()[0].checked, radios()[0].disabled]).toEqual([
                    isGood,
                    !isGood,
                ]);
            },
        );

        it("of a slow program says that Bloom is still checking, and corrects itself", () => {
            const { page, find, radios } = showSettings([
                assistant("codex", { whyUnknown: "checking" }),
            ]);
            expect(page.textContent).toContain("Still checking");
            expect(find("ai-chat-sign-in-codex")).toBeNull();

            found = [assistant("codex", { accounts: [kWork] })];
            act(() => tellDescribed());

            expect(page.textContent).not.toContain("Still checking");
            expect(radios()[0].checked).toBe(true);
        });

        it("of a program that never answered does not claim that nobody is signed in", () => {
            const { page, find } = showSettings([
                assistant("codex", { whyUnknown: "didNotAnswer" }),
            ]);
            expect(page.textContent).toContain("did not answer");
            expect(find("ai-chat-sign-in-codex")).not.toBeNull();
        });

        describe("of OpenRouter", () => {
            const withCredit = (credit?: IAiCredit) =>
                assistant("openrouter", {
                    accounts: credit
                        ? [{ id: "", offersGoodModel: true, credit }]
                        : [],
                });
            const kBoth: IAiCredit = {
                keyLimit: 5,
                keyLeft: 1.5,
                keyReset: "daily",
                accountTotal: 20,
                accountLeft: 8,
                runsOutFirst: "key",
            };

            it.each<[string, IAiCredit | undefined, boolean, string]>([
                ["there is no key", undefined, false, "a key"],
                ["both have enough", kBoth, true, "key’s limit will stop"],
                [
                    "the account has less",
                    { ...kBoth, accountLeft: 1, runsOutFirst: "account" },
                    true,
                    "account’s credit will stop",
                ],
                [
                    "the key's limit is used up",
                    { ...kBoth, keyLeft: 0, isUsedUp: true },
                    false,
                    "limit of this key is used up",
                ],
                [
                    "the account has nothing left",
                    {
                        ...kBoth,
                        accountLeft: 0,
                        runsOutFirst: "account",
                        isUsedUp: true,
                    },
                    false,
                    "account has no credit left",
                ],
                [
                    "the key has no limit",
                    { ...kBoth, keyLimit: null, keyLeft: null },
                    true,
                    "None set",
                ],
                [
                    "the key is wrong",
                    { problem: "wrongKey" },
                    false,
                    "does not accept this key",
                ],
                [
                    "OpenRouter cannot be reached",
                    { problem: "unreachable" },
                    true,
                    "could not reach OpenRouter",
                ],
            ])("when %s", (_when, credit, canBeChosen, expectedText) => {
                const { page, radios, find } = showSettings([
                    withCredit(credit),
                ]);
                expect(radios()[0].disabled).toBe(!canBeChosen);
                expect(page.textContent).toContain(expectedText);
                expect(
                    page.textContent!.includes("Uses your OpenRouter key"),
                ).toBe(canBeChosen);
                // It offers to connect only if nothing else helps.
                expect(
                    find("ai-chat-connect-openrouter")!.textContent!.includes(
                        "Connect",
                    ),
                ).toBe(!credit || credit.problem === "wrongKey");
            });

            it.each([
                ["key", "https://openrouter.ai/settings/keys"],
                ["account", "https://openrouter.ai/settings/credits"],
            ])(
                "opens the page where the person can change the limit of the %s",
                (runsOutFirst, url) => {
                    const { post, find } = showSettings([
                        withCredit({
                            ...kBoth,
                            runsOutFirst: runsOutFirst as "key" | "account",
                        }),
                    ]);
                    act(() => find("ai-chat-more-credit")!.click());
                    expect(post.mock.calls).toEqual([["link", url]]);
                },
            );

            it.each<[string, IAiCredit | undefined]>([
                ["there is no key", undefined],
                ["there is a good key", kBoth],
            ])(
                "when %s, leads to the settings, and has Bloom use OpenRouter once it is connected there",
                async (_when, credit) => {
                    const { postJson, find } = showSettings([
                        withCredit(credit),
                    ]);
                    const openSettings = catchOpeningOfSettings();
                    const accepted = { problem: null, amountLeft: null };
                    // The person connects without this button.
                    await closeSettings(accepted);
                    const button = find("ai-chat-connect-openrouter")!;
                    act(() => button.click());
                    expect(openSettings.mock.calls).toEqual([
                        ["advanced", "OpenRouter"],
                    ]);
                    await closeSettings();
                    expect(postJson).not.toHaveBeenCalled();

                    act(() => button.click());
                    await closeSettings(accepted);
                    expect(postJson.mock.calls).toEqual([
                        [
                            "aiChat/signIn",
                            { assistant: "openrouter", account: null },
                        ],
                    ]);
                },
            );

            it("installs the program first", () => {
                const { post, find } = showSettings([
                    assistant("openrouter", { installed: false }),
                ]);
                expect(find("ai-chat-connect-openrouter")).toBeNull();
                act(() => find("ai-chat-install-openrouter")!.click());
                expect(post.mock.calls).toEqual([
                    ["aiChat/install", "openrouter"],
                ]);
            });
        });

        it("has Bloom ask the programs anew when the settings open", () => {
            showSettings([assistant("codex")]);
            expect(
                vi
                    .mocked(bloomApi.get)
                    .mock.calls.map((call) => call[0])
                    .filter((url) => url.startsWith("aiChat/assistants")),
            ).toEqual(["aiChat/assistants?again=true"]);
        });

        it("goes from Install to Sign in to a card that can be chosen, as Bloom tells how far it is", () => {
            const { page, post, postJson, radios, find } = showSettings([
                assistant("gemini", { installed: false }),
            ]);
            const tell = (setup: IAiSetup | null) =>
                act(() => tellSetup({ id: "gemini", setup }));

            tell({ step: "installing", progress: 0.42 });
            expect(page.textContent).toContain("42%");
            expect(find("ai-chat-install-gemini")).toBeNull();
            act(() => find("ai-chat-cancel-gemini")!.click());
            expect(post).toHaveBeenLastCalledWith(
                "aiChat/cancelSetup",
                "gemini",
            );

            tell({ step: "installing", problem: "The disk is full." });
            expect(page.textContent).toContain("The disk is full.");
            act(() => find("ai-chat-try-again-gemini")!.click());
            expect(post).toHaveBeenLastCalledWith("aiChat/install", "gemini");

            found = [assistant("gemini")];
            tell(null);
            expect(find("ai-chat-sign-in-gemini")).not.toBeNull();

            tell({ step: "signingIn" });
            expect(page.textContent).toContain("Waiting for you");
            expect(find("ai-chat-cancel-gemini")).not.toBeNull();

            tell({ step: "signingIn", problem: "You are not signed in yet." });
            act(() => find("ai-chat-try-again-gemini")!.click());
            expect(postJson).toHaveBeenLastCalledWith("aiChat/signIn", {
                assistant: "gemini",
                account: null,
            });

            found = [
                assistant("gemini", {
                    accounts: [{ id: "", offersGoodModel: true }],
                }),
            ];
            tell(null);
            expect(radios().map((r) => r.disabled)).toEqual([false]);
        });
    });
});

// Returns what the page does with each event that Bloom sends, by the id of the event, so that a test can send one.
function catchWebSocketListeners() {
    const listeners: Record<string, (data: unknown) => void> = {};
    vi.spyOn(webSockets, "useSubscribeToWebSocketForObject").mockImplementation(
        (_context, event, listener) => {
            listeners[event] = listener as (data: unknown) => void;
        },
    );
    return listeners;
}

it("shows the AI that Bloom starts a new conversation with", () => {
    const listeners = catchWebSocketListeners();
    const old = {
        assistant: "claude",
        readiness: kReady,
        status: "idle",
        messages: [{ id: "a" }],
    };
    vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
        callback({ data: old } as never),
    );
    const Shower: React.FunctionComponent = () => {
        const conversation = useAiChatConversation();
        return (
            <>
                {conversation?.assistant} {conversation?.messages.length}
            </>
        );
    };
    const page = show(<Shower />);
    expect(page.textContent).toBe("claude 1");
    act(() =>
        listeners["conversationStarted"]({ assistant: "codex", messages: [] }),
    );
    expect(page.textContent).toBe("codex 0");
});

it("knows the previous chat only until Bloom shows another", () => {
    const listeners = catchWebSocketListeners();
    vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
        callback({ data: {} } as never),
    );
    const Shower: React.FunctionComponent = () => (
        <>{useAiChatConversation()?.previousChat?.name}</>
    );
    const page = show(<Shower />);
    const startChat = (previousChat: IPreviousChat | null) =>
        act(() =>
            listeners["conversationStarted"]({ messages: [], previousChat }),
        );
    startChat({ id: "1", name: "Blue cat" });
    expect(page.textContent).toBe("Blue cat");
    startChat(null);
    expect(page.textContent).toBe("");
});

it("knows what the AI does only until it says something or stops", () => {
    const listeners = catchWebSocketListeners();
    vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
        callback({ data: { messages: [] } } as never),
    );
    const Shower: React.FunctionComponent = () => (
        <>{useAiChatConversation()?.activity?.words}</>
    );
    const page = show(<Shower />);
    for (const [event, data] of [
        ["message", { message: { id: "a" } }],
        ["status", { status: "idle" }],
    ] as const) {
        act(() => listeners["activity"]({ words: "Looking at pictures" }));
        expect(page.textContent).toBe("Looking at pictures");
        act(() => listeners[event](data));
        expect(page.textContent).toBe("");
    }
});

it("forgets the models of the other AI when Bloom starts a new conversation", () => {
    const listeners = catchWebSocketListeners();
    vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
        callback({ data: { models: { models: [{ id: "big" }] } } } as never),
    );
    const Shower: React.FunctionComponent = () => (
        <>{useAiChatConversation()?.models.models.length}</>
    );
    const page = show(<Shower />);
    expect(page.textContent).toBe("1");
    act(() =>
        listeners["conversationStarted"]({ assistant: "codex", messages: [] }),
    );
    expect(page.textContent).toBe("0");
});

it("shows the choice of AIs, and why, when Bloom cannot use the one that the person chose", () => {
    const listeners = catchWebSocketListeners();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
    vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
        if (url === "aiChat/conversation")
            callback({
                data: {
                    assistant: "codex",
                    readiness: kReady,
                    account: "",
                    status: "starting",
                    messages: [],
                    usage: [],
                    models: { models: [], model: "", thinking: "" },
                    inTeamCollection: false,
                },
            } as never);
    });
    vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
        visible: true,
        enabled: true,
    } as featureStatus.FeatureStatus);
    setAiChatOpen(true);
    const page = show(<AiChatSidebar />);
    expect(page.querySelector('[role="alert"]')).toBeNull();
    act(() =>
        listeners["conversationStarted"]({
            assistant: "",
            account: null,
            notice: "Please choose another.",
            messages: [],
        }),
    );
    act(() =>
        listeners["readiness"]({ ...kReady, hasAi: false, isSetUp: false }),
    );
    expect(page.querySelector('[role="alert"]')!.textContent).toBe(
        "Please choose another.",
    );
    expect(
        page.querySelector('[data-testid="ai-chat-title"]')!.textContent,
    ).toBe("Set up the Assistant");
});

describe("setting up the Assistant", () => {
    const kNothing: IAiReadiness = {
        ...kReady,
        hasHelperPrograms: false,
        hasAi: false,
        isSetUp: false,
    };
    const kNoAi: IAiReadiness = { ...kReady, hasAi: false, isSetUp: false };
    const kHelpersGone: IAiReadiness = {
        ...kReady,
        hasHelperPrograms: false,
        isSetUp: false,
    };

    const showSidebar = (readiness: IAiReadiness) => {
        const listeners: Record<string, (data: unknown) => void> = {};
        vi.spyOn(
            webSockets,
            "useSubscribeToWebSocketForObject",
        ).mockImplementation((_context, event, listener) => {
            listeners[event] = listener as (data: unknown) => void;
        });
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        vi.spyOn(bloomApi, "useApiBoolean").mockReturnValue([false, vi.fn()]);
        const postString = vi
            .spyOn(bloomApi, "postString")
            .mockImplementation(() => undefined as never);
        const postJson = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
            if (url === "aiChat/conversation")
                callback({
                    data: {
                        assistant: readiness.hasAi ? "claude" : "",
                        account: readiness.hasAi ? "" : null,
                        readiness,
                        status: "off",
                        messages: [],
                        usage: [],
                        models: { models: [], model: "", thinking: "" },
                        inTeamCollection: false,
                    },
                } as never);
            if (url.startsWith("aiChat/assistants"))
                callback({
                    data: [
                        {
                            id: "claude",
                            name: "Claude Code",
                            installed: true,
                            accounts: [{ id: "", offersGoodModel: true }],
                        },
                        {
                            id: "gemini",
                            name: "Gemini",
                            installed: false,
                            accounts: [],
                        },
                    ],
                } as never);
        });
        vi.spyOn(featureStatus, "useGetFeatureStatus").mockReturnValue({
            visible: true,
            enabled: true,
        } as featureStatus.FeatureStatus);
        setAiChatOpen(true);
        const page = show(<AiChatSidebar />);
        const find = (testId: string) =>
            page.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
        return {
            page,
            find,
            click: (testId: string) => act(() => find(testId)!.click()),
            tellReadiness: (data: IAiReadiness) =>
                act(() => listeners["readiness"](data)),
            postString,
            // The chats that it opened, each of which starts an AI.
            opened: () =>
                postJson.mock.calls.filter((c) => c[0] === "aiChat/openChat"),
        };
    };

    it.each<[string, IAiReadiness, boolean, boolean, boolean]>([
        ["nothing is there", kNothing, true, false, false],
        ["an AI is missing", kNoAi, false, true, true],
        ["the helper programs have gone", kHelpersGone, true, true, false],
    ])(
        "when %s, shows only the settings, with what the person can do now",
        async (_, readiness, offersDownload, canChooseAi, canCopyPrompt) => {
            const { page, find, opened } = showSidebar(readiness);

            expect(find("ai-chat-title")!.textContent).toBe(
                "Set up the Assistant",
            );
            expect(!!find("ai-chat-download-helpers")).toBe(offersDownload);
            const radio = page.querySelector<HTMLInputElement>(
                '[data-testid="ai-chat-card-claude"] input',
            )!;
            expect(radio.disabled).toBe(!canChooseAi);
            expect(!!find("ai-chat-install-gemini")).toBe(canChooseAi);
            expect(find("ai-chat-copy-prompt")!.disabled).toBe(!canCopyPrompt);

            // There is no way to the chat, but the person can close the panel.
            expect(find("ai-chat-start")!.disabled).toBe(true);
            for (const way of [
                "ai-chat-back",
                "ai-chat-input",
                "ai-chat-list-button",
                "ai-chat-new",
            ])
                expect(find(way), way).toBeNull();
            expect(opened()).toEqual([]);
            act(() =>
                page
                    .querySelector<HTMLElement>('button[title="Close"]')!
                    .click(),
            );
            await vi.waitFor(() => expect(find("ai-chat-sidebar")).toBeNull());
        },
    );

    it("downloads the helper programs, and can stop that and try it again", () => {
        const { page, find, click, tellReadiness, postString } =
            showSidebar(kNothing);
        const tell = (setup: Partial<IAiSetup> | null) =>
            tellReadiness({
                ...kNothing,
                helperProgramsSetup: setup && { step: "installing", ...setup },
            });
        click("ai-chat-download-helpers");
        expect(postString.mock.calls.pop()).toEqual([
            "aiChat/install",
            "helperPrograms",
        ]);

        tell({ progress: 0.45 });
        expect(find("ai-chat-download-helpers")).toBeNull();
        expect(find("ai-chat-part-1")!.textContent).toContain("45%");
        click("ai-chat-cancel-helpers");
        expect(postString.mock.calls.pop()).toEqual([
            "aiChat/cancelSetup",
            "helperPrograms",
        ]);

        tell({ problem: "It did not work." });
        expect(page.querySelector('[role="alert"]')!.textContent).toBe(
            "It did not work.",
        );
        expect(find("ai-chat-cancel-helpers")).toBeNull();
        click("ai-chat-download-helpers");
        expect(postString.mock.calls.pop()).toEqual([
            "aiChat/install",
            "helperPrograms",
        ]);

        tellReadiness(kNoAi);
        expect(find("ai-chat-download-helpers")).toBeNull();
        expect(find("ai-chat-start")!.disabled).toBe(true);
    });

    it("starts the AI when all is there, and goes to the chat only when the person clicks", () => {
        const { find, click, tellReadiness, opened } = showSidebar(kNoAi);
        expect(opened()).toEqual([]);

        tellReadiness(kReady);

        expect(opened().length).toBe(1);
        expect(find("ai-chat-input")).toBeNull();
        expect(find("ai-chat-title")!.textContent).toBe("Set up the Assistant");
        click("ai-chat-start");
        expect(find("ai-chat-input")).not.toBeNull();
        expect(find("ai-chat-start")).toBeNull();
    });

    it("takes the place of the chat when Bloom finds that something has gone", () => {
        const { find, tellReadiness } = showSidebar(kReady);
        expect(find("ai-chat-input")).not.toBeNull();
        tellReadiness(kHelpersGone);
        expect(find("ai-chat-input")).toBeNull();
        expect(find("ai-chat-start")!.disabled).toBe(true);
    });
});

describe("AiChatComposer", () => {
    it.each<[AiChatStatus, boolean, boolean, string]>([
        ["idle", true, true, ""],
        ["starting", true, true, ""],
        // Bloom could not save the page, so it did not take the message.
        ["idle", false, true, "hello"],
        ["off", true, false, "hello"],
    ])(
        "while the AI is %s and Bloom's answer is %s: sends %s, keeps '%s'",
        async (status, taken, sends, kept) => {
            const post = vi
                .spyOn(bloomApi, "postJson")
                .mockResolvedValue({ data: taken } as never);
            const page = show(<AiChatComposer status={status} />);
            const input = page.querySelector("textarea")!;
            act(() => {
                // React notices a change only through the element's own setter.
                Object.getOwnPropertyDescriptor(
                    HTMLTextAreaElement.prototype,
                    "value",
                )!.set!.call(input, "hello");
                input.dispatchEvent(new Event("input", { bubbles: true }));
            });
            await act(async () => {
                input.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        key: "Enter",
                        bubbles: true,
                    }),
                );
            });
            expect(post.mock.calls.length).toBe(sends ? 1 : 0);
            expect(input.value).toBe(kept);
        },
    );
});

function type(page: HTMLElement, text: string) {
    const input = page.querySelector("textarea")!;
    act(() => {
        // React notices a change only through the element's own setter.
        Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
        )!.set!.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

const Composer: React.FunctionComponent<{ status: AiChatStatus }> = (props) => (
    <AiChatComposer status={props.status} />
);

describe("a chat about the selected book", () => {
    const examples = (page: HTMLElement) =>
        Array.from(
            page.querySelectorAll<HTMLElement>(
                '[data-testid="ai-chat-example"]',
            ),
        );
    const groups = (page: HTMLElement) =>
        Array.from(
            page.querySelectorAll<HTMLElement>(
                '[data-testid="ai-chat-example-group"]',
            ),
        );
    const openStates = (page: HTMLElement) =>
        groups(page).map((group) => group.getAttribute("aria-expanded"));
    const selectedBook = (page: HTMLElement) =>
        page.querySelector('[data-testid="ai-chat-selected-book"]')
            ?.textContent;

    const showChat = (messages: IAiChatMessage[] = []) => {
        const postJson = vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue({ data: true } as never);
        vi.spyOn(bloomApi, "get").mockImplementation((url, callback) => {
            expect(url).toBe("app/selectedBookInfo");
            callback({ data: { id: "cat", title: "The Cat" } } as never);
        });
        let select: (book: { id?: string; title?: string }) => void;
        vi.spyOn(
            webSockets,
            "useSubscribeToWebSocketForObjectInMessageParam",
        ).mockImplementation((_context, _event, listener) => {
            select = listener as typeof select;
        });
        // jsdom has none.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        const element = (shown: IAiChatMessage[]) => (
            <>
                <AiChatMessages
                    conversation={{
                        assistant: "claude",
                        readiness: kReady,
                        account: "",
                        status: "idle",
                        messages: shown,
                        usage: [],
                        models: {
                            assistant: "claude",
                            models: [],
                            model: "",
                            thinking: "",
                        },
                        inTeamCollection: false,
                    }}
                />
                <SelectedBook />
                <AiChatComposer status="idle" />
            </>
        );
        return {
            page: show(element(messages)),
            postJson,
            select: (book: { id?: string; title?: string }) =>
                act(() => select(book)),
            showMessages: (shown: IAiChatMessage[]) =>
                act(() => root!.render(element(shown))),
        };
    };

    it.each([
        ["an empty box", "", ""],
        ["what the person has typed", "Please", "Please\n"],
    ])(
        "puts the example that the person clicks after %s, and does not send it",
        (_, typed, before) => {
            const { page, postJson } = showChat();
            const input = page.querySelector("textarea")!;
            type(page, typed);
            input.blur();
            act(() => groups(page)[0].click());
            const example = examples(page)[1];

            act(() => example.click());

            const expected = before + example.textContent;
            expect(input.value).toBe(expected);
            expect(document.activeElement).toBe(input);
            expect(input.selectionStart).toBe(expected.length);
            expect(postJson).not.toHaveBeenCalled();
            type(page, "");
        },
    );

    it("shows the examples of the one group that the person opens", () => {
        const { page } = showChat();
        expect(openStates(page)).toEqual(["false", "false", "false"]);
        expect(examples(page)).toEqual([]);
        const shown = () => examples(page).map((e) => e.textContent);

        act(() => groups(page)[0].click());
        expect(openStates(page)).toEqual(["true", "false", "false"]);
        expect(shown()).toEqual(kAiChatExampleGroups[0].examples);

        vi.useFakeTimers();
        try {
            act(() => groups(page)[2].click());
            // The group that closes keeps its examples until it has finished closing.
            act(() => vi.runAllTimers());
        } finally {
            vi.useRealTimers();
        }
        expect(openStates(page)).toEqual(["false", "false", "true"]);
        expect(shown()).toEqual(kAiChatExampleGroups[2].examples);
    });

    it("offers the examples only until it has a message", () => {
        const { page, showMessages } = showChat();
        expect(groups(page).length).toBeGreaterThan(0);
        showMessages([{ id: "a", kind: "person", text: "Hello", images: [] }]);
        expect(groups(page)).toEqual([]);
    });

    it("names the book that is selected now, also in an old chat", () => {
        const { page, select } = showChat([
            { id: "a", kind: "person", text: "Hello", images: [] },
        ]);
        expect(selectedBook(page)).toBe("About: The Cat");
        select({ id: "dog", title: "The Dog" });
        expect(selectedBook(page)).toBe("About: The Dog");
        select({});
        expect(selectedBook(page)).toBeUndefined();
    });
});

describe("what the person has typed and not sent", () => {
    it("is still there when the composer comes back", () => {
        type(show(<Composer status="idle" />), "not yet");
        act(() => root!.unmount());
        const page = show(<Composer status="idle" />);
        expect(page.querySelector("textarea")!.value).toBe("not yet");
        type(page, "");
    });

    it("goes to Bloom when the person stops typing for a moment, and is not added again when Bloom gives it back", () => {
        vi.useFakeTimers();
        try {
            const post = vi
                .spyOn(bloomApi, "postJson")
                .mockImplementation(() => undefined as never);
            const page = show(<Composer status="idle" />);
            type(page, "not");
            type(page, "not yet");
            act(() => vi.runAllTimers());
            expect(post).toHaveBeenCalledTimes(1);
            const [url, sent] = post.mock.calls[0];
            expect(url).toBe("aiChat/unsent");
            expect(sent).toMatchObject({ text: "not yet", images: [] });

            act(() => root!.unmount());
            const later = show(
                <AiChatComposer status="idle" unsent={sent as IUnsent} />,
            );
            expect(later.querySelector("textarea")!.value).toBe("not yet");
            type(later, "");
        } finally {
            vi.useRealTimers();
        }
    });

    it("has what no AI got before it, once", () => {
        const showWithUnsent = (id: string) => {
            const page = show(
                <AiChatComposer
                    status="idle"
                    unsent={{
                        id,
                        text: "Make it blue",
                        images: ["data:image/png;base64,AAEC"],
                    }}
                />,
            );
            return {
                page,
                text: page.querySelector("textarea")!.value,
                pictures: page.querySelectorAll("img").length,
            };
        };
        type(show(<Composer status="idle" />), "and bigger");
        act(() => root!.unmount());
        const first = showWithUnsent("a");
        expect(first.text).toBe("Make it blue\n\nand bigger");
        expect(first.pictures).toBe(1);

        type(first.page, "something else");
        act(() => root!.unmount());
        const second = showWithUnsent("a");
        expect(second.text).toBe("something else");
        expect(second.pictures).toBe(1);

        type(second.page, "");
        act(() =>
            second.page
                .querySelector<HTMLElement>('[aria-label="Remove picture"]')!
                .click(),
        );
    });

    it("takes back what no AI got also while it shows", () => {
        const page = show(<AiChatComposer status="off" />);
        type(page, "and bigger");
        act(() =>
            root!.render(
                <AiChatComposer
                    status="starting"
                    unsent={{ id: "b", text: "Make it blue", images: [] }}
                />,
            ),
        );
        expect(page.querySelector("textarea")!.value).toBe(
            "Make it blue\n\nand bigger",
        );
        type(page, "");
    });

    it.each([true, false])(
        "comes back if Bloom refuses it after the composer has gone (another has come already: %s)",
        async (anotherHasCome) => {
            let answer: (result: unknown) => void;
            vi.spyOn(bloomApi, "postJson").mockReturnValue(
                new Promise((resolve) => (answer = resolve)) as never,
            );
            let page = show(<Composer status="idle" />);
            type(page, "hello");
            act(() =>
                page.querySelector<HTMLElement>('[aria-label="Send"]')!.click(),
            );
            expect(page.querySelector("textarea")!.value).toBe("");
            act(() => root!.unmount());
            if (anotherHasCome) page = show(<Composer status="idle" />);
            await act(async () => answer({ data: false }));
            if (!anotherHasCome) page = show(<Composer status="idle" />);
            expect(page.querySelector("textarea")!.value).toBe("hello");
            type(page, "");
        },
    );

    it("does not take Stop away while the AI works", () => {
        const page = show(<Composer status="working" />);
        const buttons = () =>
            Array.from(page.querySelectorAll("button")).map((b) => b.title);
        type(page, "");
        expect(buttons()).toEqual(["Stop"]);
        type(page, "and also this");
        expect(buttons()).toEqual(["Stop", "Send"]);
        type(page, "");
    });
});

describe("AiChatUsage", () => {
    it("shows nothing for an account without limits", () => {
        expect(show(<AiChatUsage usage={[]} />).textContent).toBe("");
    });

    it("counts a limit that has started over since we asked as unused", () => {
        const hour = 60 * 60 * 1000;
        const page = show(
            <AiChatUsage
                usage={[
                    {
                        minutes: 300,
                        percentUsed: 80,
                        resetsAt: Date.now() - hour,
                    },
                    {
                        minutes: 7 * 24 * 60,
                        percentUsed: 16.6,
                        resetsAt: Date.now() + hour,
                    },
                ]}
            />,
        );
        expect(page.textContent).toBe(
            "5-hour limit0% usedWeekly limit17% used",
        );
    });
});

describe("OpenRouterCreditInChat", () => {
    const credit: IAiCredit = {
        keyLimit: 5,
        keyLeft: 4,
        accountTotal: 200,
        accountLeft: 2,
    };

    it.each([
        ["account" as const, "Your whole OpenRouter accountUS$2.00"],
        ["key" as const, "This key’s limitUS$4.00"],
    ])("shows only what runs out first: %s", (runsOutFirst, expected) => {
        const page = show(
            <OpenRouterCreditInChat credit={{ ...credit, runsOutFirst }} />,
        );
        expect(page.textContent).toContain(expected);
        expect(page.textContent!.match(/left of/g)!.length).toBe(1);
    });

    it("shows nothing when Bloom could not ask", () => {
        const page = show(
            <OpenRouterCreditInChat credit={{ problem: "unreachable" }} />,
        );
        expect(page.textContent).toBe("");
    });
});

describe("AiChatModelChooser", () => {
    it("keeps the thinking level only if the new model has it", () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockImplementation(() => undefined as never);
        const model = (id: string, thinkingLevels: string[]) => ({
            id,
            name: id,
            description: "",
            thinkingLevels,
        });
        const page = show(
            <AiChatModelChooser
                name="Claude Code"
                models={{
                    models: [
                        model("big", ["low", "max"]),
                        model("same", ["low", "max"]),
                        model("small", ["low", "medium"]),
                    ],
                    model: "big",
                    thinking: "max",
                }}
            />,
        );
        const choose = (name: string) => {
            act(() => {
                page.querySelector('[role="combobox"]')!.dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true, button: 0 }),
                );
            });
            const option = Array.from(
                document.querySelectorAll<HTMLElement>('[role="option"]'),
            ).find((o) => o.textContent === name)!;
            act(() => option.click());
        };
        choose("small");
        expect(post).toHaveBeenLastCalledWith("aiChat/useModel", {
            model: "small",
            thinking: "low",
        });
        choose("same");
        expect(post).toHaveBeenLastCalledWith("aiChat/useModel", {
            model: "same",
            thinking: "max",
        });
    });
});
