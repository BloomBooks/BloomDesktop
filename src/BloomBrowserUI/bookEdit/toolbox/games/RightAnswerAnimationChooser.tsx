import { css } from "@emotion/react";
import * as React from "react";
import { useState } from "react";
import { kBloomBlue } from "../../../bloomMaterialUITheme";
import { Div } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import { getBloomPageElement } from "../../../utils/shared";
import {
    applyRightAnswerAnimation,
    getCurrentRightAnswerAnimation,
    getRightAnswerAnimationUrl,
    IRightAnswerAnimation,
    kRightAnswerAnimations,
} from "./rightAnswerAnimations";

// The row of right-answer animations on the Game tool's Correct tab. Clicking one puts it on the
// page as the right-answer GIF and sets the right-answer sound that goes with it.
export const RightAnswerAnimationChooser: React.FunctionComponent<{
    // Sets the page's right-answer sound (the Game tool's own way, which copies and plays it).
    setCorrectSound: (soundId: string) => void;
}> = (props) => {
    // Incremented after a choice, so the row shows the new current animation. The current one
    // is read from the page each render, because the author can also change the GIF in other ways.
    const [, setChoiceCount] = useState(0);
    const page = getBloomPageElement();
    const current = page ? getCurrentRightAnswerAnimation(page) : undefined;
    const choose = async (animation: IRightAnswerAnimation) => {
        await applyRightAnswerAnimation(
            page!,
            animation,
            props.setCorrectSound,
        );
        setChoiceCount((n) => n + 1);
    };
    return (
        <div
            css={css`
                margin-top: 10px;
            `}
            data-testid="game-correct-animations"
        >
            <Div
                css={css`
                    margin-bottom: 5px;
                `}
                l10nKey="EditTab.Toolbox.DragActivity.CorrectAnimation"
            />
            <div
                css={css`
                    display: flex;
                    flex-wrap: wrap;
                    gap: 8px;
                `}
            >
                {kRightAnswerAnimations.map((animation) => (
                    <AnimationButton
                        key={animation.gifFileName}
                        animation={animation}
                        isCurrent={animation === current}
                        onClick={() => choose(animation)}
                    />
                ))}
            </div>
            <Div
                css={css`
                    margin-top: 5px;
                    font-size: smaller;
                    opacity: 0.8;
                `}
                l10nKey="EditTab.Toolbox.DragActivity.CorrectAnimationSetsSound"
            />
        </div>
    );
};

const AnimationButton: React.FunctionComponent<{
    animation: IRightAnswerAnimation;
    isCurrent: boolean;
    onClick: () => void;
}> = (props) => {
    const label = useL10n(
        props.animation.englishLabel,
        props.animation.l10nKey,
    );
    return (
        <button
            type="button"
            aria-pressed={props.isCurrent}
            data-gif={props.animation.gifFileName}
            title={label}
            onClick={props.onClick}
            css={css`
                display: flex;
                flex-direction: column;
                align-items: center;
                width: 76px;
                padding: 4px 2px 2px;
                background-color: white;
                border: 3px solid
                    ${props.isCurrent ? kBloomBlue : "transparent"};
                border-radius: 6px;
                cursor: pointer;
                font-family: inherit;
                font-size: 11px;
                color: ${kBloomBlue};
                // Half-strength blue, so the current one still stands out.
                &:hover:not([aria-pressed="true"]) {
                    border-color: ${kBloomBlue + "80"};
                }
            `}
        >
            <img
                src={getRightAnswerAnimationUrl(props.animation)}
                alt=""
                css={css`
                    height: 60px;
                    width: 66px;
                    object-fit: contain;
                `}
            />
            {label}
        </button>
    );
};
