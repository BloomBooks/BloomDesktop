import { css } from "@emotion/react";
import * as React from "react";
import { useState } from "react";
import { Div } from "../../../react_components/l10nComponents";
import { BloomCheckbox } from "../../../react_components/BloomCheckBox";
import { useL10n } from "../../../react_components/l10nHooks";
import { TriangleCollapse } from "../../../react_components/TriangleCollapse";
import { parseNavigationURL } from "../../../react_components/LinkTargetChooser/parseNavigationURL";
import {
    readWritableGamePageSettings,
    setGamePageSetting,
    WritableGamePageSettings,
} from "./gamePageSettingsWriter";

// The collapsed "Advanced" part of the Game tool's Start tab on a drag or multiple-choice page: a
// control for each setting that Bloom carries out on the page while it is played (design §2.7 item
// 1). Each control writes its setting through setGamePageSetting as soon as it changes. The layout
// and words are a first proposal; they live in this one component so that they are cheap to change.
//
// choosePage shows a way to choose a page of the book, starting from the given link ("#<page id>",
// or "" for none), and calls back with the chosen link, or "" for none. children, if any, come first
// in the Advanced part: the controls for the selected piece.
//
// only, if given, names the settings to show, and they show at once, with nothing to open. A scripted game
// gives the settings that its script uses, which can be none.
//
// page is null or undefined while the page's frame has yet to load, as it can when Bloom starts. There is
// nothing to show then: the Game tool renders again when the page is there.
export const GamePageAdvancedSettings: React.FunctionComponent<{
    page: HTMLElement | null | undefined;
    choosePage: (currentLink: string, onChosen: (link: string) => void) => void;
    only?: string[];
    children?: React.ReactNode;
}> = (props) =>
    props.page ? (
        <SettingsOfPage
            page={props.page}
            choosePage={props.choosePage}
            only={props.only}
        >
            {props.children}
        </SettingsOfPage>
    ) : null;

// The controls, for a page that is there.
const SettingsOfPage: React.FunctionComponent<{
    page: HTMLElement;
    choosePage: (currentLink: string, onChosen: (link: string) => void) => void;
    only?: string[];
    children?: React.ReactNode;
}> = (props) => {
    const shows = (name: keyof WritableGamePageSettings) =>
        !props.only || props.only.includes(name);
    const [settings, setSettings] = useState<WritableGamePageSettings>(() =>
        readWritableGamePageSettings(props.page),
    );
    const [scoreText, setScoreText] = useState(settings.addScoreTo ?? "");
    const change = <K extends keyof WritableGamePageSettings>(
        name: K,
        value: WritableGamePageSettings[K],
    ) => {
        setGamePageSetting(props.page, name, value);
        // Read back what the page now has: a write can also drop a value that could not be read,
        // which changes what the other controls should show.
        setSettings(readWritableGamePageSettings(props.page));
    };
    // The names that a screen reader gives the two boxes; the same words show above them.
    const triesLabel = useL10n(
        "Tries allowed (empty for no limit)",
        "EditTab.Toolbox.DragActivity.AllowTriesPerTask",
    );
    const scoreLabel = useL10n(
        "Add the score to (pages with the same name share one score)",
        "EditTab.Toolbox.DragActivity.AddScoreTo",
    );
    const nextPageLabel = useL10n(
        "the next page",
        "EditTab.Toolbox.DragActivity.NextGoesToNextPage",
    );
    const chosenPageLabel = useL10n(
        "the page you chose",
        "EditTab.Toolbox.DragActivity.NextGoesToChosenPage",
    );
    const controls = (
        <>
            {props.children}
            {shows("allowTriesPerTask") && (
                <>
                    <Div
                        css={labelCss}
                        l10nKey="EditTab.Toolbox.DragActivity.AllowTriesPerTask"
                    >
                        Tries allowed (empty for no limit)
                    </Div>
                    <input
                        css={inputCss}
                        type="number"
                        min={1}
                        step={1}
                        data-testid="game-setting-allowTriesPerTask"
                        aria-label={triesLabel}
                        value={settings.allowTriesPerTask ?? ""}
                        onChange={(e) => {
                            const tries = parseInt(e.target.value, 10);
                            change(
                                "allowTriesPerTask",
                                tries >= 1 ? tries : undefined,
                            );
                        }}
                    />
                </>
            )}
            {kCheckboxSettings
                .filter(
                    (checkbox) =>
                        shows(checkbox.setting) &&
                        // Neither has a meaning where words are put in order.
                        ((checkbox.setting !== "shuffleOptions" &&
                            checkbox.setting !== "showCheckButton") ||
                            !isOrderWordsPage(props.page)),
                )
                .map((checkbox) => (
                    <div
                        key={checkbox.setting}
                        data-testid={`game-setting-${checkbox.setting}`}
                    >
                        <BloomCheckbox
                            label={checkbox.label}
                            l10nKey={`EditTab.Toolbox.DragActivity.${checkbox.l10nId}`}
                            checked={settings[checkbox.setting]}
                            onCheckChanged={(checked) =>
                                change(checkbox.setting, !!checked)
                            }
                        />
                    </div>
                ))}
            {shows("addScoreTo") && (
                <>
                    <Div
                        css={labelCss}
                        l10nKey="EditTab.Toolbox.DragActivity.AddScoreTo"
                    >
                        Add the score to (pages with the same name share one
                        score)
                    </Div>
                    <input
                        css={inputCss}
                        type="text"
                        data-testid="game-setting-addScoreTo"
                        aria-label={scoreLabel}
                        value={scoreText}
                        onChange={(e) => {
                            // The field shows what the author types; the page gets it trimmed.
                            setScoreText(e.target.value);
                            change(
                                "addScoreTo",
                                e.target.value.trim() || undefined,
                            );
                        }}
                    />
                </>
            )}
            {shows("goToPageWhenFinished") && (
                <>
                    <Div
                        css={labelCss}
                        l10nKey="EditTab.Toolbox.DragActivity.NextGoesTo"
                    >
                        Next goes to
                    </Div>
                    <div
                        css={css`
                            display: flex;
                            align-items: center;
                            flex-wrap: wrap;
                            gap: 4px;
                        `}
                    >
                        <span
                            data-testid="game-setting-goToPageWhenFinished"
                            data-page-id={settings.goToPageWhenFinished ?? ""}
                        >
                            {settings.goToPageWhenFinished
                                ? chosenPageLabel
                                : nextPageLabel}
                        </span>
                        <button
                            data-testid="game-setting-choosePage"
                            onClick={() =>
                                props.choosePage(
                                    settings.goToPageWhenFinished
                                        ? `#${settings.goToPageWhenFinished}`
                                        : "",
                                    (link) => {
                                        // Only a page of this book can be where Next goes; any other
                                        // choice leaves the setting as it was. Use the next page is
                                        // the way back to the default.
                                        const pageId = getPageIdOfLink(link);
                                        if (pageId) {
                                            change(
                                                "goToPageWhenFinished",
                                                pageId,
                                            );
                                        }
                                    },
                                )
                            }
                        >
                            <Div l10nKey="EditTab.Toolbox.DragActivity.ChoosePage">
                                Choose page...
                            </Div>
                        </button>
                        {settings.goToPageWhenFinished && (
                            <button
                                data-testid="game-setting-useNextPage"
                                onClick={() =>
                                    change("goToPageWhenFinished", undefined)
                                }
                            >
                                <Div l10nKey="EditTab.Toolbox.DragActivity.UseNextPage">
                                    Use the next page
                                </Div>
                            </button>
                        )}
                    </div>
                </>
            )}
        </>
    );
    return (
        <div
            css={css`
                margin-top: 10px;
            `}
            data-testid="game-advanced-settings"
        >
            {props.only ? (
                controls
            ) : (
                <TriangleCollapse initiallyOpen={false} indented={true}>
                    {controls}
                </TriangleCollapse>
            )}
        </div>
    );
};

// The settings that are a checkbox each, with the English label and the last part of its l10n id.
const kCheckboxSettings: {
    setting:
        | "showCheckButton"
        | "shuffleOptions"
        | "tryAgainKeepsPlayersWork"
        | "offerShowAnswer"
        | "keepPlayerOnPageUntilFinished";
    label: string;
    l10nId: string;
}[] = [
    {
        setting: "showCheckButton",
        label: "Show the Check button",
        l10nId: "ShowCheckButton",
    },
    {
        setting: "shuffleOptions",
        label: "Shuffle the answers",
        l10nId: "ShuffleOptions",
    },
    {
        setting: "tryAgainKeepsPlayersWork",
        label: "Try Again keeps the player's work",
        l10nId: "TryAgainKeepsPlayersWork",
    },
    {
        setting: "offerShowAnswer",
        label: "Offer Show Answer",
        l10nId: "OfferShowAnswer",
    },
    {
        setting: "keepPlayerOnPageUntilFinished",
        label: "Keep the player on this page until it is finished",
        l10nId: "KeepPlayerOnPageUntilFinished",
    },
];

// An Order Words page shuffles its words whatever its settings.
const isOrderWordsPage = (page: HTMLElement) =>
    page.getAttribute("data-activity") === "drag-sort-sentence";

const labelCss = css`
    margin-top: 6px;
`;
const inputCss = css`
    width: 100%;
    box-sizing: border-box;
    margin-top: 2px;
`;

// The page id of a link to a page of this book ("#<page id>"), or undefined for any other link,
// which a game page's Next cannot follow: a page of another book, a web page, the cover, or none.
export function getPageIdOfLink(link: string): string | undefined {
    const parsed = parseNavigationURL(link);
    return parsed.urlType === "hash" && parsed.pageId !== "cover"
        ? (parsed.pageId ?? undefined)
        : undefined;
}
