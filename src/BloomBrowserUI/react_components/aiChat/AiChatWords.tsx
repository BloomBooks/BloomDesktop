import { css } from "@emotion/react";
import * as React from "react";
import { postString } from "../../utils/bloomApi";
import { renderMarkdown, splitAtLinks } from "./aiChatMarkdown";
import { kChatBorder, kChatLink } from "./aiChatTheme";

// Open a link in the person's browser if the click was on one. Following it here would replace Bloom.
function openLink(e: React.MouseEvent) {
    const link = (e.target as HTMLElement).closest("a");
    if (!link) return;
    e.preventDefault();
    postString("link", link.href);
}

// Text that is not Markdown, such as what the person wrote, with its addresses as links.
export const AiChatPlainWords: React.FunctionComponent<{ text: string }> = (
    props,
) => (
    <span onClick={openLink}>
        {splitAtLinks(props.text).map((part, index) =>
            part.url ? (
                <a
                    key={index}
                    href={part.url}
                    css={css`
                        color: inherit;
                        text-decoration: underline;
                    `}
                >
                    {part.text}
                </a>
            ) : (
                part.text
            ),
        )}
    </span>
);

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
        onClick={openLink}
        dangerouslySetInnerHTML={{ __html: renderMarkdown(props.text) }}
    />
);
