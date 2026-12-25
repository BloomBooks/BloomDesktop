import { css } from "@emotion/react";
import * as React from "react";
import CheckIcon from "@mui/icons-material/Check";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import {
    Button,
    Checkbox,
    CircularProgress,
    FormControlLabel,
} from "@mui/material";
import { kBloomBlue } from "../../bloomMaterialUITheme";
import { get, postJson, postString, useApiBoolean } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import {
    AiAssistantId,
    IAiAssistantInfo,
    IAiModels,
    kAssistantNames,
} from "./aiChatConversation";
import { AiChatModelChooser } from "./AiChatModelChooser";
import { kChatBorder, kChatQuietText } from "./aiChatTheme";

const kDescriptions: Record<
    AiAssistantId,
    { program: string; maker: string; website: string }
> = {
    claude: {
        program: "Claude Code",
        maker: "Anthropic",
        website: "https://claude.com/claude-code",
    },
    codex: {
        program: "Codex",
        maker: "OpenAI",
        website: "https://openai.com/codex",
    },
};

// Shows which AI programs are on this computer, and lets the person choose the one to talk with. For
// any other AI on this computer, it gives a prompt to paste into that AI's own app.
export const AiChatSettings: React.FunctionComponent<{
    chosen: AiAssistantId | "";
    models: IAiModels;
    choose: (assistant: AiAssistantId) => void;
    close: () => void;
}> = (props) => {
    const [assistants, setAssistants] = React.useState<IAiAssistantInfo[]>();

    const look = () => {
        setAssistants(undefined);
        get("aiChat/assistants", (result) => setAssistants(result.data));
    };
    useMountEffect(look);

    const foundAny = !!assistants?.some((a) => a.installed);
    return (
        <div
            css={css`
                flex: 1;
                overflow-y: auto;
                padding: 20px 16px;
                display: flex;
                flex-direction: column;
                gap: 12px;
            `}
        >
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
                    <Heading>
                        {foundAny
                            ? "Which AI do you want to use?"
                            : "First, you need an AI on this computer"}
                    </Heading>
                    <Explanation>
                        {foundAny
                            ? "The AI Helper uses an AI program that is on this computer, with your own account."
                            : "The AI Helper works with Claude Code and Codex, and Bloom did not find either of them here. Install one, sign in to it with your own account, and then click “Look again”."}
                    </Explanation>
                    {assistants.map((assistant) => (
                        <AssistantCard
                            key={assistant.id}
                            assistant={assistant}
                            chosen={
                                assistant.installed &&
                                assistant.id === props.chosen
                            }
                            choose={() => props.choose(assistant.id)}
                        />
                    ))}
                    <Button
                        size="small"
                        onClick={look}
                        css={css`
                            align-self: flex-start;
                        `}
                    >
                        Look again
                    </Button>
                </>
            )}
            {props.chosen && (
                <>
                    <AiChatModelChooser models={props.models} />
                    <SendTranscripts />
                    <Button
                        variant="contained"
                        data-testid="ai-chat-settings-done"
                        onClick={props.close}
                        css={css`
                            align-self: flex-start;
                        `}
                    >
                        Back to the chat
                    </Button>
                </>
            )}
            <AnotherAi />
        </div>
    );
};

const Heading: React.FunctionComponent = (props) => (
    <div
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

const AssistantCard: React.FunctionComponent<{
    assistant: IAiAssistantInfo;
    chosen: boolean;
    choose: () => void;
}> = (props) => {
    const description = kDescriptions[props.assistant.id];
    const name = kAssistantNames[props.assistant.id];

    let situation: string;
    let action: React.ReactNode;
    if (!props.assistant.installed) {
        situation = "Not on this computer";
        action = (
            <Button
                size="small"
                variant="outlined"
                onClick={() => postString("link", description.website)}
            >
                Get it
            </Button>
        );
    } else if (!props.assistant.signedIn) {
        situation = "Installed, but not signed in";
        action = (
            <Button
                size="small"
                variant="outlined"
                onClick={() => postString("aiChat/signIn", props.assistant.id)}
            >
                Sign in
            </Button>
        );
    } else {
        situation = "Ready to use";
        action = props.chosen ? (
            <CheckCircleIcon
                titleAccess="You are using this one"
                css={css`
                    color: ${kBloomBlue};
                `}
            />
        ) : (
            <Button
                size="small"
                variant="contained"
                data-testid={`ai-chat-choose-${props.assistant.id}`}
                onClick={props.choose}
            >
                Use {name}
            </Button>
        );
    }

    return (
        <div
            css={css`
                display: flex;
                align-items: center;
                gap: 12px;
                padding: 14px;
                border-radius: 14px;
                border: 1.5px solid ${props.chosen ? kBloomBlue : kChatBorder};
            `}
        >
            <div
                css={css`
                    flex: 1;
                `}
            >
                <div
                    css={css`
                        font-weight: 600;
                    `}
                >
                    {description.program}
                </div>
                <div
                    css={css`
                        color: ${kChatQuietText};
                        font-size: 12px;
                    `}
                >
                    {description.maker}
                    <br />
                    {situation}
                </div>
            </div>
            {action}
        </div>
    );
};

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
                label="Send AI Helper chats to the Bloom developers"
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
                For developers and testers of Bloom. Each chat is sent when it
                ends, with its pictures and what the AI read in your books.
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
                on this computer and can run commands here. Gemini CLI is one.
                Copy this prompt, paste it into that app, and talk with your AI
                there.
            </Explanation>
            <Button
                size="small"
                variant="outlined"
                data-testid="ai-chat-copy-prompt"
                startIcon={copied ? <CheckIcon /> : undefined}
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
