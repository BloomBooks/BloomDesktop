import { css } from "@emotion/react";
import * as React from "react";
import { LinearProgress } from "@mui/material";
import { kChatProblemText, kChatQuietText } from "./aiChatTheme";

// Small pieces that several parts of the Assistant's settings use.

export const Quiet: React.FunctionComponent = (props) => (
    <div
        css={css`
            color: ${kChatQuietText};
            font-size: 12px;
        `}
    >
        {props.children}
    </div>
);

export const Problem: React.FunctionComponent = (props) => (
    <div
        role="alert"
        css={css`
            color: ${kChatProblemText};
        `}
    >
        {props.children}
    </div>
);

export const Progress: React.FunctionComponent<{
    label: string;
    // From 0 to 1, if we know it.
    progress?: number | null;
}> = (props) => {
    const percent =
        typeof props.progress === "number"
            ? Math.round(props.progress * 100)
            : undefined;
    return (
        <div
            css={css`
                align-self: stretch;
            `}
        >
            <div
                css={css`
                    margin-bottom: 6px;
                `}
            >
                {props.label}
                {percent === undefined ? "…" : `… ${percent}%`}
            </div>
            <LinearProgress
                aria-label={props.label}
                variant={
                    percent === undefined ? "indeterminate" : "determinate"
                }
                value={percent}
            />
        </div>
    );
};
