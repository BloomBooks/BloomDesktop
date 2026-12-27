import { css } from "@emotion/react";
import * as React from "react";
import {
    Button,
    Checkbox,
    CircularProgress,
    FormControlLabel,
} from "@mui/material";
import { get, postJson, useApiBoolean } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";
import CheckIcon from "@mui/icons-material/Check";
import { AiAssistantCard, OutsideBloomCard } from "./AiAssistantCard";
import { AiHelperPrograms } from "./AiHelperPrograms";
import { Problem } from "./aiChatParts";
import {
    AiAssistantId,
    AiChatStatus,
    canBeUsed,
    IAiAssistantInfo,
    IAiModels,
    IAiReadiness,
    IAiSetup,
    kWebSocketContext,
} from "./aiChatConversation";
import { kBloomBlue } from "../../bloomMaterialUITheme";
import { kChatBorder, kChatQuietText } from "./aiChatTheme";

const kHeadingId = "ai-chat-which-ai";

// Each choice ends the conversation and starts a program. With the arrow keys, the person passes over cards that
// they do not want, so we wait this long, in milliseconds, before we take one for their choice.
const kTimeToSettle = 500;

// Lets the person get the programs that the Assistant itself needs, and shows the AI programs that Bloom can use, each with
// its accounts, and lets the person choose the one to talk with, or get it. For any other AI on this computer, it gives a prompt to paste into that AI's own app.
export const AiChatSettings: React.FunctionComponent<{
    chosen: AiAssistantId | "";
    chosenAccount: string | null;
    // Why the person must choose again, if so.
    notice?: string | null;
    readiness: IAiReadiness;
    // Given while the person sets up the Assistant. Then the only way to the chat is a button here, which calls it.
    startChatting?: () => void;
    models: IAiModels;
    status: AiChatStatus;
    choose: (assistant: AiAssistantId, account: string) => void;
}> = (props) => {
    const [assistants, setAssistants] = React.useState<IAiAssistantInfo[]>();

    // Bloom replies at once with what it remembers. If askAgain is true, it also asks the programs anew, and sends
    // "described" as they answer.
    const look = (askAgain?: boolean) =>
        get(
            askAgain ? "aiChat/assistants?again=true" : "aiChat/assistants",
            (result) => setAssistants(result.data),
        );
    // The person can have installed a program or signed in without Bloom.
    useMountEffect(() => look(true));

    // A program that Bloom did not wait for has told it who is signed in.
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

    const inUse = getKey(props.chosen, props.chosenAccount);
    const { selected, select } = useChoiceThatSettles(inUse, props.choose);
    // If the AI could not start, it will not tell us its models. The chat says what is wrong.
    // It will not either while an old chat with another AI is open.
    const willTellModels =
        (props.models.assistant ?? props.chosen) === props.chosen &&
        (props.status !== "off" || props.models.models.length > 0);

    const { hasHelperPrograms, hasAi, isSetUp } = props.readiness;
    // Somebody who had it all before can still change the AI while the helper programs are missing.
    const mustGetHelpersFirst = !hasHelperPrograms && !hasAi;

    return (
        <>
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
                <Part
                    number={1}
                    title="Helper programs"
                    done={hasHelperPrograms}
                >
                    <AiHelperPrograms readiness={props.readiness} />
                </Part>
                <Part
                    number={2}
                    title="Your AI"
                    titleId={kHeadingId}
                    done={hasAi}
                    dimmed={mustGetHelpersFirst}
                >
                    {props.notice && <Problem>{props.notice}</Problem>}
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
                                        const key = getKey(
                                            assistant.id,
                                            account?.id,
                                        );
                                        const chosen =
                                            canBeUsed(account) &&
                                            key === selected;
                                        return (
                                            <AiAssistantCard
                                                key={key}
                                                assistant={assistant}
                                                account={account}
                                                chosen={chosen}
                                                showModels={
                                                    chosen &&
                                                    (key !== inUse ||
                                                        willTellModels)
                                                }
                                                models={
                                                    key === inUse
                                                        ? props.models
                                                        : undefined
                                                }
                                                choose={() =>
                                                    select(
                                                        assistant.id,
                                                        account!.id,
                                                    )
                                                }
                                                disabled={mustGetHelpersFirst}
                                            />
                                        );
                                    }),
                                )}
                            </div>
                            <OutsideBloomCard disabled={!hasHelperPrograms} />
                        </>
                    )}
                </Part>
                {!props.startChatting && <SendTranscripts />}
                {/* Somebody who works only with an AI outside of Bloom never gets past the set-up, but has snapshots.
                    Bloom needs the helper programs to measure and delete them. */}
                {hasHelperPrograms && (
                    <SnapshotStorage
                        onlyIfAny={!!props.startChatting}
                        aiIsBusy={
                            props.status !== "idle" && props.status !== "off"
                        }
                    />
                )}
            </div>
            {props.startChatting && (
                <Button
                    variant="contained"
                    data-testid="ai-chat-start"
                    disabled={!isSetUp}
                    onClick={props.startChatting}
                    css={css`
                        margin: 12px 16px;
                    `}
                >
                    Start chatting
                </Button>
            )}
        </>
    );
};

// One of the things that the Assistant needs, with its number, or a check mark when it is there.
const Part: React.FunctionComponent<{
    number: number;
    title: string;
    titleId?: string;
    done: boolean;
    // Whether the person has to do another part first.
    dimmed?: boolean;
}> = (props) => (
    <div
        data-testid={`ai-chat-part-${props.number}`}
        css={css`
            display: flex;
            flex-direction: column;
            gap: 8px;
            opacity: ${props.dimmed ? 0.45 : 1};
        `}
    >
        <div
            css={css`
                display: flex;
                align-items: center;
                gap: 8px;
            `}
        >
            <span
                css={css`
                    width: 22px;
                    height: 22px;
                    flex: none;
                    box-sizing: border-box;
                    border-radius: 50%;
                    border: 1.5px solid
                        ${props.done ? kBloomBlue : kChatQuietText};
                    background: ${props.done ? kBloomBlue : "none"};
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 12px;
                `}
            >
                {props.done ? (
                    <CheckIcon
                        titleAccess="Done"
                        css={css`
                            font-size: 16px;
                        `}
                    />
                ) : (
                    props.number
                )}
            </span>
            <Heading id={props.titleId}>{props.title}</Heading>
        </div>
        <div
            css={css`
                margin-left: 30px;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 10px;
                > [role="radiogroup"],
                > [data-testid="ai-chat-card-outside-bloom"] {
                    align-self: stretch;
                }
            `}
        >
            {props.children}
        </div>
    </div>
);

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

// Shows how much space the snapshots take, and lets the person delete them.
const SnapshotStorage: React.FunctionComponent<{
    aiIsBusy: boolean;
    // Whether to show nothing unless there were some when the settings opened.
    onlyIfAny: boolean;
}> = (props) => {
    const [showing, setShowing] = React.useState(!props.onlyIfAny);
    // An effect, because this gets the initial state from outside of React.
    useMountEffect(() => {
        if (props.onlyIfAny)
            get("aiChat/snapshotStorage?which=all", (result) =>
                setShowing(!!result.data.size),
            );
    });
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
    if (!showing) return null;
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
