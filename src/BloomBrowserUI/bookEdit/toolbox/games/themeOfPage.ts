// The color theme of a game page, which is a class on the page.

export const kGameThemePrefix = "game-theme-";

// On a page whose theme the book does not have: the name of that theme. Its class is that of the default theme.
export const kMissingThemeAttribute = "data-missing-game-theme";

/** Take off the page any theme that it has, also one that was missing. */
export const removeThemeOfPage = (page: HTMLElement) => {
    for (const c of Array.from(page.classList))
        if (c.startsWith(kGameThemePrefix)) page.classList.remove(c);
    page.removeAttribute(kMissingThemeAttribute);
};

/** Give the page this theme instead of any that it has, and forget one that was missing. */
export const switchPageToTheme = (page: HTMLElement, slug: string) => {
    removeThemeOfPage(page);
    page.classList.add(`${kGameThemePrefix}${slug}`);
};
