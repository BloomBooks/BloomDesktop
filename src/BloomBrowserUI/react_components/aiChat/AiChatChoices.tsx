import { css } from "@emotion/react";
import * as React from "react";
import { getBloomLocalFileUrl } from "../../utils/bloomApi";
import { focusMessageBox } from "./AiChatComposer";
import { IAiChatChoice, sendToAi } from "./aiChatConversation";
import { kChatBorder, kChatLink, kChatText } from "./aiChatTheme";

// The things that the person can choose from, as buttons. A click answers the AI as if the person had typed the name.
export const AiChatChoices: React.FunctionComponent<{
    choices: IAiChatChoice[];
    canChoose: boolean;
    // The person has answered, or the AI went on without an answer.
    isOver: boolean;
    chosenName?: string;
}> = (props) => {
    // From the click until the person's message is in the conversation.
    const [clicked, setClicked] = React.useState<string>();
    const chosenName = props.chosenName ?? clicked;
    const isOver = props.isOver || clicked !== undefined;
    const hasPictures = props.choices.some((c) => c.path);

    const choose = async (name: string) => {
        setClicked(name);
        // The button that had the focus cannot keep it.
        focusMessageBox();
        // If Bloom did not take it, the chat says why, and the person can try again.
        if (!(await sendToAi(name, [], true))) setClicked(undefined);
    };

    return (
        <div
            role="group"
            aria-label="Choices"
            data-testid="ai-chat-choices"
            css={css`
                display: grid;
                gap: 8px;
                max-width: 100%;
                ${hasPictures &&
                `align-self: stretch; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start;`}
            `}
        >
            {props.choices.map((choice) => {
                const isChosen = choice.name === chosenName;
                return (
                    <button
                        key={choice.name}
                        type="button"
                        aria-label={choice.name}
                        aria-pressed={isOver ? isChosen : undefined}
                        disabled={isOver || !props.canChoose}
                        onClick={() => choose(choice.name)}
                        css={css`
                            box-sizing: border-box;
                            min-width: 0;
                            padding: ${choice.path ? 0 : "6px 14px"};
                            border: 2px solid
                                ${isChosen ? kChatLink : kChatBorder};
                            border-radius: ${hasPictures ? 8 : 16}px;
                            overflow: hidden;
                            overflow-wrap: anywhere;
                            background: transparent;
                            color: ${kChatText};
                            font: inherit;
                            text-align: ${hasPictures ? "center" : "left"};
                            opacity: ${isOver && !isChosen ? 0.35 : 1};
                            &:enabled {
                                cursor: pointer;
                            }
                            &:enabled:hover {
                                border-color: ${kChatLink};
                            }
                            &:focus-visible {
                                outline: 2px solid ${kChatLink};
                                outline-offset: 2px;
                            }
                        `}
                    >
                        {choice.path ? (
                            <PictureOrName
                                path={choice.path}
                                name={choice.name}
                            />
                        ) : (
                            choice.name
                        )}
                    </button>
                );
            })}
        </div>
    );
};

// A picture that the person can choose or has chosen, or its name if the picture cannot be shown.
export const PictureOrName: React.FunctionComponent<{
    path: string;
    name: string;
}> = (props) => {
    const [failed, setFailed] = React.useState(false);
    if (failed)
        return (
            <div
                css={css`
                    padding: 6px;
                `}
            >
                {props.name}
            </div>
        );
    return (
        <img
            src={getBloomLocalFileUrl(props.path)}
            alt={props.name}
            onError={() => setFailed(true)}
            css={css`
                display: block;
                width: 100%;
            `}
        />
    );
};
