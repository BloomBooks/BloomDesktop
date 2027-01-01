import { css } from "@emotion/react";
import EditIcon from "@mui/icons-material/Edit";
import { IconButton, MenuItem } from "@mui/material";
import * as React from "react";
import { useState } from "react";
import BloomButton from "../../../react_components/bloomButton";
import { Div } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import { useMountEffect } from "../../../utils/useMountEffect";
import { getEditablePageBundleExports } from "../../js/workspaceFrames";
import {
    ToolInput,
    ToolSelect,
    ToolSetting,
    ToolSettingsGroup,
} from "../ToolSettings";
import { GamePageAdvancedSettings } from "./GamePageAdvancedSettings";
import {
    changeGame,
    changeGamesOfBook,
    findLevel,
    GameOfBook,
    GamesOfBook,
    getGamesOfBook,
    getPagesOfBook,
    isPlayedPage,
    kGameAttribute,
    kLevelAttribute,
    listenForGames,
    loadGamesOfBook,
    PageInfo,
} from "./gamesOfBook";
import { ChangeGameWithAssistant } from "./ChangeGameWithAssistant";
import { setGameOfPage } from "./setGameOfPage";
import { parseWhatGameScriptUses } from "./scriptedGames";
import { useLevelLabel } from "./useLevelLabel";

const kNew = "new";
const kNone = "none";
const kId = "EditTab.Toolbox.GameTool.WholeGame";

/**
 * The settings on the Start tab of a game page, or of a page that is not played but can be in a game, from what is about the most to what is about the least: the whole game that
 * the page is in, the page, and what is selected on it. What belongs to the game shows the same on each of its pages. A
 * game of one page has no headings, because there is nothing to tell apart.
 */
export const WholeGameSettings: React.FunctionComponent<{
    page: HTMLElement;
    // The settings that the script of a scripted game uses. Undefined for a game without a script.
    whatScriptUses?: string[];
    themeChooser: React.ReactNode;
    // The settings of the page. In a game of one page, those of the game are among them.
    // Undefined for a page that has none.
    pageSettings?: (part: "page" | undefined) => React.ReactNode;
    selectionSettings: React.ReactNode;
}> = (props) => {
    const isUnplayed = !isPlayedPage(props.page);
    const [pages, setPages] = useState<PageInfo[]>();
    // The games are outside of React, and Edit Rounds changes them from the frame of the page.
    useMountEffect(() => {
        const stop = listenForGames(() =>
            // A new array, because the games can be other ones while the pages are the same.
            setPages((old) => old && [...getPagesOfBook()]),
        );
        void loadGamesOfBook().then(setPages);
        return stop;
    });

    // Something else on the page can need what only the frame of the page knows.
    const afterChange = () =>
        getEditablePageBundleExports()?.showGamesOfBook(getGamesOfBook());
    const chooseGame = async (chosen: string) => {
        const oldId = props.page.getAttribute(kGameAttribute) ?? "";
        let newId = chosen;
        if (chosen === kNew) newId = crypto.randomUUID();
        else if (chosen === kNone) newId = "";
        if (newId === oldId) return;
        setGameOfPage(props.page, newId);
        await changeGamesOfBook(
            (games) =>
                newId
                    ? movePageToGame(
                          games,
                          oldId,
                          newId,
                          !!props.whatScriptUses,
                      )
                    : games,
            { [props.page.id]: newId },
        );
        afterChange();
    };

    // The controls read the settings of the game, so they wait for the games.
    if (!pages) return null;
    const gameId = props.page.getAttribute(kGameAttribute) ?? "";
    const games = getGamesOfBook();
    const game = games[gameId];
    const hasOtherPage = (id: string) =>
        pages.some((other) => other.game === id && other.id !== props.page.id);
    // Not a game that no page is in, such as one made by accident. Bloom removes it when the book is opened the next time.
    const gamesWithPages = Object.fromEntries(
        Object.entries(games).filter(
            ([id]) => id === gameId || hasOtherPage(id),
        ),
    );
    // An ordinary page of the book, or a page that Bloom has yet to put in a game.
    if (!game) {
        if (isUnplayed) {
            return (
                <GameChooser
                    gameId=""
                    games={gamesWithPages}
                    hasLabel={true}
                    canBeNew={false}
                    canBeNone={true}
                    onChoose={(id) => void chooseGame(id)}
                    onRename={() => {}}
                />
            );
        }
        return (
            <>
                {props.themeChooser}
                {props.pageSettings?.(undefined)}
                {props.selectionSettings}
            </>
        );
    }
    const hasHeadings = hasOtherPage(gameId) || isUnplayed;
    // A page that is not played by the script shows the settings of its game as the others do.
    const whatGameUses =
        isUnplayed && game.script
            ? parseWhatGameScriptUses(game.scriptUses)
            : props.whatScriptUses;
    const pagePart = (
        <>
            {props.whatScriptUses && (game.levels?.length ?? 0) > 1 && (
                <LevelOfPage page={props.page} game={game} />
            )}
            {props.pageSettings?.(hasHeadings ? "page" : undefined)}
        </>
    );
    return (
        <>
            <ToolSettingsGroup
                testId="whole-game"
                heading="Game"
                headingL10nKey={hasHeadings ? kId : undefined}
            >
                {/* Which game it is, apart from the settings of that game. */}
                <div
                    css={css`
                        display: flex;
                        flex-direction: column;
                        gap: 8px;
                        margin-bottom: 12px;
                    `}
                >
                    <GameChooser
                        key={gameId}
                        gameId={gameId}
                        // A page cannot be played by the script of another game.
                        games={Object.fromEntries(
                            Object.entries(gamesWithPages).filter(
                                ([, other]) =>
                                    !props.whatScriptUses ||
                                    !other.script ||
                                    other.script === game.script,
                            ),
                        )}
                        hasLabel={!hasHeadings}
                        canBeNew={!isUnplayed}
                        canBeNone={isUnplayed}
                        onChoose={(id) => void chooseGame(id)}
                        onRename={(name) =>
                            void changeGame(gameId, (old) => ({
                                ...old,
                                name,
                            })).then(afterChange)
                        }
                    />
                    <ChangeGameWithAssistant gameName={game.name} />
                </div>
                <React.Fragment key={"theme " + gameId}>
                    {props.themeChooser}
                </React.Fragment>
                {hasHeadings && (
                    <GamePageAdvancedSettings
                        key={"settings " + gameId}
                        page={props.page}
                        choosePage={() => {}}
                        only={
                            whatGameUses && [
                                ...whatGameUses,
                                // Never for the script to say.
                                "keepPlayerOnPageUntilFinished",
                            ]
                        }
                        part="game"
                    />
                )}
                {whatGameUses?.includes("rounds") && <EditRoundsButton />}
            </ToolSettingsGroup>
            {hasHeadings && props.pageSettings && (
                <>
                    <Divider />
                    <ToolSettingsGroup
                        testId="this-page"
                        heading="Page"
                        headingL10nKey="EditTab.Toolbox.GameTool.ThisPage"
                    >
                        {pagePart}
                    </ToolSettingsGroup>
                </>
            )}
            {!hasHeadings && pagePart}
            {props.selectionSettings && (
                <>
                    <Divider />
                    {props.selectionSettings}
                </>
            )}
        </>
    );
};

// The level that plays when the reader comes to the page without a button that says which. The page shows it while it is
// edited, too. It has no label, because "Level 1" says it.
const LevelOfPage: React.FunctionComponent<{
    page: HTMLElement;
    game: GameOfBook;
}> = (props) => {
    const getLabel = useLevelLabel();
    const label = useL10n("Level", "EditTab.Toolbox.GameTool.LevelOfPage");
    // The page has the choice, and the game can lose that level or be another one while this shows.
    const [, setChanges] = useState(0);
    const levelId = findLevel(
        props.game,
        props.page.getAttribute(kLevelAttribute),
    )!.id;
    return (
        <div className="tool-setting" data-testid="level-of-page">
            <ToolSelect
                value={levelId}
                inputProps={{ "aria-label": label }}
                onChange={(event) => {
                    const id = event.target.value as string;
                    props.page.setAttribute(kLevelAttribute, id);
                    setChanges((old) => old + 1);
                    // Such as the number of pictures.
                    getEditablePageBundleExports()?.showGamesOfBook(
                        getGamesOfBook(),
                    );
                }}
            >
                {props.game.levels!.map((level, i) => (
                    <MenuItem key={level.id} value={level.id}>
                        <div>{getLabel(i + 1)}</div>
                    </MenuItem>
                ))}
            </ToolSelect>
        </div>
    );
};

const Divider: React.FunctionComponent = () => (
    <div
        css={css`
            border-top: 1px solid #5a5a5a;
        `}
    />
);

// Opens the table of the rounds of a scripted game.
const EditRoundsButton: React.FunctionComponent = () => (
    <div className="tool-setting">
        <BloomButton
            css={css`
                // The toolbox colors every span.
                && span {
                    color: white;
                }
            `}
            l10nKey="EditTab.Toolbox.GameTool.LevelsAndRoundsButton"
            enabled={true}
            hasText={true}
            data-testid="edit-rounds"
            onClick={() =>
                getEditablePageBundleExports()!.showEditRoundsDialog()
            }
        >
            Levels and Rounds...
        </BloomButton>
    </div>
);

// Which game the page is in, with a button to change its name.
const GameChooser: React.FunctionComponent<{
    gameId: string;
    games: GamesOfBook;
    hasLabel: boolean;
    // Whether the menu offers to make a new game.
    canBeNew: boolean;
    // Whether the menu offers to be in no game.
    canBeNone: boolean;
    onChoose: (id: string) => void;
    onRename: (name: string) => void;
}> = (props) => {
    const [newName, setNewName] = useState<string>();
    const rename = useL10n("Rename game", kId + ".Rename");
    // "" for a page that is in no game yet.
    const oldName = props.games[props.gameId]?.name ?? "";
    const finish = () => {
        const trimmed = newName?.trim();
        setNewName(undefined);
        if (trimmed && trimmed !== oldName) props.onRename(trimmed);
    };
    const chooser =
        newName === undefined ? (
            <div className="tool-setting-row">
                <ToolSelect
                    value={props.gameId || kNone}
                    onChange={(event) =>
                        props.onChoose(event.target.value as string)
                    }
                >
                    {props.canBeNone && (
                        <MenuItem value={kNone}>
                            <Div l10nKey="EditTab.Toolbox.DragActivity.None">
                                None
                            </Div>
                        </MenuItem>
                    )}
                    {Object.entries(props.games).map(([id, { name }]) => (
                        <MenuItem key={id} value={id}>
                            <div>{name}</div>
                        </MenuItem>
                    ))}
                    {props.canBeNew && (
                        <MenuItem value={kNew}>
                            <Div l10nKey={kId + ".New"}>New game</Div>
                        </MenuItem>
                    )}
                </ToolSelect>
                {props.gameId && (
                    <IconButton
                        size="small"
                        aria-label={rename}
                        title={rename}
                        data-testid="rename-game"
                        onClick={() => setNewName(oldName)}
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
        ) : (
            <ToolInput
                type="text"
                autoFocus={true}
                data-testid="game-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onBlur={finish}
                onKeyDown={(e) => {
                    if (e.key === "Enter") finish();
                    if (e.key === "Escape") setNewName(undefined);
                }}
            />
        );
    return props.hasLabel ? (
        <ToolSetting label="Game" l10nKey={kId + ".Game"}>
            {chooser}
        </ToolSetting>
    ) : (
        <div className="tool-setting">{chooser}</div>
    );
};

/**
 * The games after a page has gone from one to another. A game that is not there yet is made like the one that the page
 * leaves. A game without a script gets the script and the levels when a page comes that needs them.
 */
export function movePageToGame(
    games: GamesOfBook,
    oldId: string,
    newId: string,
    needsScript: boolean,
): GamesOfBook {
    const old = games[oldId];
    const target = games[newId];
    if (!target) {
        return { ...games, [newId]: { ...old, name: makeUnusedName(games) } };
    }
    if (!needsScript || target.script) return games;
    const { script, scriptUses, levels } = old;
    return { ...games, [newId]: { ...target, script, scriptUses, levels } };
}

function makeUnusedName(games: GamesOfBook): string {
    const names = Object.values(games).map((game) => game.name);
    let number = 1;
    while (names.includes(`Game ${number}`)) number++;
    return `Game ${number}`;
}
