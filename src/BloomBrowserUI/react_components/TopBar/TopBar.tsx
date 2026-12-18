import { css } from "@emotion/react";
import * as React from "react";
import { CollectionsTabIcon } from "./CollectionsTabIcon";
import { EditTabIcon } from "./EditTabIcon";
import { PublishTabIcon } from "./PublishTabIcon";
import { WireUpForWinforms } from "../../utils/WireUpWinform";
import { postJson, useWatchApiObject } from "../../utils/bloomApi";
import { TopBarControls } from "./TopBarControls";
import { Span } from "../l10nComponents";
import {
    kBloomBlue,
    kBloomPurple,
    kBloomRed,
    kGreyOnDarkColor,
} from "../../bloomMaterialUITheme";
import { ScopedCssBaseline } from "@mui/material";
import { TopBarContextMenu } from "./TopBarContextMenu";
import { TabRequestQueue } from "./tabRequestQueue";

export type WorkspaceTabId = "collection" | "edit" | "publish";

export type WorkspaceTabState = "active" | "enabled" | "disabled" | "hidden";

export type TabStates = Record<WorkspaceTabId, WorkspaceTabState>;

// What C# (WorkspaceView.GetTabInfo) tells us about workspace navigation.
export interface IWorkspaceTabInfo {
    tabStates: TabStates;
    // True while some operation has made itself modal by locking navigation: a BloomLibrary
    // upload, a Reading App Builder action, or an Edit-tab modal dialog. Screens with their own
    // navigation (notably the Publish tab's switcher between publish tools) use this to lock in
    // step with the main tabs.
    navigationLocked: boolean;
}

interface ITabDefinition {
    id: WorkspaceTabId;
    l10nId: string;
    svg: React.ReactNode;
    color: string;
}

const tabDefinitions: Array<ITabDefinition> = [
    {
        id: "collection",
        l10nId: "CollectionTab.Collections",
        svg: <CollectionsTabIcon />,
        color: kBloomBlue,
    },
    {
        id: "edit",
        l10nId: "EditTab.Edit",
        svg: <EditTabIcon />,
        color: kBloomPurple,
    },
    {
        id: "publish",
        l10nId: "PublishTab.Publish",
        svg: <PublishTabIcon />,
        color: kBloomRed,
    },
];

export function getActiveWorkspaceTab(tabStates: TabStates): WorkspaceTabId {
    return (
        tabDefinitions.find((t) => tabStates[t.id] === "active")?.id ??
        "collection"
    );
}

export const defaultWorkspaceTabState: IWorkspaceTabInfo = {
    tabStates: {
        collection: "active",
        edit: "hidden",
        publish: "hidden",
    },
    navigationLocked: false,
};

// Subscribes to what C# says about workspace navigation, kept in one place because several
// screens in different browser controls need the same answer.
export function useWorkspaceTabInfo(): IWorkspaceTabInfo {
    return useWatchApiObject<IWorkspaceTabInfo>(
        "workspace/tabs",
        defaultWorkspaceTabState,
        "workspace",
        "tabs",
    );
}

// Asks Bloom to switch to the given tab. Its promise settles when Bloom has finished switching.
function postSelectTab(tab: WorkspaceTabId) {
    return postJson("workspace/selectTab", { tab });
}

export const TopBar: React.FunctionComponent = () => {
    const state = useWorkspaceTabInfo();
    const topBarRef = React.useRef<HTMLDivElement>(null);

    const tabStates = state.tabStates ?? defaultWorkspaceTabState.tabStates;
    const activeTab = React.useMemo((): WorkspaceTabId => {
        return getActiveWorkspaceTab(tabStates);
    }, [tabStates]);

    // One queue for the life of the top bar, so that it knows which request is still open.
    const [tabRequests] = React.useState(
        () => new TabRequestQueue(postSelectTab),
    );

    const handleSelectTab = React.useCallback(
        (tab: WorkspaceTabId) => {
            const tabState = tabStates[tab];

            if (tabState === "hidden" || tabState === "disabled") {
                return;
            }
            // The queue decides whether a click on the active tab needs a request: activeTab is
            // out of date while a request is open, and for a moment after Bloom answers one.
            void tabRequests.request(tab, activeTab);
        },
        [tabStates, activeTab, tabRequests],
    );

    const getColorForTab = React.useCallback(
        (tabId: WorkspaceTabId): string => {
            const tab = tabDefinitions.find((t) => t.id === tabId);
            return tab ? tab.color : kBloomRed;
        },
        [],
    );

    return (
        /* ScopedCssBaseline injects MUI's base styles (it sets html/body to the theme typography,
           normalizes margins, etc.).
           Without it, I was having trouble with the browser keeping default fonts and spacing
           in WorkspaceTopRightControls, such that our theme's font family/size and resets were not working.
           I'm using ScopedCssBaseline instead of CssBaseline because when we move to single browser,
           CssBaseline would apply everywhere. */
        <ScopedCssBaseline>
            <div
                ref={topBarRef}
                // How automation recognizes Bloom's shell document among the WebView2's CDP
                // targets, and the one stable marker on the top bar as a whole. See
                // src/BloomE2E/fixtures/bloomTest.ts (SHELL_MARKER).
                data-testid="workspace-top-bar"
                css={css`
                    background-color: ${getColorForTab(activeTab)};
                    padding-top: 2px;
                    display: flex;
                    align-items: flex-start;
                `}
            >
                <BloomTabs tabStates={tabStates} selectTab={handleSelectTab} />
                <div
                    css={css`
                        flex: 0 1 100px;
                    `}
                />
                <TopBarControls activeTab={activeTab} />
                <TopBarContextMenu targetRef={topBarRef} />
            </div>
        </ScopedCssBaseline>
    );
};

const kDisabledColor = kGreyOnDarkColor;

const Tab: React.FunctionComponent<{
    tab: ITabDefinition;
    selected: boolean;
    disabled: boolean;
    select: () => void;
}> = (props) => {
    return (
        <li role="presentation">
            <a
                role="tab"
                // Automation clicks tabs by this id. The visible label is localized, so matching
                // on it would confine every test to an English UI -- including the
                // Pseudo-English i18n-testing locale (BL-16748).
                data-testid={`workspace-tab-${props.tab.id}`}
                aria-selected={props.selected ? "true" : "false"}
                aria-disabled={props.disabled ? "true" : "false"}
                css={css`
                    // style as big rectangular tab
                    color: white;
                    text-align: center;
                    padding: 14px 16px;
                    text-decoration: none;
                    //height: 55px;

                    cursor: pointer;

                    background-color: #575757;
                    border: solid thin black;
                    border-bottom-style: none;
                    border-top-left-radius: 4px;
                    border-top-right-radius: 4px;
                    font-weight: normal;
                    &[aria-selected="true"] {
                        background-color: #2e2e2e;
                        font-weight: bold;
                    }
                    &:hover {
                        color: black;
                        background-color: white;
                    }
                    display: flex;
                    flex-direction: column;
                    gap: 5px;
                    justify-content: center;
                    align-items: center;
                    font-size: 12px;
                    font-family: "segoe ui";
                    padding: 5px 21px;

                    &[aria-disabled="true"] {
                        pointer-events: none;
                        color: ${kDisabledColor};
                        & svg,
                        & svg * {
                            fill: ${kDisabledColor};
                            stroke: ${kDisabledColor};
                        }
                    }
                `}
                // when clicked, add "selected" class to this tab
                onClick={props.select}
            >
                {props.tab.svg}
                <Span l10nKey={props.tab.l10nId} />
            </a>
        </li>
    );
};
export const BloomTabs: React.FunctionComponent<{
    tabStates: TabStates;
    selectTab: (tab: WorkspaceTabId) => void;
}> = (props) => {
    return (
        <ul
            role="tablist"
            data-testid="workspace-tabs"
            css={
                // style as tabs
                css`
                    display: flex;
                    flex-direction: row;
                    list-style-type: none;
                    margin: 0;
                    padding: 0;
                    gap: 1px;
                    // Bottom-align the tabs to the TopBar so the active tab's bottom edge
                    // meets the pane below it. The TopBar's background color (based on the active tab)
                    // is slightly taller than the tabs (its height is driven by the taller right-hand
                    // controls). With the default top-alignment, that left a sub-pixel strip of the
                    // TopBar background showing below the active tab, which rounds up to a visible
                    // ~1px line on high-DPI screens.
                    align-self: flex-end;
                `
            }
        >
            {tabDefinitions.map((tab) => {
                const tabState = props.tabStates[tab.id];
                if (tabState === "hidden") {
                    return null;
                }

                const disabled = tabState === "disabled";
                const selected = tabState === "active";

                return (
                    <Tab
                        key={tab.id}
                        tab={tab}
                        selected={selected}
                        disabled={disabled}
                        select={() => props.selectTab(tab.id)}
                    />
                );
            })}
        </ul>
    );
};

WireUpForWinforms(TopBar);
