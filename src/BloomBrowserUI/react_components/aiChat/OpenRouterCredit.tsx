import { css } from "@emotion/react";
import * as React from "react";
import { Button, TextField } from "@mui/material";
import { kBloomBlue, kBloomRed } from "../../bloomMaterialUITheme";
import { postJson, postString } from "../../utils/bloomApi";
import { IAiCredit } from "./aiChatConversation";
import { kChatBorder, kChatProblemText, kChatQuietText } from "./aiChatTheme";

// In dollars. The AI Image Editor (OpenRouterCreditsHeader.tsx in bloom-ai-image-tools) turns red at the same amount, and
// has the same words for the two limits.
const kLow = 3;

const kKeysPage = "https://openrouter.ai/settings/keys";
const kCreditPage = "https://openrouter.ai/settings/credits";

interface ILimit {
    which: "key" | "account";
    name: string;
    left: number;
    total: number;
}

function getLimits(credit: IAiCredit): ILimit[] {
    const limits: ILimit[] = [];
    if (typeof credit.keyLeft === "number")
        limits.push({
            which: "key",
            name: credit.keyReset
                ? `This key’s ${credit.keyReset} limit`
                : "This key’s limit",
            left: credit.keyLeft,
            total: credit.keyLimit!,
        });
    if (typeof credit.accountLeft === "number")
        limits.push({
            which: "account",
            name: "Your whole OpenRouter account",
            left: credit.accountLeft,
            total: credit.accountTotal!,
        });
    return limits;
}

function formatMoney(amount: number): string {
    // An account can owe a little.
    const formatted = Math.max(0, amount).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return `US$${formatted}`;
}

const Limit: React.FunctionComponent<{ limit: ILimit }> = (props) => {
    const { left, total } = props.limit;
    const percent =
        total > 0 ? Math.min(100, Math.max(0, (100 * left) / total)) : 0;
    return (
        <div
            css={css`
                color: ${kChatQuietText};
                font-size: 11px;
            `}
        >
            <div
                css={css`
                    display: flex;
                    flex-wrap: wrap;
                    justify-content: space-between;
                    column-gap: 8px;
                    margin-bottom: 3px;
                `}
            >
                <span>{props.limit.name}</span>
                <span>
                    {formatMoney(left)} left of {formatMoney(total)}
                </span>
            </div>
            <div
                css={css`
                    height: 3px;
                    border-radius: 2px;
                    overflow: hidden;
                    background: ${kChatBorder};
                `}
            >
                <div
                    css={css`
                        width: ${percent}%;
                        height: 100%;
                        background: ${left < kLow ? kBloomRed : kBloomBlue};
                    `}
                />
            </div>
        </div>
    );
};

// Below the chat: what is left of the limit that will stop the work first.
export const OpenRouterCreditInChat: React.FunctionComponent<{
    credit: IAiCredit;
}> = (props) => {
    const first = getLimits(props.credit).find(
        (limit) => limit.which === props.credit.runsOutFirst,
    );
    if (!first) return null;
    return (
        <div
            data-testid="ai-chat-credit"
            css={css`
                padding: 0 16px 12px;
            `}
        >
            <Limit limit={first} />
        </div>
    );
};

// On the card: both limits, which of them stops the work, and what the person can do about it.
const CreditDetails: React.FunctionComponent<{ credit: IAiCredit }> = (
    props,
) => {
    const { problem, isUsedUp, runsOutFirst } = props.credit;
    if (problem === "wrongKey")
        return (
            <Problem>
                OpenRouter does not accept this key. It may have been deleted or
                have expired.
            </Problem>
        );
    if (problem === "unreachable")
        return (
            <Problem>
                Bloom could not reach OpenRouter to ask how much is left.
            </Problem>
        );
    const limits = getLimits(props.credit);
    return (
        <div
            css={css`
                align-self: stretch;
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 8px;
            `}
        >
            {isUsedUp && (
                <Problem>
                    {runsOutFirst === "key"
                        ? "The limit of this key is used up. Raise it on OpenRouter’s website and then click “Look again” below, or use another key."
                        : "Your OpenRouter account has no credit left. Buy more on OpenRouter’s website, and then click “Look again” below."}
                </Problem>
            )}
            {typeof props.credit.keyLeft !== "number" && (
                <div
                    css={css`
                        display: flex;
                        justify-content: space-between;
                        color: ${kChatQuietText};
                        font-size: 11px;
                    `}
                >
                    <span>This key’s limit</span>
                    <span>None set</span>
                </div>
            )}
            {limits.map((limit) => (
                <Limit key={limit.which} limit={limit} />
            ))}
            {!isUsedUp && limits.length === 2 && (
                <div
                    css={css`
                        color: ${kChatQuietText};
                        font-size: 12px;
                    `}
                >
                    {runsOutFirst === "key"
                        ? "The key’s limit will stop the work first."
                        : "The account’s credit will stop the work first."}
                </div>
            )}
            {runsOutFirst && (
                <Button
                    size="small"
                    variant={isUsedUp ? "contained" : "text"}
                    data-testid="ai-chat-more-credit"
                    onClick={() =>
                        postString(
                            "link",
                            runsOutFirst === "key" ? kKeysPage : kCreditPage,
                        )
                    }
                    css={css`
                        align-self: flex-start;
                    `}
                >
                    {runsOutFirst === "key"
                        ? "Change the key’s limit"
                        : "Buy credit"}
                </Button>
            )}
        </div>
    );
};

const Problem: React.FunctionComponent = (props) => (
    <div
        role="alert"
        css={css`
            color: ${kChatProblemText};
        `}
    >
        {props.children}
    </div>
);

// What the card of OpenRouter shows once its program is installed: what is left for the key that Bloom has, and the
// box for entering one.
export const OpenRouterKey: React.FunctionComponent<{
    // Undefined if Bloom has no key.
    credit?: IAiCredit;
}> = (props) => {
    const [isChanging, setIsChanging] = React.useState(false);
    const needsKey = !props.credit || props.credit.problem === "wrongKey";
    return (
        <>
            {props.credit && <CreditDetails credit={props.credit} />}
            {needsKey || isChanging ? (
                <KeyBox
                    replaces={!!props.credit}
                    // Bloom then tells us about the new key, but the card stays the same one.
                    onAccepted={() => setIsChanging(false)}
                    onCancel={needsKey ? undefined : () => setIsChanging(false)}
                />
            ) : (
                <Button
                    size="small"
                    data-testid="ai-chat-other-key"
                    onClick={() => setIsChanging(true)}
                >
                    Use another key
                </Button>
            )}
        </>
    );
};

const KeyBox: React.FunctionComponent<{
    // Whether Bloom has a key, which this one takes the place of.
    replaces: boolean;
    onAccepted: () => void;
    onCancel?: () => void;
}> = (props) => {
    const [key, setKey] = React.useState("");
    const [isChecking, setIsChecking] = React.useState(false);
    const [problem, setProblem] = React.useState("");

    const submit = async () => {
        setIsChecking(true);
        setProblem("");
        // Undefined if Bloom failed, which it has told the person.
        const result = await postJson("aiChat/openRouterKey", { key });
        setIsChecking(false);
        const answer = result && (result.data as IAiCredit);
        if (answer?.problem === "wrongKey")
            setProblem(
                "OpenRouter does not accept this key. Check that you copied all of it.",
            );
        else if (answer?.problem === "unreachable")
            setProblem(
                "Bloom could not reach OpenRouter. Check your internet connection.",
            );
        else if (answer) {
            setKey("");
            props.onAccepted();
        }
    };

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
            css={css`
                align-self: stretch;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 8px;
            `}
        >
            <TextField
                fullWidth
                size="small"
                type="password"
                autoComplete="off"
                label="OpenRouter key"
                placeholder="sk-or-…"
                data-testid="ai-chat-openrouter-key"
                value={key}
                error={!!problem}
                helperText={
                    problem ||
                    (props.replaces
                        ? "This also replaces the key that “Edit with AI” uses for pictures."
                        : "Bloom keeps it on this computer, and also uses it when you make pictures with “Edit with AI”.")
                }
                onChange={(e) => setKey(e.target.value)}
            />
            <div
                css={css`
                    display: flex;
                    flex-wrap: wrap;
                    gap: 8px;
                `}
            >
                <Button
                    size="small"
                    variant="contained"
                    type="submit"
                    data-testid="ai-chat-use-key"
                    disabled={isChecking || !key.trim()}
                >
                    {isChecking ? "Checking…" : "Use this key"}
                </Button>
                {props.onCancel ? (
                    <Button size="small" onClick={props.onCancel}>
                        Cancel
                    </Button>
                ) : (
                    <Button
                        size="small"
                        data-testid="ai-chat-get-key"
                        onClick={() => postString("link", kKeysPage)}
                    >
                        Get a key
                    </Button>
                )}
            </div>
        </form>
    );
};
