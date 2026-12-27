import { css } from "@emotion/react";
import * as React from "react";
import { kBloomBlue, kBloomGold, kBloomRed } from "../../bloomMaterialUITheme";
import { IAiUsageLimit } from "./aiChatConversation";
import { kChatBorder, kChatQuietText } from "./aiChatTheme";

// How much of the person's own AI plan is used, so that it does not run out as a surprise.
export const AiChatUsage: React.FunctionComponent<{
    usage: IAiUsageLimit[];
}> = (props) => {
    if (props.usage.length === 0) return null;
    return (
        <div
            data-testid="ai-chat-usage"
            css={css`
                display: flex;
                gap: 16px;
                padding: 0 16px 12px;
            `}
        >
            {props.usage.map((limit) => (
                <Limit key={limit.minutes} limit={limit} />
            ))}
        </div>
    );
};

const Limit: React.FunctionComponent<{ limit: IAiUsageLimit }> = (props) => {
    const { minutes, resetsAt } = props.limit;
    // What we know is from the AI's latest work, and the limit may have started over since then.
    const isOver = !!resetsAt && resetsAt < Date.now();
    const percent = isOver ? 0 : Math.round(props.limit.percentUsed);

    let color = kBloomBlue;
    if (percent >= 90) color = kBloomRed;
    else if (percent >= 75) color = kBloomGold;

    return (
        <div
            title={
                resetsAt && !isOver
                    ? `Starts over ${describeTime(resetsAt)}`
                    : undefined
            }
            css={css`
                flex: 1;
            `}
        >
            <LimitBar
                name={describePeriod(minutes)}
                amount={`${percent}% used`}
                percent={percent}
                color={color}
            />
        </div>
    );
};

// One limit, with a bar under its name and amount.
export const LimitBar: React.FunctionComponent<{
    name: string;
    amount: string;
    // How much of the bar is filled. It can be out of range.
    percent: number;
    color: string;
}> = (props) => (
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
            <span>{props.name}</span>
            <span>{props.amount}</span>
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
                    width: ${Math.min(100, Math.max(0, props.percent))}%;
                    height: 100%;
                    background: ${props.color};
                `}
            />
        </div>
    </div>
);

function describePeriod(minutes: number): string {
    const hours = Math.round(minutes / 60);
    if (hours === 7 * 24) return "Weekly limit";
    if (hours >= 48) return `${Math.round(hours / 24)}-day limit`;
    return `${hours}-hour limit`;
}

function describeTime(time: number): string {
    return new Date(time).toLocaleString(undefined, {
        weekday: "long",
        hour: "numeric",
        minute: "2-digit",
    });
}
