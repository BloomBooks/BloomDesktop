import { css } from "@emotion/react";
import * as React from "react";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { kBloomGold, kPanelBackground } from "../../bloomMaterialUITheme";
import {
    IAiHow,
    IAiMadePictures,
    IAiStep,
    IAiTotals,
} from "./aiChatConversation";
import { kThinkingNames } from "./AiChatModelChooser";
import { kChatBorder, kChatLink, kChatQuietText } from "./aiChatTheme";
import { formatMoney } from "./OpenRouterCredit";

// At the bottom of what the AI said: a button that shows how the AI did the work up to the next thing that it said, and
// with the last one what the whole answer took. It says only what happened, and never what did not. The button is in sight
// while the mouse is in the element around this, which must have a position. Shows nothing if there is nothing to tell.
export const AiChatHow: React.FunctionComponent<{ how?: IAiHow | null }> = (
    props,
) => {
    const [isOpen, setIsOpen] = React.useState(false);
    const how = props.how;
    if (!how || (!how.totals && !how.steps.length && !how.madePictures.length))
        return null;
    return (
        <>
            {isOpen && <Details how={how} />}
            <button
                type="button"
                aria-expanded={isOpen}
                aria-label={isOpen ? undefined : "Show how this was done"}
                data-testid="ai-chat-how"
                onClick={() => setIsOpen(!isOpen)}
                css={css`
                    // On the lower edge of the bubble, so that it takes no room and covers no words.
                    position: absolute;
                    right: 14px;
                    bottom: -11px;
                    z-index: 1;
                    display: flex;
                    align-items: center;
                    padding: ${isOpen ? "0 4px 0 9px" : "0 4px"};
                    border: 1px solid ${kChatBorder};
                    border-radius: 10px;
                    background: ${kPanelBackground};
                    color: ${kChatLink};
                    font: inherit;
                    font-size: 12px;
                    cursor: pointer;
                    opacity: ${isOpen ? 1 : 0};
                    transition: opacity 0.12s;
                    *:hover > &,
                    &:focus-visible {
                        opacity: 1;
                    }
                    svg {
                        font-size: 16px;
                        transform: rotate(${isOpen ? 180 : 0}deg);
                    }
                `}
            >
                {isOpen && "Hide"}
                <ExpandMoreIcon />
            </button>
        </>
    );
};

const Details: React.FunctionComponent<{ how: IAiHow }> = (props) => {
    const { totals, seconds, steps, madePictures } = props.how;
    const skills = unique(steps.flatMap((step) => step.skills));
    const programs = unique(steps.map((step) => step.pictureProgram));
    const sentences = [
        skills.length > 0 && `Read about ${joinWithAnd(skills)}.`,
        programs.length > 0 && `Used ${joinWithAnd(programs)}.`,
        ...madePictures.map(describeMadePictures),
    ].filter((sentence) => sentence);
    return (
        <div
            data-testid="ai-chat-how-details"
            css={css`
                display: flex;
                flex-direction: column;
                gap: 5px;
                margin-top: 8px;
                padding-top: 8px;
                border-top: 1px solid ${kChatBorder};
                font-size: 12px;
            `}
        >
            {totals && <Totals totals={totals} />}
            {/* The totals have the time already. */}
            {(sentences.length > 0 || !totals) && (
                <div>
                    {!totals && typeof seconds === "number" && (
                        <b>{capitalize(describeTime(seconds))}. </b>
                    )}
                    {sentences.join(" ")}
                </div>
            )}
            {steps.length > 0 && (
                <div>
                    {steps.map((step, index) => (
                        <Step key={index} step={step} />
                    ))}
                </div>
            )}
        </div>
    );
};

const Totals: React.FunctionComponent<{ totals: IAiTotals }> = (props) => {
    const { seconds, ai, model, thinking, tokensIn, tokensOut, spent } =
        props.totals;
    const thinkingName = thinking && kThinkingNames[thinking];
    const rows = [
        ["Whole job", capitalize(describeTime(seconds))],
        [
            "AI",
            [
                ai,
                model,
                thinkingName && `${thinkingName.toLowerCase()} thinking`,
            ]
                .filter((part) => part)
                .join(", "),
        ],
        [
            "Tokens",
            tokensIn || tokensOut
                ? `${formatCount(tokensIn)} new in, ${formatCount(tokensOut)} out`
                : "",
        ],
        ["Money", spent > 0 ? `${describeCost(spent)} for pictures` : ""],
    ];
    return (
        <dl
            css={css`
                display: grid;
                grid-template-columns: auto 1fr;
                gap: 2px 12px;
                margin: 0;
                dt {
                    color: ${kChatQuietText};
                }
                dd {
                    margin: 0;
                }
            `}
        >
            {rows
                .filter(([, value]) => value)
                .map(([name, value]) => (
                    <React.Fragment key={name}>
                        <dt>{name}</dt>
                        <dd>{value}</dd>
                    </React.Fragment>
                ))}
        </dl>
    );
};

// One use of a tool. A click on it shows the exact command, if we know it.
const Step: React.FunctionComponent<{ step: IAiStep }> = (props) => {
    const [isOpen, setIsOpen] = React.useState(false);
    const { label, command, seconds, pictureProgram } = props.step;
    return (
        <>
            <button
                type="button"
                aria-expanded={command ? isOpen : undefined}
                disabled={!command}
                title={
                    command && !isOpen ? "Show the exact command" : undefined
                }
                data-testid="ai-chat-how-step"
                onClick={() => setIsOpen(!isOpen)}
                css={css`
                    display: flex;
                    width: 100%;
                    padding: 2px 0;
                    border: none;
                    background: none;
                    color: inherit;
                    font: inherit;
                    text-align: left;
                    &:enabled {
                        cursor: pointer;
                    }
                    &:enabled:hover {
                        color: ${kChatLink};
                    }
                `}
            >
                <span
                    css={css`
                        flex: 0 0 44px;
                        color: ${kChatQuietText};
                    `}
                >
                    {typeof seconds === "number" && describeShortTime(seconds)}
                </span>
                <span>
                    {label}
                    {pictureProgram && (
                        <span
                            css={css`
                                color: ${kBloomGold};
                            `}
                        >
                            {" "}
                            {pictureProgram}
                        </span>
                    )}
                </span>
            </button>
            {isOpen && (
                <pre
                    data-testid="ai-chat-how-command"
                    css={css`
                        max-height: 200px;
                        overflow-y: auto;
                        scrollbar-width: thin;
                        margin: 2px 0 6px 44px;
                        padding: 6px 8px;
                        border-radius: 6px;
                        background: #2e2e2e;
                        font-size: 11px;
                        white-space: pre-wrap;
                    `}
                >
                    {command}
                </pre>
            )}
        </>
    );
};

function unique(items: (string | null | undefined)[]): string[] {
    return Array.from(new Set(items.filter((item): item is string => !!item)));
}

function joinWithAnd(items: string[]): string {
    const last = items[items.length - 1];
    return items.length < 2
        ? last
        : `${items.slice(0, -1).join(", ")} and ${last}`;
}

function capitalize(text: string): string {
    return text[0].toUpperCase() + text.substring(1);
}

function formatCount(count?: number | null): string {
    return (count ?? 0).toLocaleString();
}

function describeCost(dollars: number): string {
    return dollars < 0.01 ? "less than US$0.01" : formatMoney(dollars);
}

function describeMadePictures(pictures: IAiMadePictures): string {
    const details = [
        pictures.model,
        pictures.cost > 0 && describeCost(pictures.cost),
    ].filter((part) => part);
    return `Pictures made with the AI Image Editor${details.length > 0 ? ` (${details.join(", ")})` : ""}.`;
}

function splitTime(seconds: number): { minutes: number; rest: number } {
    const whole = Math.round(seconds);
    return { minutes: Math.floor(whole / 60), rest: whole % 60 };
}

// Such as "1 minute 5 seconds".
function describeTime(seconds: number): string {
    if (seconds < 1) return "less than a second";
    const { minutes, rest } = splitTime(seconds);
    const count = (n: number, unit: string) =>
        n > 0 && `${n} ${unit}${n === 1 ? "" : "s"}`;
    return [count(minutes, "minute"), count(rest, "second")]
        .filter((part) => part)
        .join(" ");
}

// Such as "5 s" or "1:05", for a narrow column.
function describeShortTime(seconds: number): string {
    if (seconds < 1) return "< 1 s";
    const { minutes, rest } = splitTime(seconds);
    return minutes > 0
        ? `${minutes}:${String(rest).padStart(2, "0")}`
        : `${rest} s`;
}
