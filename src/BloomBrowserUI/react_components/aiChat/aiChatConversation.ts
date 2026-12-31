import * as React from "react";
import { get, postJson } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { useSubscribeToWebSocketForObject } from "../../utils/WebSocketManager";
import { getPlainWords } from "./aiChatMarkdown";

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

// See AiStep in AiHow.cs, which explains the fields.
export interface IAiStep {
    label: string;
    command?: string | null;
    seconds?: number | null;
    skills: string[];
    pictureProgram?: string | null;
}

// See AiMadePictures in AiHow.cs, which explains the fields.
export interface IAiMadePictures {
    model?: string | null;
    cost: number;
}

// See AiTotals in AiHow.cs, which explains the fields.
export interface IAiTotals {
    seconds: number;
    ai: string;
    model?: string | null;
    thinking?: string | null;
    tokensIn?: number | null;
    tokensOut?: number | null;
    spent: number;
}

// See AiHow in AiHow.cs, which explains the fields.
export interface IAiHow {
    seconds?: number | null;
    steps: IAiStep[];
    madePictures: IAiMadePictures[];
    totals?: IAiTotals | null;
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
    how?: IAiHow | null;
    pagePicture?: string | null;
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

// See _previousChat in AiChatApi.cs.
export interface IPreviousChat {
    id: string;
    name: string;
    // Only if that chat was about one book.
    bookTitle?: string | null;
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
    // The chat that this new one took the place of when the person opened another book, or null.
    previousChat?: IPreviousChat | null;
    // The name of the collection in which this chat was before Bloom switched to this one to correct a book. Null if there is
    // none.
    returnTo?: string | null;
    messages: IAiChatMessage[];
    // What the AI has begun to do since it last said something, such as "Looking at pictures". It is another object each time.
    // Bloom only tells it when it happens, and does not keep it.
    activity?: { words: string };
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
        previousChat?: IPreviousChat | null;
        returnTo?: string | null;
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
            previousChat: data.previousChat,
            returnTo: data.returnTo,
            // Of an old chat that goes on.
            messages: data.messages,
        })),
    );
    useSubscribeToWebSocketForObject<{
        status: AiChatStatus;
        name?: string | null;
    }>(kWebSocketContext, "status", (data) =>
        apply((old) => ({
            ...old,
            status: data.status,
            name: data.name,
            activity: undefined,
        })),
    );
    useSubscribeToWebSocketForObject<{ words: string }>(
        kWebSocketContext,
        "activity",
        (data) => apply((old) => ({ ...old, activity: data })),
    );
    useSubscribeToWebSocketForObject<{ message: IAiChatMessage }>(
        kWebSocketContext,
        "message",
        (data) =>
            apply((old) => ({
                ...old,
                messages: addOrReplace(old.messages, data.message),
                activity: undefined,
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

// Returns whether Bloom took the message. If not, the chat says why. `keepUnsent` is for a message that is not what the
// person had typed in the message box, so that Bloom still keeps that.
export async function sendToAi(
    text: string,
    images: string[],
    keepUnsent = false,
): Promise<boolean> {
    const result = await postJson("aiChat/send", { text, images, keepUnsent });
    return !!result && result.data;
}

// One of the things that the person can choose from.
export interface IAiChatChoice {
    // What the AI gets when the person chooses this.
    name: string;
    // The file of a picture to show in place of the name.
    path?: string;
}

// One of the things of which the person can check several.
export interface IAiChatCheckBox {
    // What the AI gets when the person has checked this.
    name: string;
    // All that the AI wrote for it, in Markdown.
    text: string;
    // What the text says after the name, in plain words. Often empty.
    explanation: string;
}

// A file that the AI shows by its path.
interface IAiChatFile {
    kind: "picture" | "webPage";
    path: string;
}

// Something that an assistant said, in the order in which to show it.
type AiChatPart =
    | { kind: "words"; text: string }
    | IAiChatFile
    | { kind: "choices"; choices: IAiChatChoice[] }
    | { kind: "checkBoxes"; items: IAiChatCheckBox[] }
    // service: the id of an IOnlineService, as the AI wrote it.
    | { kind: "connect"; service: string }
    // address: that of the page of a book on Bloom Library.
    | { kind: "correct"; address: string }
    // folder: that of a book of this collection.
    | { kind: "upload"; folder: string }
    | { kind: "return" };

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

// The file that a line shows, or undefined if the line has anything else in it.
function readFile(line: string): IAiChatFile | undefined {
    const match = kLineWithPath.exec(line);
    if (!match) return undefined;
    return {
        kind: /^html?$/i.test(match[3]) ? "webPage" : "picture",
        path: match[1] ? withoutEscapes(match[2]) : match[2],
    };
}

// With one of these lines, the AI has Bloom show a button. The first connects it to an online service (AiChatConnect.tsx). The
// others get a book from Bloom Library into a new collection to correct it, upload a book (AiChatUpload.tsx), and lead back to
// the earlier collection (AiChatCorrect.tsx):
//     <!--connect:OpenRouter-->
//     <!--correct:https://bloomlibrary.org/book/o6ey7DCHpP-->
//     <!--upload:C:/My books/The cat-->
//     <!--return-->
const kLineForButton =
    /`*<!--\s*(?:connect\s*:\s*([\w-]+)|correct\s*:\s*(\S+?)|upload\s*:\s*(\S.*?)|return)\s*-->`*/i;

// The same while the AI is still writing it. AiChatAnalytics.RemoveLinesForBloom hides what comes before the "o", the "u" or the "r".
const kStartOfLineForButton =
    /`*<!--\s*(?:co(?:$|[nr][^]*)|u(?:$|p[^]*)|r(?:$|e[^]*))/i;

function splitIntoWordsAndFiles(text: string): AiChatPart[] {
    const parts: AiChatPart[] = [];
    let words: string[] = [];
    const finishWords = () => {
        const joined = words.join("\n").trim();
        if (joined) parts.push({ kind: "words", text: joined });
        words = [];
    };
    for (const line of text.split("\n")) {
        const button = kLineForButton.exec(line);
        if (button) {
            words.push(line.replace(kLineForButton, ""));
            finishWords();
            const [, service, address, folder] = button;
            if (service) parts.push({ kind: "connect", service });
            else if (address) parts.push({ kind: "correct", address });
            else if (folder) parts.push({ kind: "upload", folder });
            else parts.push({ kind: "return" });
            continue;
        }
        const file = readFile(line);
        if (!file) {
            words.push(line);
            continue;
        }
        finishWords();
        parts.push(file);
    }
    finishWords();
    return parts;
}

// With this line, the AI tells Bloom that the list after it holds choices, which the person can click:
//     Which color theme would you like?
//     <!--choose-->
//     - ![Sky](<C:/work/sky.png>)
//     - ![Sunset](<C:/work/sunset.png>)
// An item can also be words. With this line, the person can check several items, and then send them with one button:
//     <!--check-->
//     - **Bigger story text**: The words look small beside the picture.
//     - **More space around the picture**: It touches the edge of the page.
// AiChatAnalytics.RemoveLinesForBloom hides these lines while they arrive.
const kLineBeforeList = /`*<!--\s*(choose|check)\s*-->`*/i;

const kListItem = /^(?:[-*+]|\d+[.)])\s+(\S.*)$/;

// Returns undefined for an item that we do not understand.
function readChoice(item: string): IAiChatChoice | undefined {
    const file = readFile(item);
    if (file || item.startsWith("![")) {
        const name = /^!\[([^\]]+)\]/.exec(item)?.[1].trim();
        return name && file?.kind === "picture"
            ? { name, path: file.path }
            : undefined;
    }
    const name = getPlainWords(item);
    return name ? { name } : undefined;
}

// The name is in bold at the start of the item, or else it is the whole item. Returns undefined for an item that we do not
// understand.
function readCheckBox(item: string): IAiChatCheckBox | undefined {
    if (readFile(item) || item.startsWith("![")) return undefined;
    // An AI may write the box itself.
    const text = item.replace(/^\[[ x]?\]\s+/i, "");
    const bold = /^(\*{2,3}|__)(.+?)\1(?!\*)[\s:：–—-]*(.*)$/.exec(text);
    const boldName = bold && getPlainWords(bold[2]).replace(/[\s:：]+$/, "");
    if (boldName)
        return { name: boldName, text, explanation: getPlainWords(bold[3]) };
    const name = getPlainWords(text);
    return name ? { name, text, explanation: "" } : undefined;
}

// Reads the list at the beginning of a text. Returns undefined if there are too few items, or one that readItem does not
// understand.
function readList<T extends { name: string }>(
    text: string,
    readItem: (item: string) => T | undefined,
    fewest: number,
): { items: T[]; rest: string } | undefined {
    const lines = text.split("\n").map((line) => line.trimEnd());
    const firstOther = lines.findIndex((line) => line && !kListItem.test(line));
    const end = firstOther < 0 ? lines.length : firstOther;
    // An indented line belongs to the item before it, which is then more than we can show.
    if (/^\s/.test(lines[end] ?? "")) return undefined;
    const items: T[] = [];
    for (const line of lines.slice(0, end)) {
        if (!line) continue;
        const item = readItem(kListItem.exec(line)![1]);
        // The AI could not tell which of two with the same name the person chose.
        if (!item || items.some((i) => i.name === item.name)) return undefined;
        items.push(item);
    }
    if (items.length < fewest) return undefined;
    return { items, rest: lines.slice(end).join("\n") };
}

// Reads the list after a line that matches kLineBeforeList. Returns undefined if it cannot be shown for the person to click.
function readListToClick(
    kind: string,
    text: string,
): { part: AiChatPart; rest: string } | undefined {
    if (kind === "choose") {
        const list = readList(text, readChoice, 2);
        return (
            list && {
                part: { kind: "choices", choices: list.items },
                rest: list.rest,
            }
        );
    }
    const list = readList(text, readCheckBox, 1);
    return (
        list && {
            part: { kind: "checkBoxes", items: list.items },
            rest: list.rest,
        }
    );
}

// isGrowing: the AI is still writing the text. The choices or check boxes, and a button for which the AI writes a line, are left
// out until it is all there.
export function splitIntoParts(text: string, isGrowing = false): AiChatPart[] {
    if (isGrowing) text = text.replace(kStartOfLineForButton, "");
    const mark = kLineBeforeList.exec(text);
    if (!mark) return splitIntoWordsAndFiles(text);
    const question = text.substring(0, mark.index);
    if (isGrowing) return splitIntoWordsAndFiles(question);
    // Only the first list can be clicked. It ends where another begins.
    const [first, ...others] = text
        .substring(mark.index + mark[0].length)
        .split(/`*<!--\s*(?:choose|check)\s*-->`*/i);
    const list = readListToClick(mark[1].toLowerCase(), first);
    if (!list)
        return splitIntoWordsAndFiles([question + first, ...others].join(""));
    return [
        ...splitIntoWordsAndFiles(question),
        list.part,
        ...splitIntoWordsAndFiles([list.rest, ...others].join("")),
    ];
}

// What the person tells the AI when they have checked these.
export function describeChecked(names: string[]): string {
    return `Do ${names.length === 1 ? "this" : "these"}: ${names.join("; ")}`;
}

// Which of the items a message from describeChecked names. Empty for any other message.
export function readChecked(items: IAiChatCheckBox[], reply = ""): string[] {
    const list = /^Do (?:this|these): (.*)$/.exec(reply)?.[1];
    return (
        (list &&
            findNames(
                items.map((i) => i.name),
                list,
            )) ||
        []
    );
}

// Which of the names, in their order, make up this list from describeChecked. A name can have a semicolon too, so this tries
// each way to read it.
function findNames(names: string[], list: string): string[] | undefined {
    for (let i = 0; i < names.length; i++) {
        if (list === names[i]) return [names[i]];
        if (!list.startsWith(`${names[i]}; `)) continue;
        const others = findNames(
            names.slice(i + 1),
            list.substring(names[i].length + 2),
        );
        if (others) return [names[i], ...others];
    }
    return undefined;
}

// What the person has chosen in a conversation. Bloom keeps no record of a click, because the person's message has the name
// of the choice.
export interface IChoosing {
    // By the index of a message. One that offered choices has the latest that the person chose of them, and each message with
    // which they chose has its own.
    chosen: (IAiChatChoice | undefined)[];
    // By the index of a message with check boxes: what the person said next. See readChecked.
    repliesToCheckBoxes: (string | undefined)[];
    // The index of the message with the choices or check boxes that still count. Choices do until the person says something
    // else, or the AI offers others. Check boxes do until the person says anything.
    openQuestion?: number;
}

export function readChoosing(messages: IAiChatMessage[]): IChoosing {
    const chosen: IChoosing["chosen"] = [];
    const repliesToCheckBoxes: IChoosing["repliesToCheckBoxes"] = [];
    // Without choices, it is a message with check boxes.
    let open: { index: number; choices?: IAiChatChoice[] } | undefined;
    messages.forEach((message, index) => {
        if (message.kind === "assistant") {
            for (const part of splitIntoParts(message.text)) {
                if (part.kind === "choices")
                    open = { index, choices: part.choices };
                if (part.kind === "checkBoxes") open = { index };
            }
        } else if (message.kind === "person" && open) {
            if (!open.choices) repliesToCheckBoxes[open.index] = message.text;
            const choice =
                message.images.length === 0
                    ? open.choices?.find((c) => c.name === message.text)
                    : undefined;
            if (choice) chosen[index] = chosen[open.index] = choice;
            else open = undefined;
        }
    });
    return { chosen, repliesToCheckBoxes, openQuestion: open?.index };
}

// What the person can do with the choices or check boxes in a message, if it has any.
export function getStateOfAnswer(
    messages: IAiChatMessage[],
    index: number,
    status: AiChatStatus,
    choosing: IChoosing,
): { isGrowing: boolean; canChoose: boolean; choicesAreLocked: boolean } {
    // Bloom offers feedback on the last thing that the AI said, once the AI has finished without a problem.
    const isComplete = !!messages[index].feedback;
    const isGrowing =
        status === "working" && !isComplete && index === messages.length - 1;
    const choicesAreLocked =
        !isGrowing && (!isComplete || choosing.openQuestion !== index);
    // The AI must be waiting for the first choice. Another one after that can wait for the AI, as a typed message does.
    const canSend = choosing.chosen[index]
        ? status !== "off"
        : status === "idle";
    return {
        isGrowing,
        canChoose: isComplete && !choicesAreLocked && canSend,
        choicesAreLocked,
    };
}
