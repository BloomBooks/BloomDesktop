// Bloom-side host for the self-contained game theme editor project (src/gameThemeEditor).
//
// This runs in the TOOLBOX iframe (which is served live by vite dev), and reaches the live
// editable page cross-frame via getBloomPageElement() — exactly the pattern ThemeChooser already
// uses to apply theme classes. It mounts the editor panel into a bloom-ui container inside the
// editable-page document so the panel floats over the real game and can recolor it in real time.
//
// We deliberately do NOT route through the page-frame bundle (editablePageBundle): on this
// branch that bundle is not served by vite dev (see ViteReadMe.txt), so a page-frame export
// would be stale/missing during development. Driving from the toolbox works in dev and prod.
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
import { getBloomPageElement } from "../../../utils/shared";
import { ToolBox } from "../toolbox";

const kGameThemePrefix = "game-theme-";
const kEditorContainerClass = "bloom-ui-game-theme-editor";
// Live-preview <style> element: marked bloom-ui so Bloom never saves it into the book.
const kPreviewStyleId = "gameThemeEditorPreviewStyle";

const getCurrentSlug = (page: HTMLElement): string => {
    const missing = page.getAttribute("data-missing-game-theme");
    if (missing) return missing;
    const cls = Array.from(page.classList).find((c) =>
        c.startsWith(kGameThemePrefix),
    );
    return cls ? cls.substring(kGameThemePrefix.length) : "";
};

/** Where a theme is defined. "none" means new/unsaved (only an injected <style>, or absent). */
export type ThemeSource = "factory" | "collection" | "book" | "none";

const classifyStylesheet = (
    href: string | null,
): "collection" | "book" | "factory" | "inline" => {
    if (!href) return "inline"; // an injected <style> (transient)
    if (href.includes("customCollectionStyles")) return "collection";
    if (href.includes("customBookStyles")) return "book";
    return "factory"; // a shipped file such as Games2027.css
};

/** Which stylesheets currently define a theme slug. */
export interface ThemeLocations {
    inCollection: boolean;
    inBook: boolean;
    inFactory: boolean;
}

/** Find which stylesheet kinds (collection/book/factory) currently define a theme slug. */
export const getThemeLocationsForSlug = (slug: string): ThemeLocations => {
    const result: ThemeLocations = {
        inCollection: false,
        inBook: false,
        inFactory: false,
    };
    const page = getBloomPageElement();
    if (!page || !slug) return result;
    const re = new RegExp(`\\.${kGameThemePrefix}${slug}(?![\\w-])`);
    for (const sheet of Array.from(page.ownerDocument.styleSheets)) {
        let rules: CSSRuleList;
        try {
            rules = sheet.cssRules;
        } catch {
            continue; // cross-origin; skip
        }
        let definesSlug = false;
        for (const rule of Array.from(rules)) {
            // Duck-type instead of `instanceof CSSStyleRule`: these rules belong to the page
            // document's realm, so instanceof against this (toolbox) realm's CSSStyleRule fails.
            const selector = (rule as CSSStyleRule).selectorText;
            if (selector && re.test(selector)) {
                definesSlug = true;
                break;
            }
        }
        if (!definesSlug) continue;
        const where = classifyStylesheet(sheet.href);
        if (where === "collection") result.inCollection = true;
        else if (where === "book") result.inBook = true;
        else if (where === "factory") result.inFactory = true;
    }
    return result;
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
    const re = new RegExp(`\\.${kGameThemePrefix}${slug}(?![\\w-])`);
    for (const sheet of Array.from(doc.styleSheets)) {
        if (where && classifyStylesheet(sheet.href) !== where) continue;
        let rules: CSSRuleList;
        try {
            rules = sheet.cssRules;
        } catch {
            continue;
        }
        for (let i = rules.length - 1; i >= 0; i--) {
            const selector = (rules[i] as CSSStyleRule).selectorText;
            if (selector && re.test(selector)) {
                try {
                    sheet.deleteRule(i);
                } catch {
                    // some stylesheets disallow deletion; ignore
                }
            }
        }
    }
};

// The theme to fall back to when the current theme is deleted entirely. blue-on-white is a
// built-in factory theme that always exists. It's also the base for a brand-"New" theme.
const kDefaultThemeSlug = "blue-on-white";

const switchPageToTheme = (page: HTMLElement, slug: string) => {
    for (const c of Array.from(page.classList))
        if (c.startsWith(kGameThemePrefix)) page.classList.remove(c);
    page.removeAttribute("data-missing-game-theme");
    page.classList.add(`${kGameThemePrefix}${slug}`);
};

// After deleting a theme from one location, if it no longer exists anywhere, clean up any
// leftover live rule and move the page to the default theme so it isn't left referencing nothing.
const afterDelete = (page: HTMLElement, slug: string) => {
    const loc = getThemeLocationsForSlug(slug);
    if (!loc.inCollection && !loc.inBook && !loc.inFactory) {
        removeLiveThemeRule(page, slug);
        switchPageToTheme(page, kDefaultThemeSlug);
    }
};

/**
 * What a theme gives a CSS custom property. We measure it off a throwaway .bloom-page element
 * carrying the theme's class, letting the browser's real cascade derive the value exactly as it
 * would on a real page.
 */
const resolveThemeVariable = (
    doc: Document,
    slug: string,
    name: string,
): string => {
    const probe = doc.createElement("div");
    probe.className = `bloom-ui bloom-page ${kGameThemePrefix}${slug}`;
    probe.style.cssText =
        "position:absolute;left:-9999px;top:-9999px;width:0;height:0;visibility:hidden;";
    doc.body.appendChild(probe);
    const value = doc
        .defaultView!.getComputedStyle(probe)
        .getPropertyValue(name)
        .trim();
    probe.remove();
    return value;
};

/** Resolve a theme's header colors (background + text) so the chooser can preview each theme. */
export const resolveThemeHeaderColors = (
    slug: string,
): { bg: string; color: string } => {
    const page = getBloomPageElement();
    if (!page || !slug) return { bg: "", color: "" };
    const resolve = (name: string) =>
        resolveThemeVariable(page.ownerDocument, slug, name);
    return {
        bg: resolve("--game-header-bg-color"),
        color: resolve("--game-header-color"),
    };
};

/** The variables of the editor that the rule of a theme sets, as the page has loaded them. */
const getThemeDefinition = (
    doc: Document,
    slug: string,
): Record<string, string> => {
    const result: Record<string, string> = {};
    if (!slug) return result;
    // Match the theme's own class but not a longer name that merely starts with it.
    const re = new RegExp(`\\.${kGameThemePrefix}${slug}(?![\\w-])`);
    // Scan the PAGE document's stylesheets (where Games2027.css and customCollectionStyles.css
    // are loaded), not the toolbox's.
    for (const sheet of Array.from(doc.styleSheets)) {
        let rules: CSSRuleList;
        try {
            rules = sheet.cssRules;
        } catch {
            continue; // cross-origin stylesheet; skip
        }
        for (const rule of Array.from(rules)) {
            // Duck-type rather than `instanceof CSSStyleRule`: rules come from the page
            // document's realm, where instanceof against this realm's class fails.
            const styleRule = rule as CSSStyleRule;
            if (!styleRule.selectorText || !styleRule.style) continue;
            if (!re.test(styleRule.selectorText)) continue;
            for (const name of themeVariableNames) {
                const value = styleRule.style.getPropertyValue(name).trim();
                if (value) result[name] = value;
            }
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
    return Object.fromEntries(
        themeVariables.map((variable) => [
            variable.name,
            definition[variable.name] ??
                getValueWhenUnset(variable) ??
                resolveThemeVariable(doc, slug, variable.name),
        ]),
    );
};

// Rebuild the live-preview style element from the current override map. We use !important on the
// custom properties so the preview wins over the theme rule regardless of selector specificity or
// stylesheet order, and keep it in a bloom-ui element so it is never persisted into the saved page.
const previewOverrides: Record<string, string> = {};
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

// Forget all pending preview overrides. Done separately from removing the <style> so we can
// always clear the map even if the page is gone, preventing stale overrides leaking into a
// later session/page.
const clearPreviewOverrides = () => {
    for (const key of Object.keys(previewOverrides))
        delete previewOverrides[key];
};

const clearPreview = (page: HTMLElement) => {
    clearPreviewOverrides();
    previewBase = {};
    const style = page.ownerDocument.getElementById(kPreviewStyleId);
    if (style) style.remove();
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

// Save the theme with one of the endpoints of GameThemeEditorApi.cs, and show it on the page.
const saveTheme = async (
    endpoint: "saveToBook" | "saveToCollection" | "saveToFactorySource",
    page: HTMLElement,
    basedOn: string,
    theme: Theme,
    renameFrom?: string,
) => {
    // This throws, and the editor says so, when C# could not save it.
    const reply = (await postJsonAsync(`gameThemeEditor/${endpoint}`, {
        ...theme,
        renameFrom,
        // C# keeps what else the rule of this theme has.
        basedOn,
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
    getCurrentThemeName: () => opts?.baseSlug ?? getCurrentSlug(page),

    getNewThemeName: () => opts?.newName ?? null,

    isFactoryTheme: () =>
        opts?.newName ? false : isFactoryThemeSlug(getCurrentSlug(page)),

    getThemeSource: () =>
        opts?.newName ? "none" : getThemeSourceForSlug(getCurrentSlug(page)),

    getThemeLocations: () =>
        opts?.newName
            ? { inCollection: false, inBook: false }
            : (() => {
                  const l = getThemeLocationsForSlug(getCurrentSlug(page));
                  return { inCollection: l.inCollection, inBook: l.inBook };
              })(),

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
        clearPreviewOverrides();
        applyPreview(page);
    },

    saveToBook: (theme: Theme, renameFrom?: string) =>
        saveTheme(
            "saveToBook",
            page,
            opts?.baseSlug ?? getCurrentSlug(page),
            theme,
            renameFrom,
        ),

    saveToCollection: (theme: Theme, renameFrom?: string) =>
        saveTheme(
            "saveToCollection",
            page,
            opts?.baseSlug ?? getCurrentSlug(page),
            theme,
            renameFrom,
        ),

    saveToFactorySource: (theme: Theme, renameFrom?: string) =>
        saveTheme(
            "saveToFactorySource",
            page,
            opts?.baseSlug ?? getCurrentSlug(page),
            theme,
            renameFrom,
        ),

    themeExists: (slug: string) => {
        const l = getThemeLocationsForSlug(slug);
        return l.inCollection || l.inBook || l.inFactory;
    },

    deleteFromCollection: async (slug: string) => {
        await postJsonAsync("gameThemeEditor/deleteFromCollection", { slug });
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
const openListeners = new Set<() => void>();
const notifyOpenChange = () => openListeners.forEach((l) => l());

/** Whether the floating game theme editor is currently open. */
export const isGameThemeEditorOpen = (): boolean => gameThemeEditorOpen;

/** Subscribe to open/close changes; returns an unsubscribe function. */
export const subscribeGameThemeEditorOpen = (
    listener: () => void,
): (() => void) => {
    openListeners.add(listener);
    return () => {
        openListeners.delete(listener);
    };
};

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
    if (opts && opts.baseSlug !== getCurrentSlug(page)) {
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
    notifyOpenChange();
};

/** Open the editor to edit the theme currently applied to the page. Called from the Games toolbox. */
export const showGameThemeEditor = (): void => openEditor();

/**
 * Open the editor on a brand-new theme, pre-named (e.g. "Untitled Theme 3"), based on the
 * default factory theme (Blue On White) rather than whatever theme is currently applied.
 */
export const showNewGameThemeEditor = (newName: string): void =>
    openEditor({ newName, baseSlug: kDefaultThemeSlug });

/**
 * Open the editor on a new theme that starts as a copy of the theme currently applied to the
 * page (so the user can customize an existing theme under a new name).
 */
export const showCustomizeGameThemeEditor = (newName: string): void => {
    const page = getBloomPageElement();
    openEditor({
        newName,
        baseSlug: page ? getCurrentSlug(page) : kDefaultThemeSlug,
    });
};

/** Close the editor, removing its container and reverting any unsaved live overrides. */
export const hideGameThemeEditor = (): void => {
    if (!gameThemeEditorOpen) return;
    const page = getBloomPageElement();
    if (page) clearPreview(page);
    else {
        // page gone: at least forget the preview so it can't leak
        clearPreviewOverrides();
        previewBase = {};
    }
    const container = getPanelDocument().getElementsByClassName(
        kEditorContainerClass,
    )[0] as HTMLElement;
    if (container) {
        unmount(container);
        container.remove();
    }
    gameThemeEditorOpen = false;
    notifyOpenChange();
};
