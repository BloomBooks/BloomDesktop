// Bloom-side host for the self-contained game theme editor project (src/gameThemeEditor).
//
// This runs in the toolbox's frame. It reaches the live page through getBloomPageElement(), as ThemeChooser does, and mounts
// the panel in the top window (see getPanelDocument), so that it floats over the real game and can recolor it in real time.
//
// Coupling to the editor is one-directional: we import its mount/unmount + types + the variable
// name list, and we hand it a concrete IGameThemeEditorHost. The editor imports nothing from Bloom.

import {
    getValueWhenUnset,
    mount,
    themeVariableNames,
    themeVariables,
    unmount,
} from "gameThemeEditor";
import type { IGameThemeEditorHost, Theme } from "gameThemeEditor";
import { getAsync, postJsonAsync } from "../../../utils/bloomApi";
import { makeListeners } from "../../../utils/listeners";
import { getBloomPageElement } from "../../../utils/shared";
import { ToolBox } from "../toolbox";

export const kGameThemePrefix = "game-theme-";
const kEditorContainerClass = "bloom-ui-game-theme-editor";
// Live-preview <style> element: marked bloom-ui so Bloom never saves it into the book.
const kPreviewStyleId = "gameThemeEditorPreviewStyle";

// On a page whose theme the book does not have: the name of that theme. Its class is that of the default theme.
export const kMissingThemeAttribute = "data-missing-game-theme";

/** The theme of the page, also when it is missing. "" when it has none. */
export const getThemeOfPage = (page: HTMLElement): string => {
    const missing = page.getAttribute(kMissingThemeAttribute);
    if (missing) return missing;
    const cls = Array.from(page.classList).find((c) =>
        c.startsWith(kGameThemePrefix),
    );
    return cls ? cls.substring(kGameThemePrefix.length) : "";
};

/** Where a theme is defined. "none" means new/unsaved (only an injected <style>, or absent). */
type ThemeSource = "factory" | "collection" | "book" | "none";

const classifyStylesheet = (
    href: string | null,
): "collection" | "book" | "factory" | "inline" => {
    if (!href) return "inline"; // an injected <style> (transient)
    if (href.includes("customCollectionStyles")) return "collection";
    if (href.includes("customBookStyles")) return "book";
    return "factory"; // a shipped file such as Games2027.css
};

/** Which stylesheets currently define a theme slug. */
interface ThemeLocations {
    inCollection: boolean;
    inBook: boolean;
    inFactory: boolean;
}

/** The rules for a theme's class in the stylesheets that the document has loaded. */
const findThemeRules = (
    doc: Document,
    slug: string,
): { sheet: CSSStyleSheet; rule: CSSStyleRule }[] => {
    if (!slug) return [];
    // Match the theme's own class but not a longer name that merely starts with it.
    const re = new RegExp(`\\.${kGameThemePrefix}${slug}(?![\\w-])`);
    return Array.from(doc.styleSheets).flatMap((sheet) => {
        let rules: CSSRuleList;
        try {
            rules = sheet.cssRules;
        } catch {
            return []; // cross-origin; skip
        }
        // Not `instanceof CSSStyleRule`: these rules belong to the page document's realm, so
        // instanceof against this (toolbox) realm's CSSStyleRule fails.
        return (Array.from(rules) as CSSStyleRule[])
            .filter((rule) => rule.selectorText && re.test(rule.selectorText))
            .map((rule) => ({ sheet, rule }));
    });
};

/** Find which stylesheet kinds (collection/book/factory) currently define a theme slug. */
const getThemeLocationsForSlug = (slug: string): ThemeLocations => {
    const page = getBloomPageElement();
    const found = page
        ? findThemeRules(page.ownerDocument, slug).map(({ sheet }) =>
              classifyStylesheet(sheet.href),
          )
        : [];
    return {
        inCollection: found.includes("collection"),
        inBook: found.includes("book"),
        inFactory: found.includes("factory"),
    };
};

/**
 * Classify where a theme slug is defined. A custom location (the user's book or collection)
 * wins over the shipped factory stylesheet, since that's the copy the user controls. Collection
 * wins over book if (unusually) both exist.
 */
export const getThemeSourceForSlug = (slug: string): ThemeSource => {
    const loc = getThemeLocationsForSlug(slug);
    if (loc.inCollection) return "collection";
    if (loc.inBook) return "book";
    if (loc.inFactory) return "factory";
    return "none";
};

/**
 * Whether a theme is a built-in/factory theme (defined only in a shipped stylesheet). Themes the
 * user has saved to a book or collection are "custom" and may be renamed; factory themes may not.
 */
export const isFactoryThemeSlug = (slug: string): boolean =>
    getThemeSourceForSlug(slug) === "factory";

/**
 * Remove a theme's rule from the live page (used after a rename so the old name disappears
 * without a reload): drop our injected <style> for it and delete any matching rules from the
 * loaded stylesheets. The authoritative copy on disk is updated separately by the API.
 */
const removeLiveThemeRule = (
    page: HTMLElement,
    slug: string,
    where?: "collection" | "book",
) => {
    const doc = page.ownerDocument;
    // Only drop our injected <style> when removing everywhere (a rename or a full delete);
    // a targeted delete leaves it so any copy in the other location keeps rendering.
    if (!where) doc.getElementById(`gameThemeEditorSaved-${slug}`)?.remove();
    for (const { sheet, rule } of findThemeRules(doc, slug)) {
        if (where && classifyStylesheet(sheet.href) !== where) continue;
        try {
            sheet.deleteRule(Array.from(sheet.cssRules).indexOf(rule));
        } catch {
            // some stylesheets disallow deletion; ignore
        }
    }
};

// The theme to fall back to when the current theme is deleted entirely. blue-on-white is a
// built-in factory theme that always exists. It's also the base for a brand-"New" theme.
export const kDefaultTheme = "blue-on-white";

/** Give the page this theme instead of any that it has, and forget one that was missing. */
export const switchPageToTheme = (page: HTMLElement, slug: string) => {
    for (const c of Array.from(page.classList))
        if (c.startsWith(kGameThemePrefix)) page.classList.remove(c);
    page.removeAttribute(kMissingThemeAttribute);
    page.classList.add(`${kGameThemePrefix}${slug}`);
};

// After deleting a theme from one location, if it no longer exists anywhere, clean up any
// leftover live rule and move the page to the default theme so it isn't left referencing nothing.
const afterDelete = (page: HTMLElement, slug: string) => {
    const loc = getThemeLocationsForSlug(slug);
    if (!loc.inCollection && !loc.inBook && !loc.inFactory) {
        removeLiveThemeRule(page, slug);
        switchPageToTheme(page, kDefaultTheme);
    }
};

/**
 * What a theme gives these CSS custom properties. We measure it off a throwaway .bloom-page element
 * carrying the theme's class, letting the browser's real cascade derive the values exactly as it
 * would on a real page.
 */
const resolveThemeVariables = (
    doc: Document,
    slug: string,
    names: string[],
): Record<string, string> => {
    const probe = doc.createElement("div");
    probe.className = `bloom-ui bloom-page ${kGameThemePrefix}${slug}`;
    probe.style.cssText =
        "position:absolute;left:-9999px;top:-9999px;width:0;height:0;visibility:hidden;";
    doc.body.appendChild(probe);
    const computed = doc.defaultView!.getComputedStyle(probe);
    const result = Object.fromEntries(
        names.map((name) => [name, computed.getPropertyValue(name).trim()]),
    );
    probe.remove();
    return result;
};

/** Resolve a theme's header colors (background + text) so the chooser can preview each theme. */
export const resolveThemeHeaderColors = (
    slug: string,
): { bg: string; color: string } => {
    const page = getBloomPageElement();
    if (!page || !slug) return { bg: "", color: "" };
    const { "--game-header-bg-color": bg, "--game-header-color": color } =
        resolveThemeVariables(page.ownerDocument, slug, [
            "--game-header-bg-color",
            "--game-header-color",
        ]);
    return { bg, color };
};

/** The variables of the editor that the rule of a theme sets, as the page has loaded them. */
const getThemeDefinition = (
    doc: Document,
    slug: string,
): Record<string, string> => {
    const result: Record<string, string> = {};
    for (const { rule } of findThemeRules(doc, slug)) {
        for (const name of themeVariableNames) {
            const value = rule.style.getPropertyValue(name).trim();
            if (value) result[name] = value;
        }
    }
    return result;
};

// The colors of the theme that a new one starts from, when the page has another theme. The page
// shows them in the preview and keeps the class of its own theme, because the page can be saved at
// any time and its class says what the theme of its game is.
let previewBase: Record<string, string> = {};
const makePreviewBase = (
    doc: Document,
    slug: string,
): Record<string, string> => {
    const definition = getThemeDefinition(doc, slug);
    const resolved = resolveThemeVariables(doc, slug, themeVariableNames);
    return Object.fromEntries(
        themeVariables.map((variable) => [
            variable.name,
            definition[variable.name] ??
                getValueWhenUnset(variable) ??
                resolved[variable.name],
        ]),
    );
};

// Rebuild the live-preview style element from the current override map. We use !important on the
// custom properties so the preview wins over the theme rule regardless of selector specificity or
// stylesheet order, and keep it in a bloom-ui element so it is never persisted into the saved page.
let previewOverrides: Record<string, string> = {};
const applyPreview = (page: HTMLElement) => {
    const doc = page.ownerDocument;
    let style = doc.getElementById(kPreviewStyleId) as HTMLStyleElement | null;
    if (!style) {
        style = doc.createElement("style");
        style.id = kPreviewStyleId;
        style.className = "bloom-ui";
        doc.head.appendChild(style);
    }
    const decls = Object.entries({ ...previewBase, ...previewOverrides })
        .map(([name, value]) => `  ${name}: ${value} !important;`)
        .join("\n");
    style.textContent = `.bloom-page {\n${decls}\n}`;
};

// Forget the preview. The page can be gone; the colors must not leak into a later session or page.
const clearPreview = (page: HTMLElement | null) => {
    previewOverrides = {};
    previewBase = {};
    page?.ownerDocument.getElementById(kPreviewStyleId)?.remove();
};

// Inject the saved theme's real rule as a bloom-ui <style> so the game-theme-<slug> class
// resolves immediately (and the theme is discoverable by ThemeChooser) without a reload; the
// authoritative copy is on disk. Then switch the page to that theme class and drop the preview.
const applySavedTheme = (page: HTMLElement, slug: string, rule: string) => {
    const doc = page.ownerDocument;
    const id = `gameThemeEditorSaved-${slug}`;
    let style = doc.getElementById(id) as HTMLStyleElement | null;
    if (!style) {
        style = doc.createElement("style");
        style.id = id;
        style.className = "bloom-ui";
        doc.head.appendChild(style);
    }
    style.textContent = rule;
    switchPageToTheme(page, slug);
    clearPreview(page);
};

// Returns what saves a theme with one of the endpoints of GameThemeEditorApi.cs, and shows it on the page.
// baseSlug is the theme that a new one started from.
const makeSaver =
    (
        endpoint: "saveToBook" | "saveToCollection" | "saveToFactorySource",
        page: HTMLElement,
        baseSlug: string | undefined,
    ) =>
    async (theme: Theme, renameFrom?: string): Promise<void> => {
        // This throws, and the editor says so, when C# could not save it.
        const reply = (await postJsonAsync(`gameThemeEditor/${endpoint}`, {
            ...theme,
            renameFrom,
            // C# keeps what else the rule of this theme has.
            basedOn: baseSlug ?? getThemeOfPage(page),
            shownVariables: themeVariableNames,
        })) as { data: string };
        applySavedTheme(page, theme.slug, reply.data);
        if (renameFrom && renameFrom !== theme.slug)
            removeLiveThemeRule(page, renameFrom);
    };

// opts.newName is set when the editor was opened via "New": the editor seeds its colors from
// the theme opts.baseSlug but presents this name, treats the theme as custom (renamable), and saves
// under a new slug without deleting the original.
const makeHost = (
    page: HTMLElement,
    opts?: { newName: string; baseSlug: string },
): IGameThemeEditorHost => ({
    getCurrentThemeName: () => opts?.baseSlug ?? getThemeOfPage(page),

    getNewThemeName: () => opts?.newName ?? null,

    getThemeSource: () => getThemeSourceForSlug(getThemeOfPage(page)),

    getThemeLocations: () => getThemeLocationsForSlug(getThemeOfPage(page)),

    readAppliedVariables: () => {
        const computed = page.ownerDocument.defaultView!.getComputedStyle(page);
        const result: Record<string, string> = {};
        for (const name of themeVariableNames)
            result[name] = computed.getPropertyValue(name).trim();
        return result;
    },

    getThemeDefinition: (slug: string) =>
        getThemeDefinition(page.ownerDocument, slug),

    setLiveVariable: (name: string, value: string | undefined) => {
        if (value === undefined) delete previewOverrides[name];
        else previewOverrides[name] = value;
        applyPreview(page);
    },

    clearLiveOverrides: () => {
        previewOverrides = {};
        applyPreview(page);
    },

    saveToBook: makeSaver("saveToBook", page, opts?.baseSlug),
    saveToCollection: makeSaver("saveToCollection", page, opts?.baseSlug),
    saveToFactorySource: makeSaver("saveToFactorySource", page, opts?.baseSlug),

    // Also one that was saved since the page was loaded, whose rule is in our injected <style>.
    themeExists: (slug: string) =>
        findThemeRules(page.ownerDocument, slug).length > 0,

    deleteFromCollection: async (slug: string) => {
        await postJsonAsync("gameThemeEditor/deleteFromCollection", {
            slug,
        });
        removeLiveThemeRule(page, slug, "collection");
        afterDelete(page, slug);
    },

    deleteFromBook: async (slug: string) => {
        await postJsonAsync("gameThemeEditor/deleteFromBook", { slug });
        removeLiveThemeRule(page, slug, "book");
        afterDelete(page, slug);
    },

    canSaveToFactorySource: async () => {
        const result = await getAsync("gameThemeEditor/canSaveToFactorySource");
        return !!(result && (result as { data?: boolean }).data);
    },

    close: () => hideGameThemeEditor(),
});

// Whether the floating editor is currently open, with a tiny subscription so the toolbox
// (ThemeChooser) can disable the theme dropdown while the editor owns theme changes.
let gameThemeEditorOpen = false;
const openListeners = makeListeners();

/** Whether the floating game theme editor is currently open. */
export const isGameThemeEditorOpen = (): boolean => gameThemeEditorOpen;

/** Subscribe to open/close changes; returns an unsubscribe function. */
export const subscribeGameThemeEditorOpen = openListeners.listen;

// The document the floating panel mounts into. We use the TOP-LEVEL workspace document
// (not the small #page iframe) so the panel can be dragged/resized across the whole Bloom
// window and is never clipped by the page iframe. The live recoloring still targets the page
// document via the host closure, independent of where the panel is shown. All Bloom frames are
// same-origin, so window.top.document is reachable.
const getPanelDocument = (): Document => {
    try {
        if (window.top && window.top.document) return window.top.document;
    } catch {
        // cross-origin (not expected in Bloom) — fall back below
    }
    return document;
};

// Open the editor over the live page; opts.newName starts it as a copy ("New") of the theme
// opts.baseSlug under that name. Shared by the normal and "New" entry points below.
const openEditor = (opts?: { newName: string; baseSlug: string }): void => {
    const page = getBloomPageElement();
    if (!page) return;
    // For a NEW theme based on a theme other than the page's, preview that one, so that the editor
    // reads its colors.
    if (opts && opts.baseSlug !== getThemeOfPage(page)) {
        previewBase = makePreviewBase(page.ownerDocument, opts.baseSlug);
        applyPreview(page);
    }
    // The person can go to another page, or tab, while the editor is open. It is for this page only.
    ToolBox.addWhenClosingToolTask(hideGameThemeEditor);
    const doc = getPanelDocument();
    let container = doc.getElementsByClassName(
        kEditorContainerClass,
    )[0] as HTMLElement;
    if (!container) {
        container = doc.createElement("div");
        // bloom-ui => never saved into the book; second class lets us find/remove it.
        container.classList.add("bloom-ui", kEditorContainerClass);
        // A full-viewport overlay so the floating panel (react-rnd) can be dragged/resized across
        // the window and never lost off-screen. pointer-events none lets clicks outside the panel
        // fall through to the page; the panel itself re-enables pointer-events.
        container.style.cssText =
            "position:fixed;inset:0;z-index:6000;pointer-events:none;";
        doc.body.appendChild(container);
    }
    mount(container, makeHost(page, opts));
    gameThemeEditorOpen = true;
    openListeners.notify();
};

/** Open the editor to edit the theme currently applied to the page. Called from the Games toolbox. */
export const showGameThemeEditor = (): void => openEditor();

/**
 * Open the editor on a brand-new theme, pre-named (e.g. "Untitled Theme 3"), based on the
 * default factory theme (Blue On White) rather than whatever theme is currently applied.
 */
export const showNewGameThemeEditor = (newName: string): void =>
    openEditor({ newName, baseSlug: kDefaultTheme });

/**
 * Open the editor on a new theme that starts as a copy of the theme currently applied to the
 * page (so the user can customize an existing theme under a new name).
 */
export const showCustomizeGameThemeEditor = (newName: string): void => {
    const page = getBloomPageElement();
    openEditor({
        newName,
        baseSlug: page ? getThemeOfPage(page) : kDefaultTheme,
    });
};

/** Close the editor, removing its container and reverting any unsaved live overrides. */
export const hideGameThemeEditor = (): void => {
    if (!gameThemeEditorOpen) return;
    const page = getBloomPageElement();
    clearPreview(page);
    const container = getPanelDocument().getElementsByClassName(
        kEditorContainerClass,
    )[0] as HTMLElement;
    if (container) {
        unmount(container);
        container.remove();
    }
    gameThemeEditorOpen = false;
    openListeners.notify();
};
