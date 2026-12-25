import { css } from "@emotion/react";
import * as React from "react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import {
    kBloomBlueTextBackground,
    kUiFontStack,
} from "../../bloomMaterialUITheme";
import { endLock, ILockedBook } from "./lockedBooks";

// The line above a book that an AI is changing, which says why the person can't change it now, and gives
// them a way to have it back. Like the rest of this folder, it is not localized while this is a prototype.
export const BookLockBar: React.FunctionComponent<{ lock: ILockedBook }> = (
    props,
) => {
    // Stopping the AI can take a moment, so show that we heard the click.
    const [isEnding, setIsEnding] = React.useState(false);
    return (
        <div
            role="status"
            data-testid="book-lock-bar"
            css={css`
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 10px;
                padding: 6px 16px;
                background: ${kBloomBlueTextBackground};
                color: white;
                font-family: ${kUiFontStack};
                font-size: 14px;
                svg {
                    font-size: 18px;
                }
            `}
        >
            <AutoAwesomeIcon />
            Your AI is working on this book.
            <button
                type="button"
                disabled={isEnding}
                title={
                    props.lock.canStop
                        ? undefined
                        : "Bloom can't stop this AI. If it is still working, tell it that you took the book back."
                }
                onClick={() => {
                    setIsEnding(true);
                    endLock(props.lock);
                }}
                css={css`
                    padding: 3px 14px;
                    border: 1px solid white;
                    border-radius: 4px;
                    background: transparent;
                    color: inherit;
                    font: inherit;
                    cursor: pointer;
                    &:hover:enabled {
                        background: rgba(255, 255, 255, 0.2);
                    }
                    &:focus-visible {
                        outline: 2px solid white;
                        outline-offset: 2px;
                    }
                    &:disabled {
                        opacity: 0.6;
                        cursor: default;
                    }
                `}
            >
                {props.lock.canStop ? "Stop" : "Take the book back"}
            </button>
        </div>
    );
};
