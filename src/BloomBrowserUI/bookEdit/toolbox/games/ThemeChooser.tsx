import { css } from "@emotion/react";
import * as React from "react";
import { useEffect, useState } from "react";
import { getBloomPageElement } from "../../../utils/shared";
import { getVariationsOnClass } from "../../../utils/getVariationsOnClass";
import MenuItem from "@mui/material/MenuItem";
import Divider from "@mui/material/Divider";
import { Div } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import { InfoIconUrl } from "../../../react_components/icons/InfoIconUrl";
import { ToolSelect, ToolSetting, ToolSettingsGroup } from "../ToolSettings";
import EditIcon from "@mui/icons-material/Edit";
import IconButton from "@mui/material/IconButton";
import { getAsync } from "../../../utils/bloomApi";
import { changeGame, getGameOfPage, kGameAttribute } from "./gamesOfBook";
import { useMountEffect } from "../../../utils/useMountEffect";
import { isLegacyThemeCssLoaded } from "../../bookAndPageSettings/appearanceThemeUtils";
import {
    showGameThemeEditor,
    showNewGameThemeEditor,
    showCustomizeGameThemeEditor,
    isGameThemeEditorOpen,
    subscribeGameThemeEditorOpen,
    getThemeSourceForSlug,
    isFactoryThemeSlug,
    resolveThemeHeaderColors,
} from "./gameThemeEditorHost";

// Sentinel values for the "New…" and "Customize…" items in the theme dropdown (not real themes).
const kNewThemeValue = "__new_game_theme__";
const kCustomizeThemeValue = "__customize_game_theme__";

const kMissingThemeDataAttribute = "data-missing-game-theme";
const kDefaultTheme = "blue-on-white";

// The theme of the game page that the person was on last. There is a new ThemeChooser for each page, so it is here.
let themeOfLastGamePage = "";

const isMissingTheme = (themeName: string): boolean => {
    const page = getBloomPageElement();
    const missingTheme = page?.getAttribute(kMissingThemeDataAttribute);
    return missingTheme === themeName;
};

function getThemeLabel(themeName: string): string {
    return themeName
        .split("-")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
}

// The theme belongs to the game that the page is in. Bloom gives its other pages the class.
function saveThemeOfGame(page: HTMLElement, theme: string): void {
    const game = getGameOfPage(page);
    if (!game || game.theme === theme) return;
    void changeGame(page.getAttribute(kGameAttribute)!, (old) => ({
        ...old,
        theme,
    }));
}

export const ThemeChooser: React.FunctionComponent<{
    pageGeneration: number; // to force re-render when the page changes
}> = (props) => {
    // The set of possible themes, derived from stylesheet rules that start with a dot
    // followed by gameThemePrefix
    const [themes, setThemes] = useState<string[]>([]);
    const gameThemePrefix = "game-theme-";
    // The theme of the current page, derived from any class on the .bloom-page that starts with
    // gameThemePrefix, or "default" if there is none (but migration code and this tool makes sure
    // that game pages always do).
    const [currentTheme, setCurrentThemeState] = useState("");
    const setCurrentTheme = (theme: string) => {
        themeOfLastGamePage = theme;
        setCurrentThemeState(theme);
    };
    // While the floating theme editor is open it owns theme changes, so we disable the
    // dropdown to avoid switching themes out from under it. The editor can be closed from
    // its own controls, so we track its open state via the host's subscription.
    const [editorOpen, setEditorOpen] = useState(isGameThemeEditorOpen());
    // Bumped when the editor closes, so we re-scan the available themes: a save may have added
    // or renamed one (a rename removes the old name's rule from the page).
    const [themesRefreshKey, setThemesRefreshKey] = useState(0);
    useMountEffect(() => {
        setEditorOpen(isGameThemeEditorOpen());
        return subscribeGameThemeEditorOpen(() => {
            const open = isGameThemeEditorOpen();
            setEditorOpen(open);
            if (!open) setThemesRefreshKey((k) => k + 1);
        });
    });
    // Whether Bloom is running from source (developers can edit factory themes). Non-developers
    // don't get the edit button on factory themes, since they can't change them.
    const [isDeveloper, setIsDeveloper] = useState(false);
    useMountEffect(() => {
        getAsync("gameThemeEditor/canSaveToFactorySource").then((result) => {
            setIsDeveloper(!!(result && (result as { data?: boolean }).data));
        });
    });
    // Tooltip for the edit (pencil) button that opens the game theme editor.
    const editThemeColorsTitle = useL10n(
        "Edit theme colors",
        "EditTab.Toolbox.Games.EditThemeColors",
    );
    const currentThemeIsFactory = React.useMemo(
        () => isFactoryThemeSlug(currentTheme),
        // Re-evaluate when the page changes too, since the available stylesheets can change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [currentTheme, props.pageGeneration],
    );
    // A book with the legacy look does not use customBookStyles2.css, where the editor saves a theme.
    const canMakeThemes = React.useMemo(() => {
        const page = getBloomPageElement();
        return !!page && !isLegacyThemeCssLoaded(page.ownerDocument);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.pageGeneration]);
    // Each dropdown item previews its theme by using that theme's header colors (the menu
    // items only render while the dropdown is open, so this styling shows only then).
    const headerColors = React.useMemo(() => {
        const map: Record<string, { bg: string; color: string }> = {};
        for (const theme of themes)
            map[theme] = resolveThemeHeaderColors(theme);
        return map;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [themes, props.pageGeneration]);
    // Which themes are factory (built-in) vs custom. We only run the localization system on
    // factory names; custom theme names are user-defined and not in our localization system, so
    // looking them up just clutters the screen with "untranslated" warnings.
    const themeIsFactory = React.useMemo(() => {
        const map: Record<string, boolean> = {};
        for (const theme of themes) map[theme] = isFactoryThemeSlug(theme);
        return map;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [themes, props.pageGeneration]);
    // The dropdown lists factory themes first, then a divider and "New…", then the user's
    // custom themes. Partition the (already sorted) themes accordingly.
    const factoryThemes = React.useMemo(
        () => themes.filter((theme) => themeIsFactory[theme]),
        [themes, themeIsFactory],
    );
    const customThemes = React.useMemo(
        () => themes.filter((theme) => !themeIsFactory[theme]),
        [themes, themeIsFactory],
    );
    // Render one theme as a dropdown item, previewing it with its own header colors.
    const renderThemeItem = (theme: string) => (
        <MenuItem
            value={theme}
            key={theme}
            disabled={false}
            // Inline style so the theme's header colors win over MUI's hover/selected background.
            style={{
                backgroundColor: headerColors[theme]?.bg || undefined,
                color: headerColors[theme]?.color || undefined,
            }}
        >
            {themeIsFactory[theme] ? (
                <Div
                    l10nKey={`EditTab.Toolbox.Games.Themes.${theme}`}
                    // Suppress the "untranslated" warning: dev-added source
                    // themes won't have localization entries either.
                    temporarilyDisableI18nWarning={true}
                >
                    {isMissingTheme(theme)
                        ? `(Missing) ${getThemeLabel(theme)}`
                        : getThemeLabel(theme)}
                </Div>
            ) : (
                // Custom theme: render the name as-is; never run localization.
                <span>
                    {isMissingTheme(theme)
                        ? `(Missing) ${getThemeLabel(theme)}`
                        : getThemeLabel(theme)}
                </span>
            )}
        </MenuItem>
    );
    // A fresh, unused "Untitled Theme N" name for a brand-new or customized theme.
    const nextUntitledName = () => {
        let n = 1;
        while (themes.includes(`untitled-theme-${n}`)) n++;
        return `Untitled Theme ${n}`;
    };
    // "New…": a brand-new theme based on the default factory theme (Blue On White).
    const handleNewTheme = () => showNewGameThemeEditor(nextUntitledName());
    // "Customize…": a new theme that starts as a copy of the theme currently applied.
    const handleCustomizeTheme = () =>
        showCustomizeGameThemeEditor(nextUntitledName());
    const handleChooseTheme = (event) => {
        const newTheme = event.target.value;
        if (newTheme === kNewThemeValue) {
            handleNewTheme();
            return;
        }
        if (newTheme === kCustomizeThemeValue) {
            handleCustomizeTheme();
            return;
        }
        if (newTheme === currentTheme) {
            return;
        }
        const page = getBloomPageElement();
        if (page) {
            // When all goes well, it should be enough to just remove the theme class that
            // corresponds to the current theme. But when things go wrong, some other theme
            // class might be hanging around, and having two of them produces unpredictable
            // results. So play safe and remove any game theme class.
            for (const className of Array.from(page.classList)) {
                if (className.startsWith(gameThemePrefix)) {
                    page.classList.remove(className);
                }
            }

            if (isMissingTheme(newTheme)) {
                // If selecting a missing theme, actually apply kDefaultTheme but show the missing theme as selected
                page.classList.add(`${gameThemePrefix}${kDefaultTheme}`);
                setCurrentTheme(newTheme);
            } else {
                // Clear any missing theme data when selecting an available theme
                page.removeAttribute(kMissingThemeDataAttribute);
                page.classList.add(`${gameThemePrefix}${newTheme}`);
                setCurrentTheme(newTheme);
                saveThemeOfGame(page, newTheme);
            }
        }
    };
    useEffect(() => {
        const page = getBloomPageElement();
        // The toolbox can finish loading before the page has its .bloom-page. Once the page is
        // ready, GameTool bumps pageGeneration, which runs this effect again.
        if (!page) return;
        const missingThemeName = page.getAttribute(kMissingThemeDataAttribute);
        const pageThemeName =
            missingThemeName ||
            Array.from(page.classList)
                .find((c) => c.startsWith(gameThemePrefix))
                ?.substring(gameThemePrefix.length);
        if (
            !pageThemeName &&
            page.getAttribute("data-tool-id") === "game" &&
            // The last game page can have been in another book, with themes of its own.
            getThemeSourceForSlug(themeOfLastGamePage) !== "none"
        ) {
            // it's a new game page and we've been on a game page this session.
            // Update the page to match the theme of the page we were on previously.
            page.classList.add(`${gameThemePrefix}${themeOfLastGamePage}`);
            setCurrentTheme(themeOfLastGamePage);
            saveThemeOfGame(page, themeOfLastGamePage);
        } else {
            setCurrentTheme(pageThemeName || kDefaultTheme);
            // The theme editor puts a theme that was just made or renamed on the page.
            if (pageThemeName) saveThemeOfGame(page, pageThemeName);
        }

        // Figure out the values for the theme menu. We do this by finding ALL the style
        // definitions in the page that have a selector starting with game-theme-. The ones we expect
        // come from gameThemes.less, but if a user defines one in customStyles.css, we will find it
        // and offer it.
        getVariationsOnClass(
            gameThemePrefix,
            page.ownerDocument,
            (stylesheetThemes) => {
                // Ensure kDefaultTheme is always available
                const availableThemes = stylesheetThemes.includes(kDefaultTheme)
                    ? stylesheetThemes
                    : [kDefaultTheme, ...stylesheetThemes];

                const isThemeAvailableInStylesheets =
                    pageThemeName && stylesheetThemes.includes(pageThemeName);

                if (pageThemeName && !isThemeAvailableInStylesheets) {
                    // Theme is missing - store it and fall back to kDefaultTheme
                    page.setAttribute(
                        kMissingThemeDataAttribute,
                        pageThemeName,
                    );
                    page.classList.remove(`${gameThemePrefix}${pageThemeName}`);
                    page.classList.add(`${gameThemePrefix}${kDefaultTheme}`);
                    setCurrentTheme(pageThemeName);

                    // Add the missing theme to the list for display
                    const themesWithMissing = [
                        ...availableThemes,
                        pageThemeName,
                    ];
                    setThemes(themesWithMissing.sort());
                } else {
                    if (missingThemeName && isThemeAvailableInStylesheets) {
                        // Theme was missing; now it isn't.
                        page.removeAttribute(kMissingThemeDataAttribute);
                        page.classList.remove(
                            `${gameThemePrefix}${kDefaultTheme}`,
                        );
                        page.classList.add(
                            `${gameThemePrefix}${pageThemeName}`,
                        );
                    }
                    setThemes(availableThemes.sort());
                }
            },
        );

        // We don't need to run again if currentTheme changes, since it can only change to something
        // that's already in the list (except just possibly when pageGeneration changes). We also
        // re-run when the editor closes (themesRefreshKey), since a save/rename may have changed
        // the set of themes.
    }, [props.pageGeneration, themesRefreshKey]);
    return (
        <ToolSettingsGroup>
            <ToolSetting
                l10nKey="EditTab.Toolbox.Games.Theme"
                labelIcon={
                    <InfoIconUrl
                        href="https://docs.bloomlibrary.org/custom-game-theme"
                        l10nKey="Common.LearnMore"
                        css={css`
                            max-width: 100px;
                        `}
                        placement="top"
                        slotProps={{
                            // This pulls the whole thing closer to the icon, which I think looks better,
                            // and may help make it easier to move the mouse to the link in the tooltip.
                            // without it going away.
                            popper: {
                                modifiers: [
                                    {
                                        name: "offset",
                                        options: {
                                            offset: [0, -8],
                                        },
                                    },
                                ],
                            },
                            // This fiddle, suggested by copilot, prevents the tooltip from
                            // being much wider than the text inside it.
                            tooltip: {
                                sx: {
                                    maxWidth: "fit-content",
                                    width: "auto",
                                    whiteSpace: "nowrap",
                                },
                            },
                        }}
                    />
                }
            >
                <div className="tool-setting-row">
                    <ToolSelect
                        value={currentTheme}
                        disabled={editorOpen}
                        onChange={(event) => {
                            handleChooseTheme(event);
                        }}
                        inputProps={{
                            name: "style",
                            id: "game-theme-dropdown",
                        }}
                        css={css`
                            // While the editor is open the dropdown is disabled (so themes can't be
                            // switched out from under it), but MUI's default disabled styling greys the
                            // text to near-invisible on the dark toolbox. Keep it readable.
                            .MuiSelect-select.Mui-disabled {
                                opacity: 1;
                                color: white !important;
                                -webkit-text-fill-color: white !important;
                            }
                        `}
                    >
                        {/* Factory themes first, then a divider, then "New…", then custom themes. */}
                        {factoryThemes.map(renderThemeItem)}
                        <Divider />
                        {/* Not themes: "New…" starts from Blue On White; "Customize…" copies the
                        current theme. Both open the editor on a new, unsaved theme. */}
                        <MenuItem
                            value={kNewThemeValue}
                            key={kNewThemeValue}
                            disabled={!canMakeThemes}
                        >
                            <Div l10nKey="EditTab.Toolbox.Games.NewTheme">
                                New…
                            </Div>
                        </MenuItem>
                        <MenuItem
                            value={kCustomizeThemeValue}
                            key={kCustomizeThemeValue}
                            disabled={!canMakeThemes}
                        >
                            <Div l10nKey="EditTab.Toolbox.Games.CustomizeTheme">
                                Customize…
                            </Div>
                        </MenuItem>
                        {customThemes.map(renderThemeItem)}
                    </ToolSelect>
                    {/* Non-developers can't change factory themes, so don't offer the edit button
                    for them on a factory theme (they can still use "New…" to make a copy). */}
                    {(currentThemeIsFactory ? isDeveloper : canMakeThemes) && (
                        <IconButton
                            id="game-theme-edit-button"
                            size="small"
                            // Opens the floating game theme editor over the live page so it can recolor
                            // the real game in real time. Mounted from here (toolbox) into the page document.
                            onClick={() => showGameThemeEditor()}
                            title={editThemeColorsTitle}
                            css={css`
                                color: white !important;
                                flex-shrink: 0;
                                // What is drawn of it ends where the dropdowns below do.
                                padding: 2px;
                                margin-right: -4px;
                            `}
                        >
                            <EditIcon fontSize="small" />
                        </IconButton>
                    )}
                </div>
            </ToolSetting>
        </ToolSettingsGroup>
    );
};
