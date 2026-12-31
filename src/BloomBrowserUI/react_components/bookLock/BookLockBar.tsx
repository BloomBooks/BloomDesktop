import { css } from "@emotion/react";
import * as React from "react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import {
    kBloomBlueTextBackground,
    kUiFontStack,
} from "../../bloomMaterialUITheme";
import { ISelectedBookInfo } from "../../app/selectedBook";
import { postString } from "../../utils/bloomApi";

// The line above a book that an AI is changing, or that Bloom is uploading for the person. It says why the
// person can't change it now, and gives them a way to have it back from an AI. It is not localized, like the
// messages in ExternalApi.cs: only someone who has a program work on their books sees it.
export const BookLockBar: React.FunctionComponent<{
    bookId: string;
    lockedBy: ISelectedBookInfo["lockedBy"];
}> = (props) => {
    // Stopping the AI, or reading the book again, can take a moment, so show that we heard the click.
    const [isEnding, setIsEnding] = React.useState(false);
    const isUndoing = props.lockedBy === "undo";
    const isUploading = props.lockedBy === "upload";
    const canStop = props.lockedBy === "assistant";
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
            {isUndoing && "Bloom is undoing what your AI did to this book."}
            {isUploading && "Bloom is uploading this book."}
            {!isUndoing && !isUploading && "Your AI is working on this book."}
            {!isUndoing && !isUploading && (
                <button
                    type="button"
                    disabled={isEnding}
                    title={
                        canStop
                            ? undefined
                            : "Bloom can't stop this AI. If it is still working, tell it that you took the book back."
                    }
                    onClick={() => {
                        setIsEnding(true);
                        postString("bookLock/takeBack", props.bookId);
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
                    {canStop ? "Stop" : "Take the book back"}
                </button>
            )}
        </div>
    );
};
