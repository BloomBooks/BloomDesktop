import { css } from "@emotion/react";
import * as React from "react";
import { useMonitorBookSelection } from "../../app/selectedBook";
import { editingDisabledProps } from "../../bookEdit/workspaceRoot";
import { BookLockBar } from "./BookLockBar";

// Shows a workspace tab, with a bar above it while an AI is changing the selected book. Meanwhile, the tab
// shows the book but does nothing if `inertUnderLock` is true.
export const LockedBookPane: React.FunctionComponent<{
    inertUnderLock: boolean;
    children: React.ReactNode;
}> = (props) => {
    const book = useMonitorBookSelection();
    const isInert = book.lockedByAi && props.inertUnderLock;

    // `inert` does not take the keyboard away from a frame inside, such as the page that the person is
    // typing on. An effect, because it can only be done once the pane is inert.
    const pane = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        const focused = document.activeElement;
        const isTypingElsewhere =
            focused !== document.body && !pane.current!.contains(focused);
        if (isInert && !isTypingElsewhere) pane.current!.focus();
    }, [isInert]);

    return (
        <div
            ref={pane}
            tabIndex={-1}
            css={css`
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                outline: none;
            `}
        >
            {book.lockedByAi && (
                <BookLockBar
                    key={book.id}
                    bookId={book.id!}
                    lockedBy={book.lockedBy}
                />
            )}
            <div
                {...editingDisabledProps(isInert)}
                css={css`
                    flex: 1;
                    min-height: 0;
                    position: relative;
                    // Still bright enough to read the page.
                    opacity: ${isInert ? 0.65 : 1};
                `}
            >
                {props.children}
            </div>
        </div>
    );
};
