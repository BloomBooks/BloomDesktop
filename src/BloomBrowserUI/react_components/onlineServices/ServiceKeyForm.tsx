import { css } from "@emotion/react";
import * as React from "react";
import { Button, Link, TextField } from "@mui/material";
import { postJson, postString } from "../../utils/bloomApi";
import { splitAtLinkText } from "../../utils/textUtils";
import { useL10n } from "../l10nHooks";

/** What a service said about a key: ServiceKeyCheck in C#. */
export interface IServiceKeyCheck {
    problem: "wrongKey" | "unreachable" | null;
    // What is left to use, if the service tells: the {0} of IOnlineService.creditLeft.
    amountLeft: string | null;
}

/** A service that Bloom uses with a key of the person's own: OnlineService in C#, which has the list of them. */
export interface IOnlineService {
    id: string;
    name: string;
    logo: string;
    // The texts are in English. Their ids in the XLF are made from the service's id.
    purpose: string;
    creditLeft: string;
    steps: { text: string; url: string }[];
    isConnected: boolean;
}

const Step: React.FunctionComponent<{
    english: string;
    l10nKey: string;
    url: string;
    onOpened: () => void;
}> = (props) => {
    const { beforeLink, linkText, afterLink } = splitAtLinkText(
        useL10n(props.english, props.l10nKey),
    );
    return (
        <li>
            {beforeLink}
            <Link
                href={props.url}
                onClick={(e) => {
                    // Bloom opens it in the person's browser.
                    e.preventDefault();
                    postString("link", props.url);
                    props.onOpened();
                }}
            >
                {linkText}
            </Link>
            {afterLink}
        </li>
    );
};

/**
 * Tells how to get a key for a service, and asks for it. If the service accepts the key, Bloom keeps it. It takes its
 * colors from what is around it, so that it can be anywhere in Bloom.
 */
export const ServiceKeyForm: React.FunctionComponent<{
    service: IOnlineService;
    // The person did not ask for the form, and may be typing elsewhere. So it does not take the focus, or scroll to itself.
    openedByItself?: boolean;
    onConnected: (check: IServiceKeyCheck) => void;
    onCancel: () => void;
}> = (props) => {
    const { id, name, steps } = props.service;
    const [key, setKey] = React.useState("");
    const [isChecking, setIsChecking] = React.useState(false);
    const [problem, setProblem] =
        React.useState<IServiceKeyCheck["problem"]>(null);

    const pasteStep = useL10n(
        "Copy the new key, and paste it here:",
        "OnlineServices.PasteStep",
    );
    const keyLabel = useL10n(
        "Key for {0}",
        "OnlineServices.KeyLabel",
        undefined,
        name,
    );
    const connectLabel = useL10n("Connect", "OnlineServices.ConnectWithKey");
    const checkingLabel = useL10n("Checking…", "OnlineServices.Checking");
    const cancelLabel = useL10n("Cancel", "Common.Cancel");
    const wrongKeyMessage = useL10n(
        "{0} does not accept this key. Check that you copied all of it.",
        "OnlineServices.WrongKey",
        undefined,
        name,
    );
    const unreachableMessage = useL10n(
        "Bloom could not reach {0}. Check your internet connection, and try again.",
        "OnlineServices.Unreachable",
        undefined,
        name,
    );
    let problemMessage = "";
    if (problem === "wrongKey") problemMessage = wrongKeyMessage;
    else if (problem === "unreachable") problemMessage = unreachableMessage;

    // This effect scrolls the page, which React cannot do by rendering: the form can open below the part that shows, and
    // so can a message that appears under the box.
    const formRef = React.useRef<HTMLDivElement>(null);
    const mayScroll = !props.openedByItself || !!problem;
    React.useEffect(() => {
        if (mayScroll) formRef.current!.scrollIntoView({ block: "nearest" });
    }, [mayScroll, problem]);

    const keyBoxRef = React.useRef<HTMLInputElement>(null);
    const canConnect = !isChecking && !!key.trim();
    const connect = async () => {
        setIsChecking(true);
        setProblem(null);
        // Undefined if Bloom failed, which it has told the person.
        const result = await postJson("serviceKeys/connect", {
            service: id,
            key,
        });
        // The person has gone elsewhere, perhaps to another chat, whose AI did not ask for this.
        if (!formRef.current) return;
        setIsChecking(false);
        if (!result) return;
        const check = result.data as IServiceKeyCheck;
        if (check.problem) setProblem(check.problem);
        else props.onConnected(check);
    };

    return (
        // Not a <form>, because there can be one around it.
        <div ref={formRef} data-testid={`service-key-form-${id}`}>
            <ol
                css={css`
                    margin: 0 0 12px;
                    padding-inline-start: 20px;
                    line-height: 1.5;

                    li {
                        margin-bottom: 4px;
                    }
                `}
            >
                {steps.map((step, index) => (
                    <Step
                        key={index}
                        english={step.text}
                        l10nKey={`OnlineServices.${id}.Step${index + 1}`}
                        url={step.url}
                        // So that the key goes in there when the person comes back and pastes it, and not into a message to the AI.
                        onOpened={() => keyBoxRef.current!.focus()}
                    />
                ))}
                <li>{pasteStep}</li>
            </ol>
            <div
                css={css`
                    display: flex;
                    // Where it is narrow, the buttons go under the box.
                    flex-wrap: wrap;
                    align-items: flex-start;
                    gap: 8px;
                `}
            >
                <TextField
                    css={css`
                        flex: 1 1 260px;
                    `}
                    inputRef={keyBoxRef}
                    autoFocus={!props.openedByItself}
                    size="small"
                    type="password"
                    autoComplete="off"
                    label={keyLabel}
                    value={key}
                    error={!!problem}
                    helperText={problemMessage}
                    // A screen reader says what is wrong as soon as it shows.
                    FormHelperTextProps={{ role: "alert" }}
                    onChange={(e) => {
                        setKey(e.target.value);
                        setProblem(null);
                    }}
                    onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        // Otherwise a form or dialog around it would take it.
                        e.preventDefault();
                        if (canConnect) connect();
                    }}
                />
                <Button
                    variant="contained"
                    disabled={!canConnect}
                    onClick={connect}
                    css={css`
                        height: 40px;
                        flex-shrink: 0;
                    `}
                >
                    {isChecking ? checkingLabel : connectLabel}
                </Button>
                <Button
                    // Bloom keeps the key if it is good, so it is too late.
                    disabled={isChecking}
                    onClick={props.onCancel}
                    css={css`
                        height: 40px;
                        flex-shrink: 0;
                    `}
                >
                    {cancelLabel}
                </Button>
            </div>
        </div>
    );
};
