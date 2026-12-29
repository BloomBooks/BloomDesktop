import { css } from "@emotion/react";
import * as React from "react";
import { Button, Typography } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import { ConfigrGroup, ConfigrStatic } from "@sillsdev/config-r";
import { kBloomRed } from "../../bloomMaterialUITheme";
import { useL10n } from "../../react_components/l10nHooks";
import {
    IOnlineService,
    IServiceKeyCheck,
    ServiceKeyForm,
} from "../../react_components/onlineServices/ServiceKeyForm";
import { get, postString } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { ISettingsPageContext } from "./settingsPage";

const kConnectedColor = "#2c7a3f";

// What the row of a service that Bloom has a key for shows: that it is connected and what is left, or that the
// service refuses the key.
const ConnectedStatus: React.FunctionComponent<{
    service: IOnlineService;
    // Undefined until the service has answered.
    check?: IServiceKeyCheck;
}> = (props) => {
    const connectedLabel = useL10n("Connected", "OnlineServices.Connected");
    const creditLeft = useL10n(
        props.service.creditLeft,
        `OnlineServices.${props.service.id}.CreditLeft`,
        undefined,
        props.check?.amountLeft ?? "",
    );
    if (props.check?.problem === "wrongKey") return null;
    return (
        <div
            css={css`
                color: ${kConnectedColor};
                font-size: 13px;
                white-space: nowrap;
                text-align: end;
            `}
        >
            <div
                css={css`
                    display: flex;
                    align-items: center;
                    justify-content: flex-end;
                    gap: 4px;
                `}
            >
                <CheckIcon fontSize="inherit" />
                {connectedLabel}
            </div>
            {props.check?.amountLeft && <div>{creditLeft}</div>}
        </div>
    );
};

// One service. A key is saved or removed at once, and does not wait for the dialog's OK.
const ServiceRow: React.FunctionComponent<{
    service: IOnlineService;
    // Whether to show the form for a key. If there is a key already, a new one takes its place.
    isAsking: boolean;
    setIsAsking: (isAsking: boolean) => void;
    // Gets what the service said about a key that it accepted, or nothing if the person has removed the key.
    onKeyChange: (check?: IServiceKeyCheck) => void;
}> = (props) => {
    const { id, name, logo, isConnected } = props.service;
    const [check, setCheck] = React.useState<IServiceKeyCheck>();

    const purpose = useL10n(
        props.service.purpose,
        `OnlineServices.${id}.Purpose`,
    );
    const connectLabel = useL10n("Connect…", "OnlineServices.Connect");
    const removeLabel = useL10n("Remove", "OnlineServices.Remove");
    const refusedMessage = useL10n(
        "{0} does not accept your key anymore. Remove it, and connect again with a new one.",
        "OnlineServices.StoredKeyRefused",
        undefined,
        name,
    );

    // The service can take a while to answer, so the row shows before that.
    useMountEffect(() => {
        if (isConnected)
            get(`serviceKeys/check?service=${id}`, (result) =>
                // The person can have connected with another key meanwhile.
                setCheck((newer) => newer ?? result.data),
            );
    });

    return (
        <div
            data-testid={`online-service-${id}`}
            css={css`
                padding: 12px 16px;

                & + & {
                    border-top: 1px solid #e0e0e0;
                }
            `}
        >
            <div
                css={css`
                    display: flex;
                    align-items: center;
                    gap: 12px;
                `}
            >
                <img
                    src={logo}
                    alt=""
                    css={css`
                        // Its top is level with the top of the letters of the name.
                        align-self: flex-start;
                        margin-top: 4px;
                        width: 24px;
                        height: auto;
                        flex-shrink: 0;
                    `}
                />
                <div
                    css={css`
                        flex: 1;
                    `}
                >
                    <Typography variant="h4">{name}</Typography>
                    <Typography variant="caption" component="div">
                        {purpose}
                    </Typography>
                    {isConnected && check?.problem === "wrongKey" && (
                        <Typography
                            variant="caption"
                            component="div"
                            role="alert"
                            css={css`
                                color: ${kBloomRed};
                            `}
                        >
                            {refusedMessage}
                        </Typography>
                    )}
                </div>
                {isConnected && (
                    <>
                        <ConnectedStatus
                            service={props.service}
                            check={check}
                        />
                        <Button
                            onClick={() =>
                                postString("serviceKeys/disconnect", id).then(
                                    (result) => {
                                        // Otherwise Bloom failed, which it has told the person.
                                        if (result) props.onKeyChange();
                                    },
                                )
                            }
                        >
                            {removeLabel}
                        </Button>
                    </>
                )}
                {!isConnected && !props.isAsking && (
                    <Button
                        variant="outlined"
                        onClick={() => props.setIsAsking(true)}
                        css={css`
                            flex-shrink: 0;
                        `}
                    >
                        {connectLabel}
                    </Button>
                )}
            </div>
            {props.isAsking && (
                <div
                    css={css`
                        margin-top: 10px;
                        // Under the name, past the logo.
                        margin-inline-start: 36px;
                        font-size: 13px;
                    `}
                >
                    <ServiceKeyForm
                        service={props.service}
                        onConnected={(newCheck) => {
                            setCheck(newCheck);
                            props.setIsAsking(false);
                            props.onKeyChange(newCheck);
                        }}
                        onCancel={() => props.setIsAsking(false)}
                    />
                </div>
            )}
        </div>
    );
};

/**
 * The part of the Advanced page where a person connects Bloom to services with keys of their own. The keys belong to the
 * Windows user and not to the collection, so this has nothing to do with the values of the dialog.
 */
export function useOnlineServicesGroup(
    context: Pick<ISettingsPageContext, "serviceToConnect" | "noteKeyChange">,
): React.ReactElement {
    const title = useL10n("Online services", "OnlineServices.Title");
    const description = useL10n(
        "Bloom can use your own accounts with these services. To connect one, you give Bloom a key, which is like a password that the service makes for you. Bloom keeps your keys on this computer, for you only. They are not part of the collection.",
        "OnlineServices.Description",
    );
    // Here, and not in the rows, because Config-R mounts only the page that shows, but its search needs the names.
    const [services, setServices] = React.useState<IOnlineService[]>([]);
    useMountEffect(() =>
        get("serviceKeys/services", (result) => setServices(result.data)),
    );
    // The id of the service whose form shows.
    const [askingFor, setAskingFor] = React.useState(context.serviceToConnect);
    return (
        <ConfigrGroup
            label={title}
            description={description}
            searchTerms={services.map((service) => service.name).join(" ")}
        >
            <ConfigrStatic>
                {services.map((service) => (
                    <ServiceRow
                        key={service.id}
                        service={service}
                        isAsking={askingFor === service.id}
                        setIsAsking={(isAsking) =>
                            setAskingFor(isAsking ? service.id : undefined)
                        }
                        onKeyChange={(check) => {
                            context.noteKeyChange(service.id, check);
                            setServices((old) =>
                                old.map((s) =>
                                    s.id === service.id
                                        ? { ...s, isConnected: !!check }
                                        : s,
                                ),
                            );
                        }}
                    />
                ))}
            </ConfigrStatic>
        </ConfigrGroup>
    );
}
