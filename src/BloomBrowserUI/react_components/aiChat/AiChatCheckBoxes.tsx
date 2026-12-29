import { css } from "@emotion/react";
import * as React from "react";
import { Button, Checkbox } from "@mui/material";
import { focusMessageBox } from "./AiChatComposer";
import {
    describeChecked,
    IAiChatCheckBox,
    readChecked,
    sendToAi,
} from "./aiChatConversation";
import { kChatBorder, kChatLink } from "./aiChatTheme";
import { AiChatWords } from "./AiChatWords";

// Things of which the person can check several, and a button that tells the AI which ones. They can answer only once.
export const AiChatCheckBoxes: React.FunctionComponent<{
    items: IAiChatCheckBox[];
    canSend: boolean;
    // The time to answer has passed.
    isLocked: boolean;
    // What the person said next, once they have.
    reply?: string;
}> = (props) => {
    const [checkedNow, setCheckedNow] = React.useState<string[]>([]);
    // From the click on the button until the person's message is in the conversation, which locks this.
    const [isSending, setIsSending] = React.useState(false);
    const isLocked = props.isLocked || isSending;
    const checked = props.isLocked
        ? readChecked(props.items, props.reply)
        : checkedNow;

    const toggle = (name: string) =>
        setCheckedNow(
            checked.includes(name)
                ? checked.filter((n) => n !== name)
                : [...checked, name],
        );
    const send = async () => {
        setIsSending(true);
        // The button that had the focus is gone.
        focusMessageBox();
        const names = props.items
            .map((item) => item.name)
            .filter((name) => checked.includes(name));
        // If Bloom did not take it, the chat says why, and the person can try again.
        if (!(await sendToAi(describeChecked(names), [], true)))
            setIsSending(false);
    };

    return (
        <div
            role="group"
            aria-label="Check the ones you want"
            data-testid="ai-chat-check-boxes"
            css={css`
                align-self: stretch;
                display: flex;
                flex-direction: column;
                gap: 12px;
                padding: 12px;
                border: 1px solid ${kChatBorder};
                border-radius: 12px;
            `}
        >
            {props.items.map((item) => (
                <CheckBox
                    key={item.name}
                    item={item}
                    isChecked={checked.includes(item.name)}
                    isLocked={isLocked}
                    toggle={() => toggle(item.name)}
                />
            ))}
            {!isLocked && (
                <Button
                    variant="contained"
                    data-testid="ai-chat-do-it"
                    disabled={!props.canSend || checked.length === 0}
                    onClick={send}
                    css={css`
                        align-self: flex-start;
                    `}
                >
                    Do it
                </Button>
            )}
        </div>
    );
};

const CheckBox: React.FunctionComponent<{
    item: IAiChatCheckBox;
    isChecked: boolean;
    isLocked: boolean;
    toggle: () => void;
}> = (props) => (
    <label
        css={css`
            display: flex;
            align-items: flex-start;
            gap: 8px;
            cursor: ${props.isLocked ? "default" : "pointer"};
            opacity: ${props.isLocked && !props.isChecked ? 0.6 : 1};
        `}
    >
        <Checkbox
            checked={props.isChecked}
            disabled={props.isLocked}
            onChange={props.toggle}
            disableRipple
            inputProps={{
                "aria-label": props.item.name,
                "aria-description": props.item.explanation || undefined,
            }}
            css={css`
                // As high as the first line of the words, to be level with it.
                height: 1lh;
                padding: 0;
                // The icon has empty space around the box, which would indent it from the button.
                margin-left: -2.5px;
                border-radius: 3px;
                svg {
                    font-size: 20px;
                }
                &.Mui-checked.Mui-disabled {
                    color: ${kChatLink};
                }
                &.Mui-focusVisible {
                    outline: 2px solid ${kChatLink};
                    outline-offset: 1px;
                }
            `}
        />
        <div
            css={css`
                min-width: 0;
                overflow-wrap: anywhere;
            `}
        >
            <AiChatWords text={props.item.text} />
        </div>
    </label>
);
