// The colors of cards and drawers in a color theme: what the page shows (gamesThemes.less, gameDrawer.less), and what the Game Theme
// Editor says and saves. It runs in a real browser because the browser works the colors out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";
import {
    type ColorChoice,
    type IGameThemeEditorHost,
    mount,
    type Theme,
    themeVariableNames,
    unmount,
} from "gameThemeEditor";
import {
    getValueWhenUnset,
    themeVariables,
} from "../../../../gameThemeEditor/src/themeModel";
import { parseColorToRgba } from "../../../../gameThemeEditor/src/contrastUtils";

const kDeepPageTheme = "coral-reef";

describe("the colors of cards and drawers", () => {
    let style: HTMLStyleElement;
    let customStyle: HTMLStyleElement;
    let page: HTMLElement;
    beforeEach(() => {
        style = document.createElement("style");
        style.textContent = gamesCss;
        customStyle = document.createElement("style");
        document.head.append(style, customStyle);
        page = document.createElement("div");
        page.innerHTML = `<div class="bloom-canvas">
            <div class="bloom-canvas-element game-drawer" style="width: 300px; height: 100px">
                <div class="game-drawer-tray"></div>
                <button class="game-drawer-control game-drawer-arrow"><svg></svg></button>
            </div>
            <div class="bloom-canvas-element game-card"></div>
        </div>`;
        document.body.append(page);
    });
    afterEach(() => {
        page.remove();
        style.remove();
        customStyle.remove();
    });

    const setTheme = (slug: string) => {
        page.className = `bloom-page game-theme-${slug}`;
    };
    const makeTheme = (colors: Record<string, string>) => {
        customStyle.textContent = `.bloom-page.game-theme-mine {${Object.entries(
            colors,
        )
            .map(([name, value]) => `${name}: ${value};`)
            .join("")}}`;
        setTheme("mine");
    };
    const rgba = (color: string) =>
        parseColorToRgba(color).map((n) => Math.round(n * 100) / 100);
    const valueOf = (name: string) =>
        getComputedStyle(page).getPropertyValue(name);
    const styleOf = (selector: string) =>
        getComputedStyle(page.querySelector(selector)!);
    it("Start follows the theme before and after publishing", () => {
        page.innerHTML = `<div class="bloom-canvas-element bloom-canvas-button game-start-button">
            <div class="bloom-imageContainer"><img src="game-start.svg"></div>
        </div>`;
        makeTheme({
            "--game-control-button-bg-color": "#224466",
            "--game-control-button-color": "#ffffff",
        });
        expect(styleOf(".game-start-button").borderRadius).toBe("50%");
        expect(rgba(styleOf(".game-start-button").backgroundColor)).toEqual(
            rgba("#224466"),
        );
        expect(rgba(styleOf(".bloom-imageContainer").backgroundColor)).toEqual(
            rgba("#ffffff"),
        );
        const image = page.querySelector<HTMLElement>(".bloom-imageContainer")!;
        image.replaceChildren();
        image.style.backgroundImage = 'url("game-start.svg")';
        expect(getComputedStyle(image).maskImage).toContain(
            "data:image/svg+xml",
        );
    });

    // The colors in a box-shadow, in their order.
    const shadowColors = (selector: string) =>
        styleOf(selector)
            .boxShadow.match(/(rgba?|color)\([^)]*\)/g)!
            .map(rgba);

    const kSix = {
        "--game-card-bg-color": "#b4d2eb",
        "--game-card-outline-color": "#1e5082",
        "--game-drawer-bg-color": "#ffffc0",
        "--game-drawer-outline-color": "#804000",
        "--game-drawer-button-bg-color": "#008040",
        "--game-drawer-button-color": "#ffff00",
    };

    it("are those that the theme sets", () => {
        makeTheme({
            "--game-primary-color": "#0058cc",
            "--game-secondary-color": "white",
            ...kSix,
        });
        const [cardBg, cardOutline, bg, outline, buttonBg, button] =
            Object.values(kSix).map(rgba);
        expect(rgba(styleOf(".game-card").backgroundColor)).toEqual(cardBg);
        expect(shadowColors(".game-card")).toEqual([cardBg, cardOutline]);
        const tray = styleOf(".game-drawer-tray");
        expect(rgba(tray.backgroundColor)).toEqual(bg);
        expect(rgba(tray.borderTopColor)).toEqual(outline);
        expect(rgba(styleOf(".game-drawer-arrow").backgroundColor)).toEqual(
            buttonBg,
        );
        expect(rgba(styleOf(".game-drawer-arrow svg").fill)).toEqual(button);
    });

    it("follow the colors of pieces and buttons that the theme sets", () => {
        makeTheme({
            "--game-primary-color": "black",
            "--game-secondary-color": "white",
            "--game-draggable-bg-color": "#c80000",
            "--game-control-button-bg-color": "#0000c8",
        });
        expect(shadowColors(".game-card")).toEqual([
            [238, 179, 179, 1],
            [150, 0, 0, 1],
        ]);
        expect(rgba(styleOf(".game-drawer-tray").borderTopColor)).toEqual([
            0, 0, 200, 1,
        ]);
        expect(rgba(styleOf(".game-drawer-arrow").backgroundColor)).toEqual([
            0, 0, 200, 1,
        ]);
        const [red, , blue, alpha] = rgba(
            styleOf(".game-drawer-tray").backgroundColor,
        );
        expect(blue).toBeGreaterThan(red);
        expect(alpha).toBeCloseTo(0.87);
    });

    // The editor shows and saves by what it says itself about what follows from what.
    it.each(["blue-on-white", kDeepPageTheme])(
        "follow in the %s theme as the editor says",
        (slug) => {
            setTheme(slug);
            for (const variable of themeVariables) {
                if (
                    !/-(card|drawer)-/.test(variable.name) ||
                    !getValueWhenUnset(variable)
                )
                    continue;
                const shown = rgba(valueOf(variable.name));
                page.style.setProperty(
                    variable.name,
                    getValueWhenUnset(variable)!,
                );
                expect(rgba(valueOf(variable.name)), variable.name).toEqual(
                    shown,
                );
                page.style.removeProperty(variable.name);
            }
        },
    );

    describe("in the editor", () => {
        let container: HTMLElement;
        let saved: Theme | undefined;
        let choice: ColorChoice | undefined;
        beforeEach(() => {
            saved = undefined;
            choice = undefined;
            container = document.createElement("div");
            document.body.append(container);
        });
        afterEach(() => {
            unmount(container);
            container.remove();
        });

        // As gameThemeEditorHost.ts does it, without its frames and its server.
        const openEditor = async (
            definition: Record<string, string>,
            source: "book" | "collection" = "book",
        ) => {
            makeTheme(definition);
            const host: IGameThemeEditorHost = {
                getCurrentThemeName: () => "mine",
                getNewThemeName: () => null,
                getThemeSource: () => source,
                isThemeInBook: () => source === "book",
                themeExists: () => true,
                deleteFromBook: async () => {},
                readAppliedVariables: () =>
                    Object.fromEntries(
                        themeVariableNames.map((n) => [n, valueOf(n).trim()]),
                    ),
                getThemeDefinition: () => definition,
                setLiveVariable: (name, value) =>
                    value === undefined
                        ? page.style.removeProperty(name)
                        : page.style.setProperty(name, value),
                clearLiveOverrides: () => page.removeAttribute("style"),
                saveToBook: async (theme) => {
                    saved = theme;
                },
                saveToFactorySource: async () => {},
                canSaveToFactorySource: async () => false,
                chooseColor: (c) => {
                    choice = c;
                },
                close: () => {},
            };
            mount(container, host);
            await vi.waitFor(() => expect(row("Primary")).toBeTruthy());
        };
        const row = (label: string) =>
            Array.from(
                container.querySelectorAll<HTMLElement>("[data-var]"),
            ).find((r) => r.textContent!.replace(/[▸▾]/, "").startsWith(label));
        const isInherited = (label: string) =>
            row(label)!.textContent!.includes("Inherited");
        // Open the branches down to this color.
        const reveal = async (label: string) => {
            await vi.waitFor(() => {
                if (row(label)) return;
                container
                    .querySelectorAll<HTMLElement>("[aria-label='Expand']")
                    .forEach((b) => b.click());
                expect(row(label)).toBeTruthy();
            });
        };
        const choose = async (label: string, color: string) => {
            await reveal(label);
            row(label)!.querySelector<HTMLElement>("button[title]")!.click();
            expect(choice!.title).toBe(label);
            choice!.onChange(color);
        };
        const save = async () => {
            Array.from(container.querySelectorAll("button"))
                .find((b) => b.textContent === "Save to Book")!
                .click();
            await vi.waitFor(() => expect(saved).toBeTruthy());
            return saved!.variables;
        };
        const kRoots = {
            "--game-primary-color": "#0058cc",
            "--game-secondary-color": "white",
        };

        it("a card color that is chosen shows at once and is saved, also when it is the color that it would be mixed from", async () => {
            await openEditor(kRoots);
            await reveal("Card Background");
            expect(isInherited("Card Background")).toBe(true);

            await choose("Card Background", "#0058cc");

            await vi.waitFor(() =>
                expect(isInherited("Card Background")).toBe(false),
            );
            expect(rgba(styleOf(".game-card").backgroundColor)).toEqual([
                0, 88, 204, 1,
            ]);
            expect(isInherited("Card Outline")).toBe(true);
            expect(await save()).toEqual({
                ...kRoots,
                "--game-card-bg-color": "#0058cc",
            });
        });

        it("a theme opens with the colors that it was saved with, and Reset makes one follow again", async () => {
            await openEditor({ ...kRoots, ...kSix });
            await reveal("Card Background");
            expect(isInherited("Card Background")).toBe(false);

            Array.from(row("Card Background")!.querySelectorAll("button"))
                .find((b) => b.textContent === "Reset")!
                .click();

            await vi.waitFor(() =>
                expect(isInherited("Card Background")).toBe(true),
            );
            // 30% of the primary color with white.
            expect(rgba(styleOf(".game-card").backgroundColor)).toEqual([
                179, 205, 240, 1,
            ]);
            const { "--game-card-bg-color": _, ...others } = kSix;
            expect(await save()).toEqual({ ...kRoots, ...others });
        });

        it("the picker offers black, white and each color of the theme once, and starts from the color as it is", async () => {
            await openEditor({
                ...kRoots,
                "--game-drawer-outline-color": "#0159cd", // to the eye the primary color
                "--game-drawer-bg-color": "#ffffc080",
            });
            await choose("Card Background", "#0058cc");

            // 30% of the primary color with white.
            expect(choice!.initialColor).toBe("#b3cdf0");
            expect(choice!.swatches.slice(0, 2)).toEqual([
                "#000000",
                "#ffffff",
            ]);
            // A translucent color stays so. Reading it from the canvas can change its other channels a little.
            expect(
                choice!.swatches.filter((c) => c.endsWith("80")),
            ).toHaveLength(1);
            expect(choice!.swatches.filter((c) => c.startsWith("#01"))).toEqual(
                [],
            );
            expect(
                choice!.swatches.filter((c) => c === "#0058cc"),
            ).toHaveLength(1);
        });

        it("a choice that is given up leaves every color as it was, also one that the choice passed through", async () => {
            const definition = { ...kRoots, "--game-text-color": "#ff0000" };
            await openEditor(definition);
            // This is the color of the text, which then would follow the primary color.
            await choose("Primary", "#ff0000");
            await vi.waitFor(() => expect(isInherited("Text")).toBe(true));
            choice!.onChange("#00ff00");
            expect(rgba(valueOf("--game-text-color"))).toEqual([0, 255, 0, 1]);

            choice!.onCancel();

            await vi.waitFor(() => expect(isInherited("Text")).toBe(false));
            expect(rgba(valueOf("--game-primary-color"))).toEqual([
                0, 88, 204, 1,
            ]);
            expect(rgba(valueOf("--game-text-color"))).toEqual([255, 0, 0, 1]);
            expect(await save()).toEqual(definition);
        });

        // The collection's rule for the theme still applies to the page beneath the rule of the book.
        it("the book's copy of a theme of the collection undoes a color that was reset", async () => {
            await openEditor(
                { ...kRoots, "--game-text-color": "#ff0000" },
                "collection",
            );
            Array.from(row("Text")!.querySelectorAll("button"))
                .find((b) => b.textContent === "Reset")!
                .click();
            await vi.waitFor(() => expect(isInherited("Text")).toBe(true));

            expect(await save()).toEqual({
                ...kRoots,
                "--game-text-color": "var(--game-primary-color)",
            });
        });
    });
});
