import { css } from "@emotion/react";
import * as React from "react";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import { getBloomLocalFileUrl } from "../../utils/bloomApi";
import { focusMessageBox } from "./AiChatComposer";
import { IAiChatChoice, sendToAi } from "./aiChatConversation";
import { AiChatLargeChoice, IPictureChoice } from "./AiChatLargePicture";
import { kChatBorder, kChatLink, kChatText } from "./aiChatTheme";

// The things that the person can choose from, as buttons. A click answers the AI as if the person had typed the name.
// They can choose another one later.
export const AiChatChoices: React.FunctionComponent<{
    choices: IAiChatChoice[];
    canChoose: boolean;
    // The time to choose has passed.
    isLocked: boolean;
    chosenName?: string;
}> = (props) => {
    // From the click until the person's message is in the conversation.
    const [clicked, setClicked] = React.useState<string>();
    if (clicked !== undefined && clicked === props.chosenName)
        setClicked(undefined);
    const chosenName = clicked ?? props.chosenName;
    const [enlarged, setEnlarged] = React.useState<IPictureChoice>();
    const pictures = props.choices.filter((c): c is IPictureChoice => !!c.path);
    const hasPictures = pictures.length > 0;

    const canChoose = (name: string) =>
        props.canChoose && clicked === undefined && name !== chosenName;
    const choose = async (name: string) => {
        setClicked(name);
        // The button that had the focus cannot keep it.
        focusMessageBox();
        // If Bloom did not take it, the chat says why, and the person can try again.
        if (!(await sendToAi(name, [], true))) setClicked(undefined);
    };

    let fadeOfOthers = 1;
    if (props.isLocked) fadeOfOthers = 0.35;
    else if (chosenName !== undefined) fadeOfOthers = 0.75;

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
            {props.choices.map((choice) => (
                <Choice
                    key={choice.name}
                    choice={choice}
                    isAmongPictures={hasPictures}
                    isChosen={
                        chosenName === undefined
                            ? undefined
                            : choice.name === chosenName
                    }
                    opacity={choice.name === chosenName ? 1 : fadeOfOthers}
                    disabled={!canChoose(choice.name)}
                    choose={() => choose(choice.name)}
                    enlarge={() => setEnlarged(choice as IPictureChoice)}
                />
            ))}
            {enlarged && (
                <AiChatLargeChoice
                    pictures={pictures}
                    // The choices are read anew from the message each time that it changes.
                    shown={pictures.find((p) => p.name === enlarged.name)!}
                    show={setEnlarged}
                    choose={
                        canChoose(enlarged.name)
                            ? () => {
                                  setEnlarged(undefined);
                                  choose(enlarged.name);
                              }
                            : undefined
                    }
                    close={() => setEnlarged(undefined)}
                />
            )}
        </div>
    );
};

const Choice: React.FunctionComponent<{
    choice: IAiChatChoice;
    isAmongPictures: boolean;
    // Undefined while none is chosen.
    isChosen?: boolean;
    opacity: number;
    disabled: boolean;
    choose: () => void;
    // Only for a picture.
    enlarge: () => void;
}> = (props) => {
    const { name, path } = props.choice;
    const [pictureFailed, setPictureFailed] = React.useState(false);
    return (
        <div
            css={css`
                position: relative;
                display: grid;
                min-width: 0;
            `}
        >
            <button
                type="button"
                aria-label={name}
                aria-pressed={props.isChosen}
                data-testid="ai-chat-choice"
                disabled={props.disabled}
                onClick={props.choose}
                css={css`
                    box-sizing: border-box;
                    min-width: 0;
                    padding: ${path ? 0 : "6px 14px"};
                    border: 2px solid
                        ${props.isChosen ? kChatLink : kChatBorder};
                    border-radius: ${props.isAmongPictures ? 8 : 16}px;
                    overflow: hidden;
                    overflow-wrap: anywhere;
                    background: transparent;
                    color: ${kChatText};
                    font: inherit;
                    text-align: ${props.isAmongPictures ? "center" : "left"};
                    opacity: ${props.opacity};
                    &:enabled {
                        cursor: pointer;
                    }
                    &:enabled:hover {
                        border-color: ${kChatLink};
                        opacity: 1;
                    }
                    &:focus-visible {
                        outline: 2px solid ${kChatLink};
                        outline-offset: 2px;
                    }
                `}
            >
                {path ? (
                    <PictureOrName
                        path={path}
                        name={name}
                        onFailed={() => setPictureFailed(true)}
                    />
                ) : (
                    name
                )}
            </button>
            {path && !pictureFailed && (
                <button
                    type="button"
                    aria-label={`See ${name} large`}
                    data-testid="ai-chat-enlarge-choice"
                    onClick={props.enlarge}
                    css={css`
                        position: absolute;
                        right: 6px;
                        bottom: 6px;
                        display: flex;
                        padding: 3px;
                        border: 1px solid white;
                        border-radius: 50%;
                        // It must show on a picture of any color.
                        background: #3c4043;
                        color: white;
                        cursor: zoom-in;
                        svg {
                            font-size: 18px;
                        }
                        &:hover {
                            background: black;
                        }
                        &:focus-visible {
                            outline: 2px solid ${kChatLink};
                            outline-offset: 2px;
                        }
                    `}
                >
                    <ZoomInIcon />
                </button>
            )}
        </div>
    );
};

// A picture that the person can choose or has chosen, or its name if the picture cannot be shown.
export const PictureOrName: React.FunctionComponent<{
    path: string;
    name: string;
    onFailed?: () => void;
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
            onError={() => {
                setFailed(true);
                props.onFailed?.();
            }}
            css={css`
                display: block;
                width: 100%;
            `}
        />
    );
};
