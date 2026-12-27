import { css } from "@emotion/react";
import * as React from "react";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import {
    Button,
    Collapse,
    LinearProgress,
    Radio,
    useMediaQuery,
} from "@mui/material";
import { kBloomBlue } from "../../bloomMaterialUITheme";
import { get, postJson, postString } from "../../utils/bloomApi";
import { BloomTooltip } from "../BloomToolTip";
import {
    AiAssistantId,
    canBeUsed,
    IAiAccount,
    IAiAssistantInfo,
    IAiModels,
} from "./aiChatConversation";
import { AiChatModelChooser } from "./AiChatModelChooser";
import { kChatBorder, kChatProblemText, kChatQuietText } from "./aiChatTheme";
import { OpenRouterKey } from "./OpenRouterCredit";

interface IDescription {
    maker: string;
    // For somebody who has no account yet. What the makers say of one without a paid plan, no more than that:
    // https://learn.chatgpt.com/docs/pricing, https://antigravity.google/docs/plans and
    // https://code.claude.com/docs/en/setup.
    cost: string;
    // Why the plan that costs nothing is not enough, if there is one.
    whyNotFree?: string;
    // Why another program of the same maker, which the person may have, is not enough.
    whyThisProgram?: string;
    // For somebody who has the free plan, if there is something that they should still know.
    freePlan?: string;
    // What helps when the models of the free plan are not good enough.
    paidPlan: string;
    // What the maker calls the program.
    programName: string;
    // What Bloom is going to install, about how large it is, and what the person does after that.
    program: string;
    // What the person finds on the page where they sign in.
    signIn: string;
    website: string;
}

// What is below the name lines up with it, not with the radio button.
const kLeftOfText = 42;

const kDescriptions: Record<AiAssistantId, IDescription> = {
    claude: {
        maker: "Anthropic",
        cost: "Needs a paid Claude plan.",
        // https://code.claude.com/docs/en/desktop-quickstart
        whyThisProgram:
            "The Claude desktop app is not enough by itself. Bloom needs a separate program, Claude Code, and can install it for you. It uses the same Claude plan.",
        paidPlan: "a paid Claude plan",
        programName: "Claude Code",
        program:
            "Bloom will install Claude Code from Anthropic, about 330 MB. Then you sign in with your paid Claude account.",
        signIn: "Your web browser will open Anthropic’s page. The account needs a paid plan.",
        website: "https://claude.com/claude-code",
    },
    codex: {
        maker: "OpenAI",
        // There is a free plan too, but not with models that are good enough (see CodexProgram.cs).
        cost: "Needs a paid ChatGPT plan.",
        whyNotFree:
            "The AI models that come with the free ChatGPT plan make too many mistakes when they work on books.",
        paidPlan: "a paid ChatGPT plan",
        programName: "Codex",
        program:
            "Bloom will install OpenAI’s program Codex, about 210 MB. Then you sign in with your paid ChatGPT account.",
        signIn: "Your web browser will open OpenAI’s page. The account needs a paid plan.",
        website: "https://openai.com/codex",
    },
    gemini: {
        maker: "Google",
        // In December 2026, a trial got about 15 requests of all kinds out of a week. That can change at any time, so we
        // give no number.
        cost: "Free to try, with a weekly limit: enough for a few jobs a week.",
        paidPlan: "a paid Google AI plan",
        programName: "Antigravity",
        freePlan: "The free plan is enough for a few jobs a week.",
        program:
            "Bloom will install Google’s program for this, Antigravity CLI (agy), about 340 MB. Then you can sign in or create a free account.",
        signIn: "Your web browser will open Google’s page. You can create a free account there.",
        website: "https://antigravity.google/product/antigravity-cli",
    },
    openrouter: {
        maker: "One account for the AIs of many makers",
        // What the jobs of our trials cost in December 2026 (see OpenRouterProgram.cs).
        cost: "No plan: you pay for what you use. A job costs about 20 to 30 US cents with Gemini Helium, or 2 to 12 with Kimi.",
        paidPlan: "credit on OpenRouter",
        programName: "Codex",
        program:
            "Bloom will install a program from OpenAI that does the work, Codex, about 210 MB. Then you enter your OpenRouter key.",
        signIn: "You need an OpenRouter account with some credit, and a key that you make there.",
        website: "https://openai.com/codex",
    },
};

// One account of an AI program, which the person can choose. The chosen one grows to show the choice of its models.
// Without an account, the card helps the person to install the
// program or to sign in.
export const AiAssistantCard: React.FunctionComponent<{
    assistant: IAiAssistantInfo;
    account?: IAiAccount;
    chosen: boolean;
    choose: () => void;
    // Whether to show the choice of its models, and those that there are. Undefined until we know them.
    showModels: boolean;
    models?: IAiModels;
}> = (props) => {
    const lessMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
    const { id, name } = props.assistant;
    const description = kDescriptions[id];
    const selectable = canBeUsed(props.account);
    return (
        <div
            data-testid={`ai-chat-card-${id}`}
            css={css`
                border-radius: 14px;
                border: 1.5px solid ${props.chosen ? kBloomBlue : kChatBorder};
                // Not for a button in a card that cannot be chosen, or it would look chosen.
                &:has(input:focus-visible) {
                    border-color: ${kBloomBlue};
                }
            `}
        >
            <label
                css={css`
                    display: flex;
                    align-items: flex-start;
                    gap: 6px;
                    padding: 10px 14px 10px 6px;
                    cursor: ${selectable ? "pointer" : "default"};
                `}
            >
                <Radio
                    size="small"
                    name="ai-chat-assistant"
                    checked={props.chosen}
                    disabled={!selectable}
                    onChange={props.choose}
                    css={css`
                        padding: 1px 6px;
                    `}
                />
                <div
                    css={css`
                        // Or a long email address would make the card wider.
                        min-width: 0;
                        overflow-wrap: anywhere;
                    `}
                >
                    <div
                        css={css`
                            font-weight: 600;
                        `}
                    >
                        {name}
                    </div>
                    {props.account && (
                        <div>{describeAccount(props.account)}</div>
                    )}
                    <Quiet>
                        {describeMaker(description, props.account)}
                        {description.whyNotFree && !props.account?.plan && (
                            <Info text={description.whyNotFree} />
                        )}
                        {description.whyThisProgram && (
                            <Info text={description.whyThisProgram} />
                        )}
                        {props.assistant.asksBeforeEachStep && (
                            <>
                                <br />
                                On this version of Windows, it will ask you
                                before each step.
                            </>
                        )}
                    </Quiet>
                </div>
            </label>
            {/* Not in the label, or a click here would choose the card. */}
            <Collapse
                in={props.showModels}
                timeout={lessMotion ? 0 : 200}
                unmountOnExit
            >
                <div
                    css={css`
                        padding: 6px 14px 14px ${kLeftOfText}px;
                    `}
                >
                    <AiChatModelChooser models={props.models} name={name} />
                </div>
            </Collapse>
            {(!selectable || id === "openrouter") && (
                <div
                    css={css`
                        display: flex;
                        flex-direction: column;
                        align-items: flex-start;
                        gap: 8px;
                        padding: 0 14px 14px ${kLeftOfText}px;
                    `}
                >
                    <NextStep
                        assistant={props.assistant}
                        account={props.account}
                        description={description}
                    />
                </div>
            )}
        </div>
    );
};

// For an AI that Bloom cannot run itself, so there is nothing to choose here. Bloom composes the prompt (AssistantSkills.cs),
// in English, because it is for the AI. It also says what to do if that AI cannot run commands.
export const OutsideBloomCard: React.FunctionComponent = () => {
    const [copied, setCopied] = React.useState(false);

    const copyPrompt = () =>
        get("external/assistant-prompt", (result) => {
            postJson("common/clipboardText", { text: result.data.words });
            setCopied(true);
        });

    return (
        <div
            data-testid="ai-chat-card-outside-bloom"
            css={css`
                border-radius: 14px;
                border: 1.5px solid ${kChatBorder};
                padding: 10px 14px 14px ${kLeftOfText}px;
            `}
        >
            <div
                css={css`
                    font-weight: 600;
                `}
            >
                Use your AI outside Bloom
            </div>
            <Quiet>
                Work on your books from any AI app that can run commands on this
                computer. Copy this prompt and paste it there.
            </Quiet>
            <Button
                size="small"
                variant="outlined"
                data-testid="ai-chat-copy-prompt"
                startIcon={copied ? <CheckIcon /> : <ContentCopyIcon />}
                onClick={copyPrompt}
                css={css`
                    margin-top: 8px;
                `}
            >
                {copied ? "Copied" : "Copy prompt"}
            </Button>
        </div>
    );
};

const Quiet: React.FunctionComponent = (props) => (
    <div
        css={css`
            color: ${kChatQuietText};
            font-size: 12px;
        `}
    >
        {props.children}
    </div>
);

const Info: React.FunctionComponent<{ text: string }> = (props) => (
    <BloomTooltip tip={props.text} placement="bottom">
        <InfoOutlinedIcon
            // For somebody without a mouse, or who does not see the tooltip.
            tabIndex={0}
            role="img"
            aria-hidden={false}
            aria-label={props.text}
            data-testid="ai-chat-info"
            css={css`
                font-size: 15px;
                margin-left: 4px;
                vertical-align: text-bottom;
            `}
        />
    </BloomTooltip>
);

// What one needs to begin only matters until we know that the person has it.
function describeMaker(
    description: IDescription,
    account?: IAiAccount,
): string {
    const note = account?.plan
        ? account.plan === "free" && description.freePlan
        : description.cost;
    return note ? `${description.maker}. ${note}` : description.maker;
}

function describeAccount(account: IAiAccount): string {
    if (account.credit)
        // If it cannot be used, the rest of the card says why.
        return canBeUsed(account) ? "Uses your OpenRouter key" : "";
    const plan =
        account.plan &&
        `${account.plan[0].toUpperCase()}${account.plan.slice(1)} plan`;
    return (
        [account.email, plan].filter((part) => part).join(" · ") ||
        "Ready to use"
    );
}

function describeWeakModels(
    description: IDescription,
    account: IAiAccount,
): string {
    return account.plan === "free"
        ? `The models that come with the free plan are not good enough for working on books. You need ${description.paidPlan}.`
        : "The models that this account offers are not good enough for working on books.";
}

// What the person can do to get closer to using the AI, or how far Bloom is with it.
const NextStep: React.FunctionComponent<{
    assistant: IAiAssistantInfo;
    // One that cannot be used because of its models, or nothing.
    account?: IAiAccount;
    description: IDescription;
}> = (props) => {
    const { id, installed, setup } = props.assistant;
    const [confirming, setConfirming] = React.useState(false);
    const start = () => {
        setConfirming(false);
        if (installed)
            postJson("aiChat/signIn", {
                assistant: id,
                account: props.account?.id ?? null,
            });
        else postString("aiChat/install", id);
    };

    if (id === "openrouter" && installed) {
        return (
            <>
                {!props.account && <Quiet>{props.description.signIn}</Quiet>}
                <OpenRouterKey credit={props.account?.credit ?? undefined} />
            </>
        );
    }
    if (confirming) {
        return (
            <>
                <div role="alert">
                    This replaces{" "}
                    {props.account?.email ?? "the account that you have"} in{" "}
                    {props.description.programName}, also for other apps on this
                    computer.
                </div>
                <div
                    css={css`
                        display: flex;
                        gap: 8px;
                    `}
                >
                    <Button
                        size="small"
                        variant="contained"
                        data-testid={`ai-chat-replace-account-${id}`}
                        onClick={start}
                    >
                        Continue
                    </Button>
                    <Button
                        size="small"
                        variant="outlined"
                        data-testid={`ai-chat-keep-account-${id}`}
                        // The button that had the focus is gone, and this one is safe to press twice.
                        autoFocus
                        onClick={() => setConfirming(false)}
                    >
                        Cancel
                    </Button>
                </div>
            </>
        );
    }
    if (setup?.problem) {
        return (
            <>
                <div
                    role="alert"
                    css={css`
                        color: ${kChatProblemText};
                    `}
                >
                    {setup.problem}
                </div>
                <div
                    css={css`
                        display: flex;
                        gap: 8px;
                    `}
                >
                    <Button
                        size="small"
                        variant="contained"
                        data-testid={`ai-chat-try-again-${id}`}
                        onClick={
                            props.account ? () => setConfirming(true) : start
                        }
                    >
                        Try again
                    </Button>
                    {!installed && (
                        <Button
                            size="small"
                            onClick={() =>
                                postString("link", props.description.website)
                            }
                        >
                            Open {props.description.maker}’s website
                        </Button>
                    )}
                </div>
            </>
        );
    }
    if (setup) {
        return (
            <>
                <Progress
                    label={
                        setup.step === "signingIn"
                            ? "Waiting for you in your web browser"
                            : "Installing"
                    }
                    progress={setup.progress}
                />
                <Button
                    size="small"
                    variant="outlined"
                    data-testid={`ai-chat-cancel-${id}`}
                    onClick={() => postString("aiChat/cancelSetup", id)}
                >
                    Cancel
                </Button>
            </>
        );
    }
    if (props.account) {
        return (
            <>
                <div>
                    {describeWeakModels(props.description, props.account)}
                </div>
                <Button
                    size="small"
                    variant="outlined"
                    data-testid={`ai-chat-other-account-${id}`}
                    onClick={() => setConfirming(true)}
                >
                    Sign in with another account
                </Button>
            </>
        );
    }
    if (props.assistant.whyUnknown === "checking") {
        return <Progress label="Still checking whether you are signed in" />;
    }
    return (
        <>
            {props.assistant.whyUnknown === "didNotAnswer" && (
                <div role="alert">
                    {props.description.programName} did not answer, so Bloom
                    does not know whether you are signed in. You can click “Look
                    again” below.
                </div>
            )}
            <Quiet>
                {installed
                    ? props.description.signIn
                    : props.description.program}
            </Quiet>
            <Button
                size="small"
                variant="contained"
                data-testid={`ai-chat-${installed ? "sign-in" : "install"}-${id}`}
                onClick={start}
            >
                {installed ? "Sign in" : "Install"}
            </Button>
        </>
    );
};

const Progress: React.FunctionComponent<{
    label: string;
    // From 0 to 1, if we know it.
    progress?: number | null;
}> = (props) => {
    const percent =
        typeof props.progress === "number"
            ? Math.round(props.progress * 100)
            : undefined;
    return (
        <div
            css={css`
                align-self: stretch;
            `}
        >
            <div
                css={css`
                    margin-bottom: 6px;
                `}
            >
                {props.label}
                {percent === undefined ? "…" : `… ${percent}%`}
            </div>
            <LinearProgress
                aria-label={props.label}
                variant={
                    percent === undefined ? "indeterminate" : "determinate"
                }
                value={percent}
            />
        </div>
    );
};
