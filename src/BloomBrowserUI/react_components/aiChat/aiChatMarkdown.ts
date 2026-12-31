import * as MarkdownItNS from "markdown-it";

// markdown.tsx explains this way of getting the constructor.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MarkdownIt = (MarkdownItNS as any).default || MarkdownItNS;
const markdown = new MarkdownIt({ breaks: true, linkify: true });
// What an AI says can come from a web page or a book that it read, and a link can name a program or a script. So any
// other link shows as the text that the AI wrote. (Bloom refuses to open one too: ExternalLinkController.MayOpen.)
markdown.validateLink = (url: string) => /^(https?|mailto):/i.test(url);

// An AI often writes an address as code. That has to be a link too.
const renderCode = markdown.renderer.rules.code_inline;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
markdown.renderer.rules.code_inline = (
    tokens: any,
    index: number,
    ...rest: any
) => {
    const code = renderCode(tokens, index, ...rest);
    const address = tokens[index].content.trim();
    return /^https?:\/\/\S+$/i.test(address)
        ? `<a href="${markdown.utils.escapeHtml(address)}">${code}</a>`
        : code;
};

export interface ITextOrLink {
    text: string;
    // Undefined for text that is not a link.
    url?: string;
}

// Split plain text, which is not Markdown, into its links and what is between them.
export function splitAtLinks(text: string): ITextOrLink[] {
    const parts: ITextOrLink[] = [];
    let end = 0;
    for (const link of markdown.linkify.match(text) ?? []) {
        if (!markdown.validateLink(link.url)) continue;
        parts.push({ text: text.substring(end, link.index) });
        parts.push({ text: link.raw, url: link.url });
        end = link.lastIndex;
    }
    parts.push({ text: text.substring(end) });
    return parts.filter((part) => part.text);
}

export function renderMarkdown(text: string): string {
    return markdown.render(text);
}

// One line of Markdown without what it does to the look of the words, such as "Quiz" for "**Quiz**".
export function getPlainWords(line: string): string {
    const [inline] = markdown.parseInline(line, {});
    return inline.children
        .map((token: { content: string }) => token.content)
        .join("")
        .trim();
}
