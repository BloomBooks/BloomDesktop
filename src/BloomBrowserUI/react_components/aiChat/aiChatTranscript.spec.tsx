import { act } from "react";
import * as ReactDOM from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as bloomApi from "../../utils/bloomApi";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { AiChatMenu } from "./AiChatMenu";
import { IAiChatConversation, IAiChatMessage } from "./aiChatConversation";
import { makeTranscript } from "./aiChatTranscript";

// What Bloom's server has, by the end of the address.
const kFiles: Record<string, [string, string]> = {
    "/my%20work/cat.png": ["image/png", "cat"],
    "/work/dog.png": ["image/png", "dog"],
    "/work/show.html": [
        "text/html",
        `<html onclick="evil()"><head><script>evil()</script><link rel="stylesheet" href="https://example.com/a.css"></head>
        <body onload="evil()"><h2>Two dogs</h2><img src="file:///C:/work/dog.png"><img src="dog.png">
        <img src="https://example.com/spy.png" alt="a spy" onerror="evil()">
        <a href=" java\nscript:evil()">Click</a><iframe src="https://example.com"></iframe></body></html>`,
    ],
};
const asData = (text: string) => `data:image/png;base64,${btoa(text)}`;

const makeConversation = (
    messages: Partial<IAiChatMessage>[],
): IAiChatConversation => ({
    assistant: "claude",
    account: "",
    readiness: {
        hasHelperPrograms: true,
        hasAi: true,
        isSetUp: true,
        downloadSize: "",
    },
    status: "idle",
    name: "Cats & <dogs>",
    messages: messages.map((message, index) => ({
        id: `${index}`,
        kind: "assistant",
        text: "",
        images: [],
        ...message,
    })),
    usage: [],
    models: {
        assistant: "claude",
        assistantName: "Claude Code",
        models: [
            { id: "opus", name: "Opus", description: "", thinkingLevels: [] },
        ],
        model: "opus",
        thinking: "",
    },
    inTeamCollection: false,
});

const save = async (messages: Partial<IAiChatMessage>[]) => {
    const html = await makeTranscript(makeConversation(messages));
    return {
        html,
        page: new DOMParser().parseFromString(html, "text/html"),
    };
};

let fetched: string[];

beforeEach(() => {
    fetched = [];
    vi.stubGlobal("fetch", async (url: string) => {
        fetched.push(url);
        const file = Object.entries(kFiles).find(([end]) => url.endsWith(end));
        if (!file) return { ok: false };
        const [type, content] = file[1];
        return {
            ok: true,
            text: async () => content,
            blob: async () => new Blob([content], { type }),
        };
    });
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("makeTranscript", () => {
    it("shows the page at the end of a round after the message that ended it", async () => {
        const { page } = await save([
            { kind: "person", text: "Draw" },
            { text: "Done", pagePicture: "/work/dog.png" },
        ]);
        const messages = page.querySelectorAll(".message");
        expect(messages[0].querySelector("img")).toBeNull();
        expect(messages[1].lastElementChild!.querySelector("img")!.src).toBe(
            asData("dog"),
        );
    });

    it("holds everything that was said, in order, and which AI it was", async () => {
        const { page } = await save([
            { kind: "person", text: "Make it <b>blue</b>" },
            {
                text: "It is **blue**:\n\n| a | b |\n|---|---|\n| 1 | 2 |",
                feedback: "offered",
                undo: "undone",
            },
            {
                kind: "permission",
                text: "Look at the web",
                details: "curl <x>",
                answer: "refused",
            },
            { kind: "note", text: "News" },
            { kind: "problem", text: "" },
        ]);
        expect(page.title).toBe("Cats & <dogs>");
        expect(page.querySelector("header")!.textContent).toContain(
            "Claude Code, Opus",
        );
        const messages = Array.from(page.querySelectorAll(".message"));
        expect(messages.map((m) => m.textContent)).toEqual([
            "Make it <b>blue</b>",
            expect.stringMatching(/^It is blue:[\s\S]*Undone$/),
            "May I do this?Look at the webcurl <x>You did not allow this",
            "News",
            "The AI program stopped.",
        ]);
        expect(messages[1].querySelector("strong")!.textContent).toBe("blue");
        expect(messages[1].querySelectorAll("td").length).toBe(2);
        expect(page.querySelector("button")).toBeNull();
    });

    it("leaves out how the AI did it", async () => {
        const { html, page } = await save([
            {
                text: "Done",
                how: {
                    steps: [{ label: "Crop", command: "magick", skills: [] }],
                    madePictures: [],
                },
            },
        ]);
        expect(page.querySelector(".message")!.textContent!.trim()).toBe(
            "Done",
        );
        expect(html).not.toContain("magick");
    });

    it("holds the pictures themselves, and says which are gone", async () => {
        const { page } = await save([
            { kind: "person", images: ["C:\\my work\\cat.png"] },
            { text: "Here:\n\nC:\\work\\dog.png\n\nC:\\work\\gone.png" },
        ]);
        expect(
            Array.from(page.querySelectorAll("img")).map((i) => i.src),
        ).toEqual([asData("cat"), asData("dog")]);
        expect(page.body.textContent).toContain("gone.png is not there");
    });

    it("shows the choices and which one the person chose, without buttons", async () => {
        const { page } = await save([
            {
                text: "Which?\n<!--choose-->\n- ![Cat](<C:/my work/cat.png>)\n- ![Dog](<C:/work/dog.png>)\n- ![Gone](<C:/work/gone.png>)",
            },
            { kind: "person", text: "Cat" },
            { text: "Done." },
            { kind: "person", text: "Dog" },
            { text: "And?\n<!--choose-->\n- Quiz\n- Drag game" },
            { kind: "person", text: "Neither" },
        ]);
        const describeAll = (selector: string) =>
            Array.from(page.querySelectorAll(selector)).map(
                (c) => c.querySelector("img")?.src ?? c.textContent,
            );
        expect(describeAll(".choices .choice")).toEqual([
            asData("cat"),
            asData("dog"),
            "Gone",
            "Quiz",
            "Drag game",
        ]);
        expect(describeAll(".choices .chosen")).toEqual([asData("dog")]);
        expect(describeAll(".person .chosen")).toEqual([
            asData("cat"),
            asData("dog"),
        ]);
        expect(describeAll(".person .words")).toEqual(["Neither"]);
        expect(page.querySelector("button")).toBeNull();
        expect(page.body.textContent).not.toContain("choose");
    });

    it("shows the check boxes and which ones the person checked", async () => {
        const { page } = await save([
            {
                text: "Which?\n<!--check-->\n- **Bigger text**: It is small.\n- **Gray**: It is loud.\n- More space",
            },
            { kind: "person", text: "Do these: Bigger text; More space" },
        ]);
        expect(
            Array.from(page.querySelectorAll(".checks li")).map((li) =>
                li.textContent!.trim(),
            ),
        ).toEqual([
            "☑Bigger text: It is small.",
            "☐Gray: It is loud.",
            "☑More space",
        ]);
        expect(page.querySelector(".person .words")!.textContent).toBe(
            "Do these: Bigger text; More space",
        );
        expect(page.body.textContent).not.toContain("check-->");
    });

    it("says where there was a button to connect a service", async () => {
        const { html, page } = await save([
            { text: "It costs 12 cents.\n<!--connect:OpenRouter-->" },
        ]);
        expect(page.querySelector(".message")!.textContent).toMatch(
            /^It costs 12 cents\.\s*\(a button to connect OpenRouter\)$/,
        );
        expect(html).not.toContain("connect:");
    });

    it("says where there were buttons to correct or upload a book and to return", async () => {
        const { html, page } = await save([
            {
                text: "I get it.\n<!--correct:https://bloomlibrary.org/book/a1-->",
            },
            { text: "Here.\n<!--upload:C:/books/The cat-->" },
            { text: "Done.\n<!--return-->" },
        ]);
        expect(page.body.textContent).toContain(
            "https://bloomlibrary.org/book/a1, or to cancel",
        );
        expect(page.body.textContent).toContain(
            "buttons to upload C:/books/The cat",
        );
        expect(page.body.textContent).toContain("a button to return");
        expect(html).not.toMatch(/<!--|correct:|upload:/);
    });

    it("holds a web page of the AI with its pictures, and without all that could run or load something", async () => {
        const { html, page } = await save([{ text: "C:\\work\\show.html" }]);
        const frame = page.querySelector("iframe")!;
        expect(frame.getAttribute("sandbox")).toBe("");
        const inner = frame.getAttribute("srcdoc")!;
        const shown = new DOMParser().parseFromString(inner, "text/html");
        expect(shown.querySelector("h2")!.textContent).toBe("Two dogs");
        expect(
            Array.from(shown.querySelectorAll("img")).map((i) =>
                i.getAttribute("src"),
            ),
        ).toEqual([asData("dog"), asData("dog")]);
        expect(shown.body.textContent).toContain("a spy");
        expect(inner).not.toMatch(/script|evil|https:|<iframe|<link/i);
        expect(html).not.toContain("evil");
        // Its own policy, before anything else, has the browser refuse what its styles would load, also while we measure it.
        const first = shown.head.firstElementChild!;
        expect(first.getAttribute("http-equiv")).toBe(
            "Content-Security-Policy",
        );
        expect(first.getAttribute("content")).toContain("default-src 'none'");
        expect(fetched.filter((url) => url.includes("example.com"))).toEqual(
            [],
        );
    });

    it("runs and loads nothing that is in the words", async () => {
        const evil =
            '<script>evil()</script><img src=x onerror="evil()"> ![a spy](https://example.com/spy.png) [x](javascript:evil())';
        const { page } = await save([
            { kind: "person", text: evil },
            { text: evil },
            { kind: "note", text: evil },
            { kind: "permission", text: evil, details: evil },
            { kind: "problem", text: evil },
        ]);
        expect(page.querySelector("script, img, iframe, a")).toBeNull();
        // The browser refuses whatever we have missed.
        const policy = page
            .querySelector('meta[http-equiv="Content-Security-Policy"]')!
            .getAttribute("content")!;
        expect(policy).toContain("default-src 'none'");
        expect(policy).not.toContain("script-src");
    });
});

describe("AiChatMenu", () => {
    let root: ReactDOM.Root;
    const open = (conversation: IAiChatConversation) => {
        root = ReactDOM.createRoot(getTestRoot());
        act(() => root.render(<AiChatMenu conversation={conversation} />));
        act(() =>
            document
                .querySelector<HTMLElement>('[data-testid="ai-chat-menu"]')!
                .click(),
        );
        return document.querySelector<HTMLElement>(
            '[data-testid="ai-chat-save-transcript"]',
        )!;
    };
    afterEach(() => {
        act(() => root.unmount());
        removeTestRoot();
    });

    it("gives Bloom the transcript to save", async () => {
        const post = vi
            .spyOn(bloomApi, "postJson")
            .mockResolvedValue(undefined);
        const command = open(
            makeConversation([{ kind: "person", text: "Hello" }]),
        );
        await act(async () => command.click());
        await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
        expect(post.mock.calls[0]).toEqual([
            "aiChat/saveTranscript",
            { html: expect.stringContaining("Hello") },
        ]);
    });

    it.each([
        ["an empty chat", []],
        ["news from Bloom", [{ kind: "note" as const, text: "News" }]],
    ])("saves nothing before the person speaks: %s", (_, messages) => {
        expect(
            open(makeConversation(messages)).getAttribute("aria-disabled"),
        ).toBe("true");
    });
});
