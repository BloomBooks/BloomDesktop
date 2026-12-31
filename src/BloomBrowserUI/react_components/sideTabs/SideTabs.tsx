import { css } from "@emotion/react";
import * as React from "react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import BuildIcon from "@mui/icons-material/Build";
// import CommentIcon from "@mui/icons-material/Comment";
import { useMonitorBookSelection } from "../../app/selectedBook";
import {
    toggleToolbox,
    useCanToggleToolbox,
    useToolboxIsShowing,
} from "../../bookEdit/workspaceRoot";
import {
    kBloomBlue,
    kDarkestBackground,
    kPanelBackground,
    kUiFontStack,
} from "../../bloomMaterialUITheme";
import { get, post } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { kAiAssistantFeatureName } from "../aiChat/AiChatSidebar";
import { setAiChatOpen, useAiChatOpen } from "../aiChat/aiChatOpen";
import { kChatLink } from "../aiChat/aiChatTheme";
import { useGetFeatureStatus } from "../featureStatus";
import { useL10n } from "../l10nHooks";

// The strip of tabs down the right side of Bloom's window. Each tab opens and closes a panel to the left of the strip, and
// leaves the other panels alone.
export const SideTabs: React.FunctionComponent<{ isEditTab: boolean }> = (
    props,
) => {
    const offersAssistant = !!useGetFeatureStatus(kAiAssistantFeatureName)
        ?.visible;
    if (!props.isEditTab && !offersAssistant) return null;
    return (
        <div
            data-testid="side-tabs"
            css={css`
                flex-shrink: 0;
                box-sizing: border-box;
                width: 28px;
                padding: 4px 0;
                display: flex;
                flex-direction: column;
                background: ${kDarkestBackground};
            `}
        >
            {props.isEditTab && <ToolsTab />}
            {offersAssistant && <AssistantTab />}
            {/* Commented out because Bloom has no Reviews yet. This is where its tab will go.
            <SideTab
                testId="reviews-tab"
                icon={<CommentIcon />}
                label="Reviews"
                isOpen={}
                onClick={}
            /> */}
        </div>
    );
};

const ToolsTab: React.FunctionComponent = () => {
    const isOpen = useToolboxIsShowing();
    const canToggle = useCanToggleToolbox();
    // While an AI is changing the book, the whole Edit tab does nothing (see LockedBookPane).
    const lockedByAi = useMonitorBookSelection().lockedByAi;
    return (
        <SideTab
            testId="tools-tab"
            icon={<BuildIcon />}
            label={useL10n("Tools", "SideTabs.Tools")}
            isOpen={isOpen}
            isUnavailable={!canToggle || lockedByAi}
            onClick={toggleToolbox}
        />
    );
};

const AssistantTab: React.FunctionComponent = () => {
    // Bloom has switched to this collection because of a chat, and that goes on here.
    useMountEffect(() =>
        get("aiChat/mustOpen", (result) => {
            if (result.data === true) setAiChatOpen(true);
        }),
    );
    const isOpen = useAiChatOpen();
    return (
        <SideTab
            testId="assistant-tab"
            icon={<AutoAwesomeIcon />}
            label="Assistant"
            isOpen={isOpen}
            onClick={() => {
                setAiChatOpen(!isOpen);
                // For analytics.
                if (!isOpen) post("aiChat/opened");
            }}
        />
    );
};

const SideTab: React.FunctionComponent<{
    testId: string;
    icon: React.ReactNode;
    label: string;
    isOpen: boolean;
    // The tab does not show, but keeps its place, so that the tabs below it do not move.
    isUnavailable?: boolean;
    onClick: () => void;
}> = (props) => (
    <button
        type="button"
        data-testid={props.testId}
        aria-expanded={props.isOpen}
        disabled={props.isUnavailable}
        onClick={props.onClick}
        css={css`
            width: 100%;
            display: flex;
            align-items: center;
            gap: 8px;
            writing-mode: vertical-rl;
            padding: 10px 0;
            border: none;
            background: none;
            // Dim while the panel is open, since the panel itself then shows that it is there.
            color: ${props.isOpen ? "#4d4d4d" : kBloomBlue};
            font-family: ${kUiFontStack};
            font-size: 13px;
            cursor: pointer;
            &:disabled {
                visibility: hidden;
            }
            &:hover,
            &:focus-visible {
                background: ${kPanelBackground};
                // Bloom's blue is too dark to read on this lighter background.
                color: ${props.isOpen ? "#8c8c8c" : kChatLink};
            }
            &:focus-visible {
                outline: 2px solid currentColor;
                outline-offset: -3px;
            }
            svg {
                font-size: 17px;
            }
        `}
    >
        {props.icon}
        {props.label}
    </button>
);
