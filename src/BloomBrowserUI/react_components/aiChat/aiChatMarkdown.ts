import * as MarkdownItNS from "markdown-it";

// markdown.tsx explains this way of getting the constructor.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MarkdownIt = (MarkdownItNS as any).default || MarkdownItNS;
const markdown = new MarkdownIt({ breaks: true, linkify: true });
// What an AI says can come from a web page or a book that it read, and a link can name a program or a script. So any
// other link shows as the text that the AI wrote. (Bloom refuses to open one too: ExternalLinkController.MayOpen.)
markdown.validateLink = (url: string) => /^(https?|mailto):/i.test(url);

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
