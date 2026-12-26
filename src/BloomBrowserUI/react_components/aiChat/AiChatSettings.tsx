import { css } from "@emotion/react";
import * as React from "react";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import {
    Button,
    Checkbox,
    CircularProgress,
    FormControlLabel,
} from "@mui/material";
import { get, postJson, useApiBoolean } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";
import { AiAssistantCard } from "./AiAssistantCard";
import {
    AiAssistantId,
    AiChatStatus,
    canBeUsed,
    IAiAssistantInfo,
    IAiModels,
    IAiSetup,
    kWebSocketContext,
} from "./aiChatConversation";
import { kChatBorder, kChatProblemText, kChatQuietText } from "./aiChatTheme";

const kHeadingId = "ai-chat-which-ai";

// Each choice ends the conversation and starts a program. With the arrow keys, the person passes over cards that
// they do not want, so we wait this long, in milliseconds, before we take one for their choice.
const kTimeToSettle = 500;

// Shows the AI programs that Bloom can use, each with its accounts, and lets the person choose the one to
// talk with, or get it. For any other AI on this computer, it gives a prompt to paste into that AI's own app.
export const AiChatSettings: React.FunctionComponent<{
    chosen: AiAssistantId | "";
    chosenAccount: string | null;
    // Why the person must choose again, if so.
    notice?: string | null;
    models: IAiModels;
    status: AiChatStatus;
    choose: (assistant: AiAssistantId, account: string) => void;
}> = (props) => {
    const [assistants, setAssistants] = React.useState<IAiAssistantInfo[]>();
    const [looking, setLooking] = React.useState(false);

    // Bloom remembers what it has found, and looks again if askAgain is true.
    const look = (askAgain?: boolean) => {
        setLooking(true);
        get(
            askAgain ? "aiChat/assistants?again=true" : "aiChat/assistants",
            (result) => {
                setAssistants(result.data);
                setLooking(false);
            },
        );
    };
    useMountEffect(() => look());

    // A program that was slow has told Bloom who is signed in.
    useSubscribeToWebSocketForObject(kWebSocketContext, "described", () =>
        look(),
    );
    useSubscribeToWebSocketForObject<{
        id: AiAssistantId;
        setup: IAiSetup | null;
    }>(kWebSocketContext, "setup", (data) => {
        // Bloom is done with it, so there is a program or an account that we do not know of. Until we do, the card stays
        // as it is.
        if (!data.setup) look();
        else
            setAssistants((old) =>
                old?.map((a) =>
                    a.id === data.id ? { ...a, setup: data.setup! } : a,
                ),
            );
    });

    const stillLooking =
        looking || !!assistants?.some((a) => a.whyUnknown === "checking");

    const inUse = getKey(props.chosen, props.chosenAccount);
    const { selected, select } = useChoiceThatSettles(inUse, props.choose);
    // If the AI could not start, it will not tell us its models. The chat says what is wrong.
    const willTellModels =
        props.status !== "off" || props.models.models.length > 0;

    return (
        <div
            css={css`
                flex: 1;
                overflow-y: auto;
                padding: 12px 16px 20px;
                display: flex;
                flex-direction: column;
                gap: 12px;
            `}
        >
            <Heading id={kHeadingId}>Which AI do you want to use?</Heading>
            <Explanation>
                You will need an AI program installed on this computer, with
                your own account.
            </Explanation>
            {props.notice && (
                <div
                    role="alert"
                    css={css`
                        color: ${kChatProblemText};
                    `}
                >
                    {props.notice}
                </div>
            )}
            {!assistants && (
                <div
                    css={css`
                        display: flex;
                        align-items: center;
                        gap: 10px;
                        color: ${kChatQuietText};
                    `}
                >
                    <CircularProgress size={18} />
                    Looking for AI programs on this computer…
                </div>
            )}
            {assistants && (
                <>
                    <div
                        role="radiogroup"
                        aria-labelledby={kHeadingId}
                        css={css`
                            display: flex;
                            flex-direction: column;
                            gap: 10px;
                        `}
                    >
                        {assistants.flatMap((assistant) =>
                            // One that nobody is signed in to still gets a card, which says what to do.
                            (assistant.accounts.length
                                ? assistant.accounts
                                : [undefined]
                            ).map((account) => {
                                const key = getKey(assistant.id, account?.id);
                                const chosen =
                                    canBeUsed(account) && key === selected;
                                return (
                                    <AiAssistantCard
                                        key={key}
                                        assistant={assistant}
                                        account={account}
                                        chosen={chosen}
                                        showModels={
                                            chosen &&
                                            (key !== inUse || willTellModels)
                                        }
                                        models={
                                            key === inUse
                                                ? props.models
                                                : undefined
                                        }
                                        choose={() =>
                                            select(assistant.id, account!.id)
                                        }
                                    />
                                );
                            }),
                        )}
                    </div>
                    <Button
                        size="small"
                        disabled={stillLooking}
                        onClick={() => look(true)}
                        css={css`
                            align-self: flex-start;
                        `}
                    >
                        {stillLooking ? "Looking…" : "Look again"}
                    </Button>
                </>
            )}
            {props.chosen && <SendTranscripts />}
            <AnotherAi />
            <SnapshotStorage
                aiIsBusy={props.status !== "idle" && props.status !== "off"}
            />
        </div>
    );
};

// Names an account of an AI among all the cards.
function getKey(assistant: string, account?: string | null): string {
    return `${assistant} ${account ?? ""}`;
}

// The person's choice among the cards, which shows at once, but only reaches "choose" when it has settled or the
// settings close.
function useChoiceThatSettles(
    current: string,
    choose: (assistant: AiAssistantId, account: string) => void,
) {
    // It counts until what is in use changes, because of this choice or for another reason.
    const [pending, setPending] = React.useState<{
        key: string;
        insteadOf: string;
    }>();
    const timer = React.useRef<number>();
    const apply = React.useRef<() => void>();

    const settle = () => {
        window.clearTimeout(timer.current);
        apply.current?.();
        apply.current = undefined;
    };
    // An effect, because a timer is outside of React.
    useMountEffect(() => settle);

    return {
        selected: pending?.insteadOf === current ? pending.key : current,
        select: (assistant: AiAssistantId, account: string) => {
            setPending({
                key: getKey(assistant, account),
                insteadOf: current,
            });
            apply.current = () => choose(assistant, account);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(settle, kTimeToSettle);
        },
    };
}

const Heading: React.FunctionComponent<{ id?: string }> = (props) => (
    <div
        id={props.id}
        css={css`
            font-size: 17px;
            font-weight: 600;
            line-height: 1.3;
        `}
    >
        {props.children}
    </div>
);

const Explanation: React.FunctionComponent = (props) => (
    <div
        css={css`
            color: ${kChatQuietText};
        `}
    >
        {props.children}
    </div>
);

// Lets the person send their chats to Bloom's developers. This is off until they turn it on. Bloom
// keeps it for the person, not for the collection (AiTranscriptSender.cs).
const SendTranscripts: React.FunctionComponent = () => {
    const [send, setSend] = useApiBoolean("aiChat/sendTranscripts", false);
    return (
        <div
            css={css`
                margin-top: 8px;
            `}
        >
            <FormControlLabel
                label="Send Assistant chats to the Bloom developers"
                control={
                    <Checkbox
                        size="small"
                        data-testid="ai-chat-send-transcripts"
                        checked={send}
                        onChange={(e) => setSend(e.target.checked)}
                    />
                }
            />
            <div
                css={css`
                    // Under the label, not under the box.
                    margin-left: 24px;
                    color: ${kChatQuietText};
                    font-size: 12px;
                `}
            >
                This helps us improve the Assistant by seeing where it struggled
                so that we can teach it to do better.
            </div>
        </div>
    );
};

// For an AI that Bloom cannot run itself. Bloom composes the prompt (ConnectMyAi.cs), in English,
// because it is for the AI.
const AnotherAi: React.FunctionComponent = () => {
    const [copied, setCopied] = React.useState(false);

    const copyPrompt = () =>
        get("external/connect-my-ai", (result) => {
            postJson("common/clipboardText", { text: result.data.words });
            setCopied(true);
        });

    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 8px;
                margin-top: 8px;
                padding-top: 20px;
                border-top: 1px solid ${kChatBorder};
            `}
        >
            <Heading>Do you use a different AI?</Heading>
            <Explanation>
                Any other AI app can work on your books too, if it is installed
                on this computer and can run commands here. Copy this prompt,
                paste it into that app, and talk with your AI there.
            </Explanation>
            <Button
                size="small"
                variant="outlined"
                data-testid="ai-chat-copy-prompt"
                startIcon={copied ? <CheckIcon /> : <ContentCopyIcon />}
                onClick={copyPrompt}
            >
                {copied ? "Copied" : "Copy prompt"}
            </Button>
            <Explanation>
                <b>An AI in your web browser will not work.</b> Websites such as
                gemini.google.com, claude.ai and chatgpt.com cannot reach the
                books on your computer.
            </Explanation>
        </div>
    );
};

// Shows how much space the snapshots take, and lets the person delete them.
const SnapshotStorage: React.FunctionComponent<{ aiIsBusy: boolean }> = (
    props,
) => {
    // Another number here has all the rows measure again.
    const [timesDeleted, setTimesDeleted] = React.useState(0);
    const row = (which: string, label: string, warning?: string) => (
        <SnapshotRow
            key={which + timesDeleted}
            which={which}
            label={label}
            warning={warning}
            aiIsBusy={props.aiIsBusy}
            onDeleted={() => setTimesDeleted((old) => old + 1)}
        />
    );
    return (
        <div
            data-testid="ai-chat-snapshot-storage"
            css={css`
                display: flex;
                flex-direction: column;
                gap: 8px;
                margin-top: 8px;
                padding-top: 20px;
                border-top: 1px solid ${kChatBorder};
            `}
        >
            <Heading>Snapshot Storage</Heading>
            <Explanation>
                Bloom keeps snapshots of your books so that the Assistant can
                undo its changes. You can delete them if you’re sure you won’t
                want to undo what it has done so far.
            </Explanation>
            {row(
                "this",
                "This collection",
                "The Assistant will no longer be able to undo its earlier changes to this collection. Your books stay as they are.",
            )}
            {row("deleted", "Deleted collections")}
            {row(
                "all",
                "All collections",
                "The Assistant will no longer be able to undo its earlier changes in any collection. Your books stay as they are.",
            )}
        </div>
    );
};

const SnapshotRow: React.FunctionComponent<{
    which: string;
    label: string;
    warning?: string;
    aiIsBusy: boolean;
    onDeleted: () => void;
}> = (props) => {
    // Null when there are none. Undefined until Bloom has measured them.
    const [size, setSize] = React.useState<string | null>();
    const [isAsking, setIsAsking] = React.useState(false);
    // An effect, because this gets the initial state from outside of React.
    useMountEffect(() =>
        get(`aiChat/snapshotStorage?which=${props.which}`, (result) =>
            setSize(result.data.size),
        ),
    );
    if (size === null && props.which === "deleted") return null;
    const deleteThem = async () => {
        await postJson(`aiChat/deleteSnapshots?which=${props.which}`, {});
        props.onDeleted();
    };
    return (
        <div data-testid={`ai-chat-snapshots-${props.which}`}>
            <div
                css={css`
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    min-height: 31px;
                `}
            >
                <span
                    css={css`
                        flex-grow: 1;
                    `}
                >
                    {props.label}
                </span>
                <span
                    css={css`
                        color: ${kChatQuietText};
                    `}
                >
                    {size === undefined ? "…" : (size ?? "None")}
                </span>
                {size && (
                    <Button
                        size="small"
                        variant="outlined"
                        disabled={props.aiIsBusy}
                        onClick={
                            isAsking ? deleteThem : () => setIsAsking(true)
                        }
                    >
                        Delete
                    </Button>
                )}
                {isAsking && (
                    <Button size="small" onClick={() => setIsAsking(false)}>
                        Cancel
                    </Button>
                )}
            </div>
            {isAsking && props.warning}
        </div>
    );
};
