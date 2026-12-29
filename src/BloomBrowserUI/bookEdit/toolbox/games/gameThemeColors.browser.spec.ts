// The colors of cards and drawers in a color theme: what the page shows (gamesThemes.less, gameDrawer.less), and what the Game Theme
// Editor says and saves. It runs in a real browser because the browser works the colors out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";
import {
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
        beforeEach(() => {
            saved = undefined;
            container = document.createElement("div");
            document.body.append(container);
        });
        afterEach(() => {
            unmount(container);
            container.remove();
        });

        // As gameThemeEditorHost.ts does it, without its frames and its server.
        const openEditor = async (definition: Record<string, string>) => {
            makeTheme(definition);
            const host: IGameThemeEditorHost = {
                getCurrentThemeName: () => "mine",
                getNewThemeName: () => null,
                isFactoryTheme: () => false,
                getThemeSource: () => "book",
                getThemeLocations: () => ({
                    inCollection: false,
                    inBook: true,
                }),
                themeExists: () => true,
                deleteFromBook: async () => {},
                deleteFromCollection: async () => {},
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
                saveToCollection: async () => {},
                saveToFactorySource: async () => {},
                canSaveToFactorySource: async () => false,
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
            const swatch = () =>
                document.querySelector<HTMLElement>(`button[title="${color}"]`);
            await vi.waitFor(() => expect(swatch()).toBeTruthy());
            swatch()!.click();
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
    });
});
