import { css } from "@emotion/react";
import * as React from "react";
import { useEffect, useState } from "react";
import { kBloomBlue } from "../../../bloomMaterialUITheme";
import { Div } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import { getBloomPageElement } from "../../../utils/shared";
import {
    applyAnswerAnimation,
    getAnswerAnimations,
    getAnswerAnimationUrl,
    getCurrentAnswerAnimation,
    IAnswerAnimation,
} from "./answerAnimations";
import type { SoundType } from "./GameTool";

// The row of answer animations on the Game tool's Correct or Wrong tab. Clicking one puts it on
// the page as the GIF for that answer and sets the sound for that answer that goes with it. When
// the page shows none of them for this answer (the author's own GIF, or none), the sound menu
// shows instead of the note, so the author can give their own picture their own sound.
export const AnswerAnimationChooser: React.FunctionComponent<{
    kind: SoundType;
    // Sets the page's sound for an answer to one of Bloom's own (the Game tool's own way, which
    // copies and plays it).
    setBuiltInSound: (kind: SoundType, soundId: string) => void;
    // Shown when the page shows none of the animations for this answer.
    soundMenu: React.ReactNode;
    // Called when the page's pictures may have changed, so the Game tool can make the page's
    // sounds agree with its GIFs (matchAnswerSoundsToGifs).
    onAnswerGifsChanged: () => void;
}> = (props) => {
    // Incremented after a choice, and when the page's pictures change, so the row shows the current
    // animation, which is read from the page each render.
    const [, setRenderCount] = useState(0);
    const page = getBloomPageElement();
    const current = page
        ? getCurrentAnswerAnimation(page, props.kind)
        : undefined;
    const choose = async (animation: IAnswerAnimation) => {
        await applyAnswerAnimation(page!, animation, props.setBuiltInSound);
        setRenderCount((n) => n + 1);
    };
    // useEffect is warranted: the page is outside React, and the author can add, delete or replace
    // its GIFs without the toolbox hearing (Delete, Choose Image, Undo). Watching it keeps the row,
    // the sound menu and the page's sounds in step with its GIFs.
    const onAnswerGifsChanged = props.onAnswerGifsChanged;
    useEffect(() => {
        if (!page) {
            return;
        }
        const observer = new MutationObserver(() => {
            onAnswerGifsChanged();
            setRenderCount((n) => n + 1);
        });
        observer.observe(page, {
            childList: true,
            subtree: true,
            attributeFilter: ["src"],
        });
        return () => observer.disconnect();
    }, [page, onAnswerGifsChanged]);
    return (
        <div
            css={css`
                margin-top: 10px;
            `}
            data-testid={`game-${props.kind}-animations`}
        >
            <Div
                css={css`
                    margin-bottom: 5px;
                `}
                l10nKey={
                    props.kind === "correct"
                        ? "EditTab.Toolbox.DragActivity.CorrectAnimation"
                        : "EditTab.Toolbox.DragActivity.WrongAnimation"
                }
            />
            <div
                css={css`
                    display: grid;
                    // Three across, so that the sound menu below stays in view. A fixed width,
                    // because the Game tool's content lays out wider than the 200px toolbox (the
                    // same cause as the overflow-x: hidden on the Start tab in GameTool.tsx);
                    // 3 x 54px and the gaps fit inside it.
                    grid-template-columns: repeat(3, 54px);
                    gap: 4px;
                `}
            >
                {getAnswerAnimations(props.kind).map((animation) => (
                    <AnimationButton
                        key={animation.gifFileName}
                        animation={animation}
                        isCurrent={animation === current}
                        onClick={() => choose(animation)}
                    />
                ))}
            </div>
            {current ? (
                <Div
                    css={css`
                        margin-top: 5px;
                        font-size: smaller;
                        opacity: 0.8;
                    `}
                    l10nKey="EditTab.Toolbox.DragActivity.AnimationSetsSound"
                />
            ) : (
                props.soundMenu
            )}
        </div>
    );
};

const AnimationButton: React.FunctionComponent<{
    animation: IAnswerAnimation;
    isCurrent: boolean;
    onClick: () => void;
}> = (props) => {
    const label = useL10n(
        props.animation.englishLabel,
        props.animation.l10nKey,
    );
    // The animations play once. Browsers do not play a GIF again once it has finished, but they
    // do play it as a new picture when its URL changes, so hovering gives it a new #fragment.
    const [timesHovered, setTimesHovered] = useState(0);
    return (
        <button
            type="button"
            aria-pressed={props.isCurrent}
            data-gif={props.animation.gifFileName}
            title={label}
            onClick={props.onClick}
            onMouseEnter={() => setTimesHovered((n) => n + 1)}
            css={css`
                display: flex;
                flex-direction: column;
                align-items: center;
                min-width: 0;
                padding: 3px 1px 1px;
                background-color: white;
                border: 3px solid
                    ${props.isCurrent ? kBloomBlue : "transparent"};
                border-radius: 6px;
                cursor: pointer;
                font-family: inherit;
                font-size: 10px;
                line-height: 1.1;
                overflow-wrap: anywhere;
                color: ${kBloomBlue};
                // Half-strength blue, so the current one still stands out.
                &:hover:not([aria-pressed="true"]) {
                    border-color: ${kBloomBlue + "80"};
                }
            `}
        >
            <img
                src={
                    getAnswerAnimationUrl(props.animation) +
                    (timesHovered ? `#${timesHovered}` : "")
                }
                alt=""
                css={css`
                    height: 40px;
                    width: 100%;
                    object-fit: contain;
                `}
            />
            {label}
        </button>
    );
};
