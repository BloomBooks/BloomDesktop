import * as React from "react";
import { css } from "@emotion/react";
import "App.less";
import "../bookEdit/workspaceRoot";
import { CollectionsTabPane } from "../collectionsTab/CollectionsTabPane";
import { WireUpForWinforms } from "../utils/WireUpWinform";
import {
    defaultWorkspaceTabState,
    getActiveWorkspaceTab,
    TopBar,
    useWorkspaceTabInfo,
    WorkspaceTabId,
} from "../react_components/TopBar/TopBar";
import { PublishTabPane } from "../publish/PublishTab/PublishTabPane";
import { kPanelBackground } from "../bloomMaterialUITheme";
import { EditTabPane } from "./EditTabPane";
import { ToastHost } from "../toast/ToastHost";
import { AiChatSidebar } from "../react_components/aiChat/AiChatSidebar";
import { BookLockBar } from "../react_components/aiChat/BookLockBar";
import { useLockOfSelectedBook } from "../react_components/aiChat/lockedBooks";
import { editingDisabledProps } from "../bookEdit/workspaceRoot";
import { E2eStepCaption } from "./e2eCaption/E2eStepCaption";
import { CollectionSettingsDialog } from "../collection/CollectionSettingsDialog";
import {
    EmbeddedSimpleProgressDialog,
    kBloomBridgeProgressContext,
    kBloomBridgeProgressDialogId,
    kUpdateBookProgressDialogId,
} from "../react_components/Progress/SimpleProgressDialog";

export const App: React.FunctionComponent = () => {
    // Eventually the source of truth of what tab is active will be on the
    // typescript side. But for now, App.tsx is just a development-only tool
    // which moves us a little closer to a single top-level React component.
    // For now, we just use the same mechanisms TopBar is using to keep tab state in sync.
    // AI found a few reasons this switch is still not trivial:
    // C# has non-UI tab switches that happen from backend workflows:
    // Team collection toast click returns to collection tab in WorkspaceView.cs:606.
    // Publish flow can force jump to edit tab in LibraryPublishApi.cs:517.
    // Edit-book command switches to edit tab in WorkspaceView.cs:1164.
    const state = useWorkspaceTabInfo();

    const tabStates = state.tabStates ?? defaultWorkspaceTabState.tabStates;
    const activeTab = React.useMemo((): WorkspaceTabId => {
        return getActiveWorkspaceTab(tabStates);
    }, [tabStates]);

    // While an AI is changing the selected book, the Edit and Publish tabs show it but do nothing. The
    // Collection tab works, so that the person can go on with another book.
    const bookLock = useLockOfSelectedBook();
    const isTabInert = !!bookLock && activeTab !== "collection";

    // `inert` does not take the keyboard away from a frame inside, such as the page that the person is
    // typing on. An effect, because it can only be done once the pane is inert.
    const mainPane = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        const focused = document.activeElement;
        const isTypingElsewhere =
            focused !== document.body && !mainPane.current!.contains(focused);
        if (isTabInert && !isTypingElsewhere) mainPane.current!.focus();
    }, [isTabInert]);

    const renderActiveTab = () => {
        if (activeTab === "collection") {
            return <CollectionsTabPane />;
        }

        if (activeTab === "publish") {
            return <PublishTabPane />;
        }

        return <EditTabPane active={true} />;
    };

    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                height: 100%;
                background: ${kPanelBackground};
            `}
        >
            <TopBar />
            <div
                css={css`
                    flex: 1;
                    min-height: 0;
                    position: relative;
                    display: flex;
                `}
            >
                <div
                    ref={mainPane}
                    tabIndex={-1}
                    css={css`
                        flex: 1;
                        min-width: 0;
                        display: flex;
                        flex-direction: column;
                        outline: none;
                    `}
                >
                    {bookLock && (
                        <BookLockBar key={bookLock.id} lock={bookLock} />
                    )}
                    <div
                        {...editingDisabledProps(isTabInert)}
                        css={css`
                            flex: 1;
                            min-height: 0;
                            position: relative;
                            // Still bright enough to read the page.
                            opacity: ${isTabInert ? 0.65 : 1};
                        `}
                    >
                        {renderActiveTab()}
                    </div>
                </div>
                <AiChatSidebar />
            </div>
            <div id="modal-dialog-container" />
            {/* Here rather than in a tab pane, so Settings can be opened from any tab. */}
            <CollectionSettingsDialog />
            {/* Bringing a book up to date ("Update Book", and the automatic pass before the AI
                image editor or after a page-size change) shows its progress here, at the top
                level: it is started from more than one tab, and the Edit tab empties its own
                page while the work runs, so the dialog cannot live inside a tab. Being here
                also means its backdrop covers the whole of Bloom while it is up. */}
            <EmbeddedSimpleProgressDialog id={kUpdateBookProgressDialogId} />
            {/* The same dialog for BloomBridge's process-book runs, on a websocket context of its
                own (see kBloomBridgeProgressContext). */}
            <EmbeddedSimpleProgressDialog
                id={kBloomBridgeProgressDialogId}
                socketContext={kBloomBridgeProgressContext}
            />
            <ToastHost />
            {/* Says what an end-to-end test is doing. Renders nothing unless Bloom was
                launched with --e2e. */}
            <E2eStepCaption />
        </div>
    );
};

WireUpForWinforms(App);
