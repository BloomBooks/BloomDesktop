import { css } from "@emotion/react";
import * as React from "react";
import { Button } from "@mui/material";
import { kBloomBlue, kBloomRed } from "../../bloomMaterialUITheme";
import { postJson, postString } from "../../utils/bloomApi";
import { useConnectService } from "../onlineServices/useConnectService";
import { IAiCredit } from "./aiChatConversation";
import { kChatProblemText, kChatQuietText } from "./aiChatTheme";
import { LimitBar } from "./AiChatUsage";

// In dollars. The AI Image Editor (OpenRouterCreditsHeader.tsx in bloom-ai-image-tools) turns red at the same amount, and
// has the same words for the two limits.
const kLow = 3;

const kKeysPage = "https://openrouter.ai/settings/keys";

// What the card says about the limit that stops the work first.
const kWordsOfFirst = {
    key: {
        usedUp: "The limit of this key is used up. Raise it on OpenRouter’s website and then open Settings again, or use another key.",
        first: "The key’s limit will stop the work first.",
        button: "Change the key’s limit",
        page: kKeysPage,
    },
    account: {
        usedUp: "Your OpenRouter account has no credit left. Buy more on OpenRouter’s website, and then open Settings again.",
        first: "The account’s credit will stop the work first.",
        button: "Buy credit",
        page: "https://openrouter.ai/settings/credits",
    },
};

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

export function formatMoney(amount: number): string {
    // An account can owe a little.
    const formatted = Math.max(0, amount).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return `US$${formatted}`;
}

const Limit: React.FunctionComponent<{ limit: ILimit }> = (props) => {
    const { name, left, total } = props.limit;
    return (
        <LimitBar
            name={name}
            amount={`${formatMoney(left)} left of ${formatMoney(total)}`}
            percent={total > 0 ? (100 * left) / total : 0}
            color={left < kLow ? kBloomRed : kBloomBlue}
        />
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
    const words = runsOutFirst && kWordsOfFirst[runsOutFirst];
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
            {words && isUsedUp && <Problem>{words.usedUp}</Problem>}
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
            {words && !isUsedUp && limits.length === 2 && (
                <div
                    css={css`
                        color: ${kChatQuietText};
                        font-size: 12px;
                    `}
                >
                    {words.first}
                </div>
            )}
            {words && (
                <Button
                    size="small"
                    variant={isUsedUp ? "contained" : "text"}
                    data-testid="ai-chat-more-credit"
                    onClick={() => postString("link", words.page)}
                    css={css`
                        align-self: flex-start;
                        // A button without a frame looks as if it had more space around it than the lines above it.
                        margin-bottom: ${isUsedUp ? 0 : -6}px;
                    `}
                >
                    {words.button}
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

// What the card of OpenRouter shows once its program is installed: what is left for the key that Bloom has, and a button that
// leads to the place for entering one.
export const OpenRouterKey: React.FunctionComponent<{
    // Undefined if Bloom has no key.
    credit?: IAiCredit;
}> = (props) => {
    const openSettings = useConnectService(
        "OpenRouter",
        (check, openedHere) => {
            // Bloom then uses this AI from now on.
            if (check && openedHere)
                postJson("aiChat/signIn", {
                    assistant: "openrouter",
                    account: null,
                });
        },
    );
    const needsKey = !props.credit || props.credit.problem === "wrongKey";
    return (
        <>
            {props.credit && <CreditDetails credit={props.credit} />}
            <Button
                size="small"
                variant={needsKey ? "contained" : "text"}
                data-testid="ai-chat-connect-openrouter"
                onClick={openSettings}
            >
                {needsKey ? "Connect OpenRouter…" : "Use another key"}
            </Button>
        </>
    );
};
