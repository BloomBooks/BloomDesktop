import { css } from "@emotion/react";
import * as React from "react";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import HistoryIcon from "@mui/icons-material/History";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import CloseIcon from "@mui/icons-material/Close";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { Button, IconButton, ThemeProvider } from "@mui/material";
import {
    kBloomBlue,
    kDarkestBackground,
    kPanelBackground,
    kUiFontStack,
} from "../../bloomMaterialUITheme";
import { post, postJson } from "../../utils/bloomApi";
import {
    AiAssistantId,
    openChat,
    useAiChatConversation,
} from "./aiChatConversation";
import { ExperimentalBadge } from "../experimentalBadge";
import { useGetFeatureStatus } from "../featureStatus";
import {
    RequiresSubscriptionNotice,
    SubscriptionBadgeWithTooltipAndDialog,
} from "../requiresSubscription";
import { AiChatComposer, SelectedBook } from "./AiChatComposer";
import { AiChatList } from "./AiChatList";
import { AiChatMenu } from "./AiChatMenu";
import { AiChatMessages } from "./AiChatMessages";
import { AiChatSettings } from "./AiChatSettings";
import { AiChatUsage } from "./AiChatUsage";
import { OpenRouterCreditInChat } from "./OpenRouterCredit";
import { NewChatIcon } from "./NewChatIcon";
import {
    aiChatTheme,
    kChatLink,
    kChatQuietText,
    kChatText,
} from "./aiChatTheme";
import { setAiChatOpen, useAiChatOpen } from "./aiChatOpen";

const kAiChatSidebarWidth = 380;
const kStripWidth = 28;
const kClosingMilliseconds = 200;

// See FeatureRegistry.cs.
const kFeatureName = "AiAssistant";

// The panel at the right of Bloom's window in which a person talks with their own AI (Claude,
// ChatGPT/Codex, Gemini, or a model of OpenRouter) about their books. AiChatApi.cs runs the AI and keeps the conversation.
// While this is a prototype, the strings in this folder are not localized.
export const AiChatSidebar: React.FunctionComponent = () => {
    // Nothing shows until the person has turned on this experimental feature in the settings.
    return useGetFeatureStatus(kFeatureName)?.visible ? (
        <StripOrSidebar />
    ) : null;
};

const StripOrSidebar: React.FunctionComponent = () => {
    const isOpen = useAiChatOpen();
    // The sidebar is not mounted while it is closed, so that no AI starts before the person asks for
    // the chat. When it closes, it stays until it has shrunk.
    const [isMounted, setIsMounted] = React.useState(isOpen);
    if (isOpen && !isMounted) setIsMounted(true);
    // An effect, because it runs a timer. It does not wait for the end of the transition, which never comes for a person who
    // wants less motion. They do not see the sidebar meanwhile, since the strip covers what is left of it.
    React.useEffect(() => {
        if (isOpen) return;
        const timer = window.setTimeout(
            () => setIsMounted(false),
            kClosingMilliseconds,
        );
        return () => window.clearTimeout(timer);
    }, [isOpen]);

    return (
        <div
            css={css`
                position: relative;
                flex-shrink: 0;
                width: ${isOpen ? kAiChatSidebarWidth : kStripWidth}px;
                // The sidebar keeps its width and its place at the right, and this uncovers it.
                display: flex;
                justify-content: flex-end;
                overflow: clip;
                // Shows until Bloom has sent the conversation.
                background: ${kPanelBackground};
                transition: width ${isOpen ? 250 : kClosingMilliseconds}ms
                    cubic-bezier(0.2, 0, 0, 1);
                @media (prefers-reduced-motion: reduce) {
                    transition: none;
                }
            `}
        >
            {isMounted && <OpenSidebar />}
            {!isOpen && <OpenerStrip />}
        </div>
    );
};

// The strip down the right side of Bloom's window that opens the sidebar. It has room of its own, so that it covers nothing.
const OpenerStrip: React.FunctionComponent = () => (
    <button
        type="button"
        data-testid="assistant-tab"
        onClick={() => {
            setAiChatOpen(true);
            // For analytics.
            post("aiChat/opened");
        }}
        css={css`
            // Over the right edge of the sidebar while that shrinks.
            position: absolute;
            right: 0;
            box-sizing: border-box;
            width: ${kStripWidth}px;
            height: 100%;
            display: flex;
            align-items: center;
            gap: 8px;
            writing-mode: vertical-rl;
            padding: 10px 0;
            border: none;
            background: ${kDarkestBackground};
            color: ${kBloomBlue};
            font-family: ${kUiFontStack};
            font-size: 13px;
            cursor: pointer;
            &:hover {
                background: ${kPanelBackground};
                color: ${kChatLink};
            }
            &:focus-visible {
                outline: 2px solid ${kChatLink};
                outline-offset: -3px;
            }
            svg {
                font-size: 17px;
            }
        `}
    >
        <AutoAwesomeIcon />
        Assistant
    </button>
);

// What the sidebar shows instead of a chat while the open collection is a Team Collection.
const NotInTeamCollections: React.FunctionComponent = () => (
    <div
        data-testid="ai-chat-not-in-team-collections"
        css={css`
            padding: 20px 16px;
        `}
    >
        The Assistant does not work with Team Collections yet.
        <div
            css={css`
                margin-top: 8px;
                color: ${kChatQuietText};
            `}
        >
            You can use it in a collection that is not a Team Collection.
        </div>
    </div>
);

const OpenSidebar: React.FunctionComponent = () => {
    const conversation = useAiChatConversation();
    // "settingUp" from when something is missing until the person clicks Start chatting.
    const [settings, setSettings] = React.useState<
        "closed" | "open" | "settingUp"
    >("closed");
    const [listOpen, setListOpen] = React.useState(false);
    const featureStatus = useGetFeatureStatus(kFeatureName);
    const canUseAi =
        !!featureStatus?.enabled &&
        !!conversation &&
        !conversation.inTeamCollection;
    const isSetUp = !!conversation?.readiness.isSetUp;
    if (canUseAi && !isSetUp && settings !== "settingUp")
        setSettings("settingUp");

    // Open the latest chat and start its AI's program when the person opens the sidebar, so that it is ready when they have typed something, and so that
    // they learn at once if nobody is signed in. That costs nothing, because the AI gets no message before theirs. This
    // is an effect because it reacts to the state that we get from C#. After a problem, the person has to start it again.
    const shouldStart =
        canUseAi &&
        isSetUp &&
        conversation.status === "off" &&
        !conversation.messages.some((m) => m.kind === "problem");
    React.useEffect(() => {
        if (shouldStart) openChat();
    }, [shouldStart]);

    if (!conversation || !featureStatus) return null;

    const choose = (assistant: AiAssistantId, account: string) => {
        // Choosing the one that we are using must not lose the conversation.
        if (
            assistant !== conversation.assistant ||
            account !== conversation.account
        )
            postJson("aiChat/choose", { assistant, account });
    };
    const showSettings = settings !== "closed";
    const settingsShowing = canUseAi && showSettings;
    const chatShowing = canUseAi && !showSettings && !listOpen;
    // The person comes back from the settings and from the list of chats in the same way.
    const awayFromChat = canUseAi && !chatShowing;
    // Until the person has said something, a new chat would be the same as this one.
    const hasBegun = conversation.messages.some((m) => m.kind === "person");
    let title = "Assistant";
    if (canUseAi && settings === "settingUp") title = "Set up the Assistant";
    else if (chatShowing && conversation.name) title = conversation.name;
    else if (listOpen && !showSettings) title = "Chats";
    const goToChat = () => {
        setSettings("closed");
        setListOpen(false);
    };

    let content: React.ReactNode;
    if (conversation.inTeamCollection) {
        // This comes before the subscription, which would not help here.
        content = <NotInTeamCollections />;
    } else if (!featureStatus.enabled) {
        content = (
            <div
                css={css`
                    margin: 40px auto;
                `}
            >
                <RequiresSubscriptionNotice
                    darkTheme={true}
                    featureName={kFeatureName}
                />
            </div>
        );
    } else if (showSettings) {
        content = (
            <AiChatSettings
                chosen={conversation.assistant}
                chosenAccount={conversation.account}
                notice={conversation.notice}
                readiness={conversation.readiness}
                startChatting={settings === "settingUp" ? goToChat : undefined}
                models={conversation.models}
                status={conversation.status}
                choose={choose}
            />
        );
    } else if (listOpen) {
        content = (
            <AiChatList
                open={(id) => {
                    openChat(id);
                    setListOpen(false);
                }}
            />
        );
    } else {
        content = (
            <>
                <AiChatMessages conversation={conversation} />
                <SelectedBook />
                <AiChatComposer
                    status={conversation.status}
                    unsent={conversation.unsent}
                />
                <AiChatUsage usage={conversation.usage} />
                {conversation.credit && (
                    <OpenRouterCreditInChat credit={conversation.credit} />
                )}
            </>
        );
    }

    return (
        <ThemeProvider theme={aiChatTheme}>
            <aside
                aria-label="Chat with your AI"
                data-testid="ai-chat-sidebar"
                css={css`
                    width: ${kAiChatSidebarWidth}px;
                    flex-shrink: 0;
                    box-sizing: border-box;
                    height: 100%;
                    display: flex;
                    flex-direction: column;
                    // Sets it off from the Edit tab's toolbox, which is the same grey.
                    border-left: 4px solid ${kDarkestBackground};
                    background: ${kPanelBackground};
                    color: ${kChatText};
                    color-scheme: dark;
                    font-family: ${kUiFontStack};
                    font-size: 14px;
                    line-height: 1.45;
                `}
            >
                <header
                    css={css`
                        display: flex;
                        align-items: center;
                        padding: 8px 6px 4px 16px;
                    `}
                >
                    <div
                        css={css`
                            flex: 1;
                            min-width: 0;
                            display: flex;
                            align-items: center;
                            gap: 10px;
                            font-size: 15px;
                            font-weight: ${awayFromChat ? 400 : 600};
                            color: ${awayFromChat ? kChatQuietText : kChatText};
                        `}
                    >
                        <span
                            title={title}
                            data-testid="ai-chat-title"
                            css={css`
                                overflow: hidden;
                                text-overflow: ellipsis;
                                white-space: nowrap;
                            `}
                        >
                            {title}
                        </span>
                        {/* Straight and small, since the heading is low and has buttons beside it.
                            The settings do without it, so that nothing competes with the way back. The name of a chat needs
                            the room. */}
                        {title === "Assistant" && !settingsShowing && (
                            <>
                                <ExperimentalBadge
                                    css={css`
                                        transform: none;
                                        margin-left: 0;
                                        padding: 1px 6px;
                                        font-size: 11px;
                                    `}
                                />
                                <div
                                    css={css`
                                        // The badge has a wide margin of its own.
                                        margin-left: -14px;
                                        line-height: 0;
                                    `}
                                >
                                    <SubscriptionBadgeWithTooltipAndDialog
                                        featureName={kFeatureName}
                                    />
                                </div>
                            </>
                        )}
                    </div>
                    {/* This takes the place of the buttons that belong to the chat. */}
                    {awayFromChat && settings !== "settingUp" && (
                        <Button
                            variant="contained"
                            size="small"
                            startIcon={<ArrowBackIcon />}
                            data-testid="ai-chat-back"
                            onClick={goToChat}
                            css={css`
                                margin-right: 4px;
                                white-space: nowrap;
                                font-weight: 600;
                            `}
                        >
                            Back to chat
                        </Button>
                    )}
                    {chatShowing && hasBegun && (
                        <IconButton
                            size="small"
                            title="Start a new chat"
                            data-testid="ai-chat-new"
                            onClick={() => post("aiChat/start")}
                        >
                            <NewChatIcon fontSize="small" />
                        </IconButton>
                    )}
                    {chatShowing && (
                        <IconButton
                            size="small"
                            title="Your earlier chats"
                            data-testid="ai-chat-list-button"
                            // Only one chat works at a time.
                            disabled={
                                conversation.status === "working" ||
                                conversation.status === "undoing"
                            }
                            onClick={() => setListOpen(true)}
                        >
                            <HistoryIcon fontSize="small" />
                        </IconButton>
                    )}
                    {chatShowing && (
                        <IconButton
                            size="small"
                            title="Settings"
                            data-testid="ai-chat-settings"
                            onClick={() => setSettings("open")}
                        >
                            <SettingsOutlinedIcon fontSize="small" />
                        </IconButton>
                    )}
                    {chatShowing && <AiChatMenu conversation={conversation} />}
                    <IconButton
                        size="small"
                        title="Close"
                        onClick={() => setAiChatOpen(false)}
                    >
                        <CloseIcon fontSize="small" />
                    </IconButton>
                </header>
                {content}
            </aside>
        </ThemeProvider>
    );
};
