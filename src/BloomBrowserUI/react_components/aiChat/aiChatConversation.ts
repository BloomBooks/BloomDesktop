import * as React from "react";
import { get, postJson } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";

export type AiAssistantId = "claude" | "codex" | "gemini" | "openrouter";

// See OpenRouterCredit in OpenRouterClient.cs, which explains the fields.
export interface IAiCredit {
    problem?: "wrongKey" | "unreachable" | null;
    keyLimit?: number | null;
    keyLeft?: number | null;
    keyReset?: string | null;
    accountTotal?: number | null;
    accountLeft?: number | null;
    runsOutFirst?: "key" | "account" | null;
    isUsedUp?: boolean;
}

// See AiAccount in AiProgram.cs, which explains the fields.
export interface IAiAccount {
    id: string;
    email?: string;
    plan?: string;
    offersGoodModel: boolean;
    credit?: IAiCredit | null;
}

// Whether the person can start a chat with this account.
export function canBeUsed(account?: IAiAccount): boolean {
    return (
        !!account?.offersGoodModel &&
        account.credit?.problem !== "wrongKey" &&
        !account.credit?.isUsedUp
    );
}

// See AiSetupState in AiSetup.cs, which explains the fields.
export interface IAiSetup {
    step: "installing" | "signingIn";
    progress?: number;
    problem?: string;
}

// See AssistantReadiness in AiChatApi.cs, which explains the fields.
export interface IAiReadiness {
    hasHelperPrograms: boolean;
    hasAi: boolean;
    isSetUp: boolean;
    downloadSize: string;
    helperProgramsSetup?: IAiSetup | null;
}

// See AiAssistantInfo in AiProgram.cs, which explains the fields.
export interface IAiAssistantInfo {
    id: AiAssistantId;
    name: string;
    installed: boolean;
    accounts: IAiAccount[];
    asksBeforeEachStep: boolean;
    // What Bloom is doing, or failed to do, because the person clicked something on the card.
    setup?: IAiSetup | null;
    whyUnknown?: "checking" | "didNotAnswer" | null;
}

// See AiChatMessage in AiChatApi.cs, which explains the fields.
export interface IAiChatMessage {
    id: string;
    kind: "person" | "assistant" | "permission" | "problem" | "note";
    text: string;
    images: string[];
    undo?: "available" | "undoing" | "undone" | "changedSince";
    feedback?: "offered" | "happy" | "sad";
    usedOfWeek?: string | null;
    details?: string;
    answer?: "asking" | "allowed" | "refused";
}

// See AiModel in AiAssistant.cs, which explains the fields.
interface IAiModel {
    id: string;
    name: string;
    description: string;
    thinkingLevels: string[];
}

export interface IAiModels {
    // The AI of this conversation. In an old chat, it can be another than the person uses now.
    assistant?: AiAssistantId | null;
    // Such as "Claude Code".
    assistantName?: string | null;
    // Empty until the AI has told us.
    models: IAiModel[];
    // The id of the one in use, and how much it thinks.
    model: string;
    thinking: string;
}

// See AiUsageLimit in AiAssistant.cs, which explains the fields.
export interface IAiUsageLimit {
    minutes: number;
    percentUsed: number;
    resetsAt?: number;
}

// See _status in AiChatApi.cs.
export type AiChatStatus = "off" | "starting" | "working" | "undoing" | "idle";

// What the person said and no AI got, because they had to choose another one, or what they typed and did not send.
export interface IUnsent {
    id: string;
    text: string;
    // As data URLs.
    images: string[];
}

export interface IAiChatConversation {
    // Empty until the person has chosen one.
    assistant: AiAssistantId | "";
    // The id of the account in use, or null until the person has chosen an assistant, or if it is gone.
    account: string | null;
    // While this says that something is missing, there is no way to the chat.
    readiness: IAiReadiness;
    // Why the person must choose an assistant again, if so.
    notice?: string | null;
    unsent?: IUnsent | null;
    status: AiChatStatus;
    // What the list of chats calls this one. Null before the person has said something.
    name?: string | null;
    messages: IAiChatMessage[];
    // Empty until we know it, and for an account that has no limits.
    usage: IAiUsageLimit[];
    // Null until we know it, and for any AI but OpenRouter.
    credit?: IAiCredit | null;
    models: IAiModels;
    // If so, Bloom refuses to start an AI.
    inTeamCollection: boolean;
}

export const kWebSocketContext = "aiChat";

type Change = (old: IAiChatConversation) => IAiChatConversation;

// The conversation as Bloom's C# side has it (AiChatApi.cs), kept up to date as it goes on. Undefined
// until we have got it.
export function useAiChatConversation(): IAiChatConversation | undefined {
    const [conversation, setConversation] =
        React.useState<IAiChatConversation>();

    // The changes that have come since we asked for the conversation, which it may not have yet. Null
    // when we are not waiting for it.
    const changesWhileLoading = React.useRef<Change[] | null>([]);

    // An effect, because this gets the initial state from outside of React.
    useMountEffect(() => {
        get("aiChat/conversation", (result) => {
            const changes = changesWhileLoading.current ?? [];
            changesWhileLoading.current = null;
            // To make a change twice does no harm.
            setConversation(
                changes.reduce((c, change) => change(c), result.data),
            );
        });
    });

    const apply = (change: Change) => {
        changesWhileLoading.current?.push(change);
        setConversation((old) => old && change(old));
    };

    useSubscribeToWebSocketForObject<{
        assistant: AiAssistantId | "";
        account: string | null;
        notice?: string | null;
        unsent?: IUnsent | null;
        name?: string | null;
        messages: IAiChatMessage[];
    }>(kWebSocketContext, "conversationStarted", (data) =>
        apply((old) => ({
            ...old,
            assistant: data.assistant,
            account: data.account,
            notice: data.notice,
            unsent: data.unsent,
            // Those that we have are of the other one. Bloom sends the new ones when it knows them.
            models: { models: [], model: "", thinking: "" },
            name: data.name,
            // Of an old chat that goes on.
            messages: data.messages,
        })),
    );
    useSubscribeToWebSocketForObject<{
        status: AiChatStatus;
        name?: string | null;
    }>(kWebSocketContext, "status", (data) =>
        apply((old) => ({ ...old, status: data.status, name: data.name })),
    );
    useSubscribeToWebSocketForObject<{ message: IAiChatMessage }>(
        kWebSocketContext,
        "message",
        (data) =>
            apply((old) => ({
                ...old,
                messages: addOrReplace(old.messages, data.message),
            })),
    );
    useSubscribeToWebSocketForObject<IAiReadiness>(
        kWebSocketContext,
        "readiness",
        (data) => apply((old) => ({ ...old, readiness: data })),
    );
    useSubscribeToWebSocketForObject<{ usage: IAiUsageLimit[] }>(
        kWebSocketContext,
        "usage",
        (data) => apply((old) => ({ ...old, usage: data.usage })),
    );
    useSubscribeToWebSocketForObject<{ credit: IAiCredit | null }>(
        kWebSocketContext,
        "credit",
        (data) => apply((old) => ({ ...old, credit: data.credit })),
    );
    useSubscribeToWebSocketForObject<IAiModels>(
        kWebSocketContext,
        "models",
        (data) => apply((old) => ({ ...old, models: data })),
    );
    return conversation;
}

function addOrReplace(
    messages: IAiChatMessage[],
    message: IAiChatMessage,
): IAiChatMessage[] {
    return messages.some((m) => m.id === message.id)
        ? messages.map((m) => (m.id === message.id ? message : m))
        : [...messages, message];
}

// Go back to a chat. Without an id, it is the one that is open, or else the latest, or else a new one.
export function openChat(id?: string) {
    postJson("aiChat/openChat", { id });
}

// Returns whether Bloom took the message. If not, the chat says why.
export async function sendToAi(
    text: string,
    images: string[],
): Promise<boolean> {
    const result = await postJson("aiChat/send", { text, images });
    return !!result && result.data;
}

// Something that an assistant said, in the order in which to show it.
type AiChatPart =
    | { kind: "words"; text: string }
    | { kind: "picture"; path: string }
    | { kind: "webPage"; path: string };

// The words that Bloom starts the AI with (AssistantSkills.GetWordsForSidebar) tell it to show something
// by writing the path of a file on a line of its own. AIs like to decorate such a line, as code or as a
// Markdown link or picture, so we allow for that.
const kLineWithPath =
    /^[\s>*-]*(?:!?\[[^\]]*\]\()?[`"<]*(file:\/\/\/)?([A-Za-z]:[\\/][^`"<>|]*?\.(png|jpe?g|gif|webp|svg|html?))[`">]*\)?[\s.]*$/i;

// The path that a file URL stands for, such as "C:/my work/a.png" for "C:/my%20work/a.png".
function withoutEscapes(path: string): string {
    try {
        return decodeURIComponent(path);
    } catch {
        // It has a % that begins no escape, so it was never encoded.
        return path;
    }
}

export function splitIntoParts(text: string): AiChatPart[] {
    const parts: AiChatPart[] = [];
    let words: string[] = [];
    const finishWords = () => {
        const joined = words.join("\n").trim();
        if (joined) parts.push({ kind: "words", text: joined });
        words = [];
    };
    for (const line of text.split("\n")) {
        const match = kLineWithPath.exec(line);
        if (!match) {
            words.push(line);
            continue;
        }
        finishWords();
        parts.push({
            kind: /^html?$/i.test(match[3]) ? "webPage" : "picture",
            path: match[1] ? withoutEscapes(match[2]) : match[2],
        });
    }
    finishWords();
    return parts;
}
