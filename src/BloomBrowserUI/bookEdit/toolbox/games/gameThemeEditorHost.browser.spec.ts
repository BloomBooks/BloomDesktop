// The Game Theme Editor as Bloom hosts it, and the chooser of themes in the Game tool. This runs in a real browser because the
// browser works the colors out.
import axios from "axios";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ColorPicker } from "../../../../gameThemeEditor/src/ColorPicker";
import { parseTypedColor } from "../../../../gameThemeEditor/src/colorUtils";
import { slugify } from "../../../../gameThemeEditor/src/themeModel";

const mocks = vi.hoisted(() => ({
    page: null as HTMLElement | null,
    games: {} as Record<string, { name: string; theme?: string }>,
    tasksForClosingTool: [] as (() => void)[],
}));

vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/shared")>()),
    getBloomPageElement: () => mocks.page,
}));
vi.mock("../toolbox", () => ({
    ToolBox: {
        addWhenClosingToolTask: (task: () => void) =>
            mocks.tasksForClosingTool.push(task),
    },
}));
vi.mock("./gamesOfBook", () => ({
    kGameAttribute: "data-game",
    getGameOfPage: (page: HTMLElement) =>
        mocks.games[page.getAttribute("data-game") ?? ""],
    changeGame: async (
        id: string,
        change: (game: { name: string }) => { name: string },
    ) => {
        mocks.games[id] = change(mocks.games[id]);
    },
}));

import {
    hideGameThemeEditor,
    isGameThemeEditorOpen,
    showGameThemeEditor,
    showNewGameThemeEditor,
} from "./gameThemeEditorHost";
import { ThemeChooser } from "./ThemeChooser";

const styles: HTMLElement[] = [];
// The host tells from the name of a stylesheet's file whose themes it has.
const addStylesheet = (name: string, css: string) => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    Object.defineProperty(style.sheet!, "href", { value: name });
    styles.push(style);
};
const showPage = (attributes: string) => {
    mocks.page?.remove();
    const holder = document.createElement("div");
    holder.innerHTML = `<div data-tool-id="game" ${attributes}></div>`;
    mocks.page = holder.firstElementChild as HTMLElement;
    document.body.append(mocks.page);
    return mocks.page;
};
const valueOf = (name: string) =>
    getComputedStyle(mocks.page!).getPropertyValue(name).trim();
// What pageUnloading() in bloomEditing.ts does by way of the toolbox.
const leavePage = () =>
    mocks.tasksForClosingTool.splice(0).forEach((task) => task());
// The panel is in the top window.
const editor = () =>
    window.top!.document.querySelector<HTMLElement>(
        ".bloom-ui-game-theme-editor",
    );
const editorButton = (label: string) =>
    Array.from(editor()?.querySelectorAll("button") ?? []).find(
        (button) => button.textContent === label,
    )!;
const waitForEditor = () =>
    vi.waitFor(() => expect(editorButton("Save to Book")).toBeTruthy());

beforeEach(() => {
    // What gamesThemes.less does, for fewer colors.
    addStylesheet(
        "Games2027.css",
        `.bloom-page[class*="game-theme-"] {
            --game-primary-color: black; --game-secondary-color: white;
            --game-text-color: var(--game-primary-color);
            --page-background-color: var(--game-secondary-color); }
        .bloom-page.game-theme-blue-on-white { --game-primary-color: #0058cc; --game-secondary-color: white; }
        .bloom-page.game-theme-coral-reef { --game-primary-color: #ff7f50; }`,
    );
    addStylesheet(
        "customBookStyles2.css",
        `.bloom-page.game-theme-night {
            --game-primary-color: #ffffff; --game-secondary-color: #101040; --game-text-color: #ffff00;
            --page-background-color: #203040; --game-own: 3px; }`,
    );
    vi.spyOn(axios, "get").mockResolvedValue({ data: false });
    vi.spyOn(axios, "post").mockResolvedValue({
        data: ".bloom-page.game-theme-saved { --game-primary-color: #010203; }",
    });
    mocks.games = { one: { name: "One", theme: "night" } };
});
afterEach(() => {
    hideGameThemeEditor();
    vi.restoreAllMocks();
    mocks.tasksForClosingTool = [];
    mocks.page?.remove();
    mocks.page = null;
    styles.splice(0).forEach((style) => style.remove());
    // The rules of saved themes.
    document
        .querySelectorAll("[id^=gameThemeEditorSaved-]")
        .forEach((style) => style.remove());
});

describe("the editor", () => {
    it("shows the colors that a new theme starts from, and leaves the theme of the page alone", async () => {
        const page = showPage(
            'class="bloom-page game-theme-night" data-game="one"',
        );
        const before = page.outerHTML;

        showNewGameThemeEditor("New One");
        await waitForEditor();

        expect(valueOf("--game-primary-color")).toBe("#0058cc");
        expect(valueOf("--game-text-color")).toBe("#0058cc");
        expect(page.outerHTML).toBe(before);

        leavePage();

        expect(isGameThemeEditorOpen()).toBe(false);
        expect(editor()).toBeNull();
        expect(valueOf("--game-text-color")).toBe("#ffff00");
        expect(page.outerHTML).toBe(before);
    });

    it("saves the colors that it shows, and says which it shows and which rule to keep the rest of", async () => {
        const page = showPage('class="bloom-page game-theme-night"');
        showGameThemeEditor();
        await waitForEditor();

        editorButton("Save to Book").click();
        await vi.waitFor(() => expect(isGameThemeEditorOpen()).toBe(false));

        const [url, posted] = vi.mocked(axios.post).mock.calls[0] as [
            string,
            {
                slug: string;
                basedOn: string;
                variables: Record<string, string>;
                shownVariables: string[];
            },
        ];
        expect(url).toContain("gameThemeEditor/saveToBook");
        expect(posted.slug).toBe("night");
        expect(posted.basedOn).toBe("night");
        expect(posted.variables).toEqual({
            "--game-primary-color": "#ffffff",
            "--game-secondary-color": "#101040",
            "--game-text-color": "#ffff00",
            "--page-background-color": "#203040",
        });
        expect(posted.shownVariables).toContain("--page-background-color");
        expect(posted.shownVariables).not.toContain("--game-own");
        expect(page.className).toBe("bloom-page game-theme-night");
    });

    it("does not save over a theme that was made since the page was loaded", async () => {
        showPage('class="bloom-page game-theme-night"');
        showNewGameThemeEditor("Saved");
        await waitForEditor();
        editorButton("Save to Book").click();
        await vi.waitFor(() => expect(isGameThemeEditorOpen()).toBe(false));

        showNewGameThemeEditor("Saved");
        await waitForEditor();
        editorButton("Save to Book").click();

        await vi.waitFor(() =>
            expect(editor()!.textContent).toContain("already exists"),
        );
        expect(axios.post).toHaveBeenCalledOnce();
    });

    it("stays open, with the page as it was, when Bloom could not save", async () => {
        const page = showPage('class="bloom-page game-theme-night"');
        vi.mocked(axios.post).mockRejectedValue(new Error("no"));
        showNewGameThemeEditor("New One");
        await waitForEditor();

        editorButton("Save to Book").click();

        await vi.waitFor(() =>
            expect(editor()!.textContent).toContain("Save failed"),
        );
        expect(page.className).toBe("bloom-page game-theme-night");
    });
});

describe("ThemeChooser", () => {
    let root: Root | undefined;
    let container: HTMLElement;
    // As WholeGameSettings does it, with a new ThemeChooser for each page.
    const showChooser = async () => {
        root?.unmount();
        container?.remove();
        container = document.createElement("div");
        document.body.append(container);
        root = createRoot(container);
        root.render(React.createElement(ThemeChooser, { pageGeneration: 1 }));
        await vi.waitFor(() =>
            expect(
                container.querySelector("#game-theme-dropdown"),
            ).toBeTruthy(),
        );
        await vi.waitFor(() =>
            expect(
                container.querySelector<HTMLInputElement>("input")!.value,
            ).toBeTruthy(),
        );
    };
    afterEach(() => {
        root?.unmount();
        root = undefined;
        container?.remove();
        document.querySelectorAll("link.test").forEach((e) => e.remove());
    });

    it("gives a new page the theme of the game page before it", async () => {
        showPage('class="bloom-page game-theme-night" data-game="one"');
        await showChooser();
        mocks.games.two = { name: "Two" };
        const added = showPage('class="bloom-page" data-game="two"');

        await showChooser();

        expect(added.className).toBe("bloom-page game-theme-night");
        await vi.waitFor(() => expect(mocks.games.two.theme).toBe("night"));
    });

    it("leaves a page that has a theme, from its game or the template, with it", async () => {
        showPage('class="bloom-page game-theme-night" data-game="one"');
        await showChooser();
        const added = showPage('class="bloom-page game-theme-coral-reef"');

        await showChooser();

        expect(added.className).toBe("bloom-page game-theme-coral-reef");
    });

    it("does not give a new page a theme that its book does not have", async () => {
        showPage('class="bloom-page game-theme-night"');
        await showChooser();
        styles.pop()!.remove();
        const added = showPage('class="bloom-page"');

        await showChooser();

        expect(added.classList.contains("game-theme-night")).toBe(false);
        expect(added.hasAttribute("data-missing-game-theme")).toBe(false);
    });

    it.each([true, false])(
        "offers to make and change themes only where they can be saved: legacy look %s",
        async (isLegacy) => {
            if (isLegacy) {
                const link = document.createElement("link");
                link.className = "test";
                link.setAttribute("href", "basePage-legacy-5-6.css");
                document.head.append(link);
            }
            showPage('class="bloom-page game-theme-night"');
            await showChooser();

            await vi.waitFor(() =>
                expect(
                    !!container.querySelector("#game-theme-edit-button"),
                ).toBe(!isLegacy),
            );
            container
                .querySelector("[role=combobox]")!
                .dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true, button: 0 }),
                );
            const option = (value: string) =>
                document.querySelector(`[role=option][data-value="${value}"]`);
            await vi.waitFor(() =>
                expect(option("__new_game_theme__")).toBeTruthy(),
            );
            for (const value of [
                "__new_game_theme__",
                "__customize_game_theme__",
            ])
                expect(option(value)!.getAttribute("aria-disabled")).toBe(
                    isLegacy ? "true" : null,
                );
        },
    );
});

describe("the class of a theme", () => {
    const taken = (slug: string) => slug === "theme-1";
    it.each([
        ["Blue On White", "blue-on-white"],
        ["Café_Noël!", "cafe-noel"],
        ["สวนของฉัน", "theme-2"],
        ["Ночь 2", "theme-2"],
        ["ليل", "theme-2"],
        [" ! ", ""],
    ])("for the name %s is %s", (name, slug) => {
        expect(slugify(name, taken)).toBe(slug);
    });
});

describe("a color that somebody types", () => {
    it.each([
        ["blu", undefined, "#0058cc"],
        ["", undefined, "#0058cc"],
        ["ff0000", "#ff0000", "#ff0000"],
    ])(
        "as %s gives the picker %s, and the field then shows %s",
        async (typed, chosen, shown) => {
            const container = document.createElement("div");
            document.body.append(container);
            const root = createRoot(container);
            const onChange = vi.fn();
            root.render(
                React.createElement(ColorPicker, {
                    value: "#0058cc",
                    swatches: [],
                    anchorRect: new DOMRect(),
                    ownerDocument: document,
                    onChange,
                    onClose: () => {},
                }),
            );
            const field = () =>
                document.querySelector<HTMLInputElement>("input[type=text]")!;
            await vi.waitFor(() => expect(field()).toBeTruthy());

            // React hears only of a value that is set in this way.
            Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                "value",
            )!.set!.call(field(), typed);
            field().dispatchEvent(new Event("input", { bubbles: true }));
            await vi.waitFor(() => expect(field().value).toBe(typed));
            field().dispatchEvent(
                new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
            );

            await vi.waitFor(() => expect(field().value).toBe(shown));
            expect(onChange.mock.calls).toEqual(chosen ? [[chosen]] : []);
            root.unmount();
            container.remove();
        },
    );

    it.each([
        ["#0058cc", "#0058cc"],
        [" 0058CC ", "#0058cc"],
        ["fff", "#ffffff"],
        ["ffffff80", "#ffffff80"],
        ["black", "#000000"],
        ["white", "#ffffff"],
        ["", undefined],
        ["blu", undefined],
        ["#00", undefined],
        ["inherit", undefined],
    ])("%s is %s", (text, color) => {
        expect(parseTypedColor(text)).toBe(color);
    });
});
