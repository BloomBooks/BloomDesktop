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
// or "" for none), and calls back with the chosen link, or "" for none.
export const GamePageAdvancedSettings: React.FunctionComponent<{
    page: HTMLElement;
    choosePage: (currentLink: string, onChosen: (link: string) => void) => void;
}> = (props) => {
    const [settings, setSettings] = useState<WritableGamePageSettings>(() =>
        readWritableGamePageSettings(props.page),
    );
    const [scoreText, setScoreText] = useState(settings.addScoreTo ?? "");
    const change = <K extends keyof WritableGamePageSettings>(
        name: K,
        value: WritableGamePageSettings[K],
    ) => {
        setGamePageSetting(props.page, name, value);
        setSettings((previous) => ({ ...previous, [name]: value }));
    };
    const nextPageLabel = useL10n(
        "the next page",
        "EditTab.Toolbox.DragActivity.NextGoesToNextPage",
    );
    const chosenPageLabel = useL10n(
        "the page you chose",
        "EditTab.Toolbox.DragActivity.NextGoesToChosenPage",
    );
    return (
        <div
            css={css`
                margin-top: 10px;
            `}
            data-testid="game-advanced-settings"
        >
            <TriangleCollapse initiallyOpen={false} indented={true}>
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
                    value={settings.allowTriesPerTask ?? ""}
                    onChange={(e) => {
                        const tries = parseInt(e.target.value, 10);
                        change(
                            "allowTriesPerTask",
                            tries >= 1 ? tries : undefined,
                        );
                    }}
                />
                {kCheckboxSettings.map((checkbox) => (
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
                <Div
                    css={labelCss}
                    l10nKey="EditTab.Toolbox.DragActivity.AddScoreTo"
                >
                    Add the score to (pages with the same name share one score)
                </Div>
                <input
                    css={inputCss}
                    type="text"
                    data-testid="game-setting-addScoreTo"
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
                                (link) =>
                                    change(
                                        "goToPageWhenFinished",
                                        getPageIdOfLink(link),
                                    ),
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
            </TriangleCollapse>
        </div>
    );
};

// The settings that are a checkbox each, with the English label and the last part of its l10n id.
const kCheckboxSettings: {
    setting:
        | "tryAgainKeepsPlayersWork"
        | "offerShowAnswer"
        | "keepPlayerOnPageUntilFinished";
    label: string;
    l10nId: string;
}[] = [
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
