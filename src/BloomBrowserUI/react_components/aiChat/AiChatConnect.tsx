import { css } from "@emotion/react";
import * as React from "react";
import CheckIcon from "@mui/icons-material/Check";
import { Button } from "@mui/material";
import { get } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { useL10n } from "../l10nHooks";
import {
    IOnlineService,
    IServiceKeyCheck,
    ServiceKeyForm,
} from "../onlineServices/ServiceKeyForm";
import { focusMessageBox } from "./AiChatComposer";
import { sendToAi } from "./aiChatConversation";
import { Quiet } from "./aiChatParts";
import { kChatBorder, kChatQuietText } from "./aiChatTheme";

/**
 * A box in which the person connects Bloom to an online service, such as OpenRouter, because the AI needs it for what they
 * asked. The key goes to Bloom, and never into the chat. The AI only learns that they have connected.
 */
export const AiChatConnect: React.FunctionComponent<{
    // The id that the AI wrote. Nothing shows if this Bloom does not offer such a service.
    serviceId: string;
    // The AI has said nothing after this. Otherwise it is only a line that tells what was here.
    isLatestAnswer: boolean;
    // The AI is neither working nor gone.
    aiIsWaiting: boolean;
}> = (props) => {
    const [service, setService] = React.useState<IOnlineService>();
    useMountEffect(() =>
        get("serviceKeys/services", (result) =>
            setService(
                (result.data as IOnlineService[]).find(
                    (s) => s.id.toLowerCase() === props.serviceId.toLowerCase(),
                ),
            ),
        ),
    );
    // What the service said when the person connected here.
    const [check, setCheck] = React.useState<IServiceKeyCheck>();
    if (!service) return null;

    const isConnected = service.isConnected || !!check;
    if (!props.isLatestAnswer)
        return (
            <Quiet>
                {isConnected
                    ? `${service.name} is connected.`
                    : `A box to connect ${service.name} was here.`}
            </Quiet>
        );
    return (
        <div
            role="group"
            aria-label={`Connect ${service.name}`}
            data-testid="ai-chat-connect"
            css={css`
                align-self: stretch;
                padding: 12px;
                border: 1px solid ${kChatQuietText};
                border-radius: 12px;
                overflow-wrap: anywhere;
            `}
        >
            <div
                css={css`
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    font-weight: 600;
                `}
            >
                <img
                    src={service.logo}
                    alt=""
                    css={css`
                        width: 20px;
                        height: 20px;
                        padding: 4px;
                        border-radius: 6px;
                        // The logos are made for a light background.
                        background: white;
                    `}
                />
                {service.name}
            </div>
            {isConnected ? (
                <Connected service={service} check={check} />
            ) : (
                <NotConnected
                    service={service}
                    disabled={!props.aiIsWaiting}
                    onConnected={(newCheck) => {
                        setCheck(newCheck);
                        // The box that had the focus is gone.
                        focusMessageBox();
                        sendToAi(`I have connected ${service.name}.`, [], true);
                    }}
                />
            )}
        </div>
    );
};

const Connected: React.FunctionComponent<{
    service: IOnlineService;
    // Undefined if the person did not connect just now.
    check?: IServiceKeyCheck;
}> = (props) => {
    const connectedLabel = useL10n("Connected", "OnlineServices.Connected");
    const creditLeft = useL10n(
        props.service.creditLeft,
        `OnlineServices.${props.service.id}.CreditLeft`,
        undefined,
        props.check?.amountLeft ?? "",
    );
    return (
        <div
            role="status"
            css={css`
                display: flex;
                align-items: center;
                gap: 6px;
                margin-top: 8px;
            `}
        >
            <CheckIcon fontSize="small" />
            {connectedLabel}
            {props.check?.amountLeft && ` · ${creditLeft}`}
        </div>
    );
};

const NotConnected: React.FunctionComponent<{
    service: IOnlineService;
    disabled: boolean;
    onConnected: (check: IServiceKeyCheck) => void;
}> = (props) => {
    const { id, name } = props.service;
    const [form, setForm] = React.useState<
        "openedByItself" | "closed" | "openedByPerson"
    >("openedByItself");
    const purpose = useL10n(
        props.service.purpose,
        `OnlineServices.${id}.Purpose`,
    );
    return (
        // It disables all the boxes and buttons in it, and the person does not lose what they have pasted.
        <fieldset
            disabled={props.disabled}
            css={css`
                min-width: 0;
                margin: 8px 0 0;
                padding: 0;
                border: none;
                opacity: ${props.disabled ? 0.5 : 1};
                // MUI's own is hard to see here.
                .MuiOutlinedInput-root:not(.Mui-focused, .Mui-error)
                    .MuiOutlinedInput-notchedOutline {
                    border-color: ${kChatQuietText};
                }
            `}
        >
            {form === "closed" ? (
                <Button
                    variant="outlined"
                    // The person has just clicked Cancel, which is gone.
                    autoFocus
                    onClick={() => setForm("openedByPerson")}
                >
                    Connect {name}…
                </Button>
            ) : (
                <>
                    <div>{purpose}</div>
                    <div
                        css={css`
                            margin: 8px 0;
                            padding-bottom: 8px;
                            border-bottom: 1px solid ${kChatBorder};
                            color: ${kChatQuietText};
                        `}
                    >
                        To connect, you give Bloom a key. It is like a password
                        that {name} makes for you. Bloom keeps it on this
                        computer, and it does not go into this chat.
                    </div>
                    <ServiceKeyForm
                        service={props.service}
                        openedByItself={form === "openedByItself"}
                        onConnected={props.onConnected}
                        onCancel={() => setForm("closed")}
                    />
                </>
            )}
        </fieldset>
    );
};
