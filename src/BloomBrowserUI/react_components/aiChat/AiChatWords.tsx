import { css } from "@emotion/react";
import * as React from "react";
import { postString } from "../../utils/bloomApi";
import { renderMarkdown } from "./aiChatMarkdown";
import { kChatBorder, kChatLink } from "./aiChatTheme";

// What an AI wrote, in Markdown. Any HTML in it shows as text (markdown-it's default).
export const AiChatWords: React.FunctionComponent<{ text: string }> = (
    props,
) => (
    <div
        css={css`
            p,
            ul,
            ol,
            pre,
            table {
                margin: 0 0 8px;
            }
            > :last-child {
                margin-bottom: 0;
            }
            ul,
            ol {
                padding-left: 20px;
            }
            h1,
            h2,
            h3,
            h4 {
                font-size: 1em;
                margin: 0 0 4px;
            }
            pre {
                overflow-x: auto;
            }
            code {
                font-size: 12px;
            }
            a {
                color: ${kChatLink};
            }
            table {
                display: block;
                overflow-x: auto;
                border-collapse: collapse;
            }
            td,
            th {
                border-bottom: 1px solid ${kChatBorder};
                padding: 3px 8px 3px 0;
                text-align: left;
            }
        `}
        onClick={(e) => {
            const link = (e.target as HTMLElement).closest("a");
            if (!link) return;
            // Following it here would replace Bloom.
            e.preventDefault();
            postString("link", link.href);
        }}
        dangerouslySetInnerHTML={{ __html: renderMarkdown(props.text) }}
    />
);
