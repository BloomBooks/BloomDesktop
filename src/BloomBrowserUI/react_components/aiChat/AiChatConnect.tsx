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
    kEnglishIsInXlf,
} from "../onlineServices/ServiceKeyForm";
import { useConnectService } from "../onlineServices/useConnectService";
import { focusMessageBox } from "./AiChatComposer";
import { sendToAi } from "./aiChatConversation";
import { Quiet } from "./aiChatParts";
import { kChatQuietText } from "./aiChatTheme";

/**
 * A button that leads to the settings, where the person connects Bloom to an online service, such as OpenRouter, because the
 * AI needs it for what they asked. The key never gets into the chat. The AI only learns that they have connected.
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
    return service ? (
        <ConnectService
            service={service}
            isLatestAnswer={props.isLatestAnswer}
            aiIsWaiting={props.aiIsWaiting}
        />
    ) : null;
};

const ConnectService: React.FunctionComponent<{
    service: IOnlineService;
    isLatestAnswer: boolean;
    aiIsWaiting: boolean;
}> = (props) => {
    const service = props.service;
    // What the person did in the settings while this shows: what the service said when they connected it, or null if they
    // removed the key.
    const [check, setCheck] = React.useState<IServiceKeyCheck | null>();
    const [hasToldAi, setHasToldAi] = React.useState(false);
    const tellAi = async () => {
        setHasToldAi(true);
        // The button that had the focus is gone.
        focusMessageBox();
        setHasToldAi(
            await sendToAi(`I have connected ${service.name}.`, [], true),
        );
    };
    const openSettings = useConnectService(
        service.id,
        (newCheck, openedHere) => {
            setCheck(newCheck ?? null);
            if (newCheck && openedHere) tellAi();
        },
    );
    const purpose = useL10n(
        kEnglishIsInXlf,
        `OnlineServices.${service.id}.Purpose`,
    );

    const isConnected =
        check === undefined ? service.isConnected : check !== null;
    if (!props.isLatestAnswer)
        return (
            <Quiet>
                {isConnected
                    ? `${service.name} is connected.`
                    : `A button to connect ${service.name} was here.`}
            </Quiet>
        );
    return (
        <div
            role="group"
            aria-label={`Connect ${service.name}`}
            data-testid="ai-chat-connect"
            css={css`
                align-self: stretch;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 8px;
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
                <div>{purpose}</div>
            )}
            {!(isConnected && hasToldAi) && (
                <Button
                    variant="outlined"
                    disabled={!props.aiIsWaiting}
                    onClick={isConnected ? tellAi : openSettings}
                >
                    {isConnected ? "Go on" : `Connect ${service.name}…`}
                </Button>
            )}
        </div>
    );
};

const Connected: React.FunctionComponent<{
    service: IOnlineService;
    // Undefined if the person connected it earlier.
    check?: IServiceKeyCheck;
}> = (props) => {
    const connectedLabel = useL10n("Connected", "OnlineServices.Connected");
    const creditLeft = useL10n(
        kEnglishIsInXlf,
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
            `}
        >
            <CheckIcon fontSize="small" />
            {connectedLabel}
            {props.check?.amountLeft && ` · ${creditLeft}`}
        </div>
    );
};
