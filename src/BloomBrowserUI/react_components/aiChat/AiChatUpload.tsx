import { css } from "@emotion/react";
import * as React from "react";
import { postJson, useApiData } from "../../utils/bloomApi";
import { AiChatDoOrCancel } from "./AiChatDoOrCancel";
import { kChatQuietText } from "./aiChatTheme";
import { AiChatPlainWords } from "./AiChatWords";

/**
 * What the person agrees to by uploading a book to Bloom Library, and the buttons to do that. Bloom itself uploads the book. The
 * AI only gives its folder.
 */
export const AiChatUpload: React.FunctionComponent<{
    folder: string;
    // The AI is neither working nor gone.
    aiIsWaiting: boolean;
}> = (props) => {
    // Empty until we know them.
    const agreements = useApiData<string[]>("aiChat/uploadAgreements", []);
    return (
        <div
            data-testid="ai-chat-upload"
            css={css`
                align-self: stretch;
                margin-top: 6px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                overflow-wrap: anywhere;
            `}
        >
            <div
                css={css`
                    font-weight: 600;
                `}
            >
                {getNameOfFolder(props.folder)}
            </div>
            <div
                css={css`
                    color: ${kChatQuietText};
                    font-size: 12px;
                `}
            >
                By uploading this book, you say:
                <ul
                    css={css`
                        margin: 4px 0 0;
                        padding-left: 18px;
                        li + li {
                            margin-top: 4px;
                        }
                    `}
                >
                    {agreements.map((agreement) => (
                        <li key={agreement}>
                            <AiChatPlainWords text={agreement} />
                        </li>
                    ))}
                </ul>
            </div>
            <AiChatDoOrCancel
                label="Upload to Bloom Library"
                progressLabel="Uploading to Bloom Library"
                doIt={async () => {
                    // The reply comes when the upload is over. The chat then says how it went.
                    const reply = await postJson("aiChat/uploadBook", {
                        folder: props.folder,
                    });
                    return !!reply?.data;
                }}
                aiIsWaiting={props.aiIsWaiting && agreements.length > 0}
            />
        </div>
    );
};

/** Such as "The cat" for "C:/My books/The cat". Bloom names the folder of a book after its title. */
function getNameOfFolder(folder: string): string {
    return folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;
}
