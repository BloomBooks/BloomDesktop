// In the developer's own sessions the AI has Bloom's source, and answers questions by reading it. The AI
// of a person who only has Bloom cannot, so each such answer may be a fact that the guide should give.

import { formats } from "./transcripts.mjs";
import { analyzeSession } from "./digest.mjs";

const productSource = /(^|\/)src\/(BloomExe|BloomBrowserUI|content)\//i;
const editingTools = new Set(["Edit", "Write", "NotebookEdit"]);

/** Requests since a time that asked about books or features, were answered from the source, and changed no file. */
export async function findSourceLookups(file, since) {
    const session = await analyzeSession(file, { format: formats[0] });
    if (session.connect) return [];
    return session.requests.flatMap((request) => {
        if (request.start < since || !asksAboutBooks(request.text)) return [];
        if (request.calls.some((call) => editingTools.has(call.tool)))
            return [];
        const files = new Set(
            request.calls
                .flatMap((call) => call.places.map((one) => one.name))
                .filter((name) => productSource.test(name))
                .map((name) => name.replace(/^.*?(?=src\/)/i, "")),
        );
        const answer = request.said.at(-1)?.text;
        if (!files.size || !answer) return [];
        return [
            {
                time: request.start,
                line: request.firstLine,
                question: request.text,
                files: [...files],
                answer,
            },
        ];
    });
}

/** Whether a person's message is a question about what Bloom or a book does. A long one is a brief for a task. */
export function asksAboutBooks(text) {
    if (text.length > 1500) return false;
    const question =
        /\?|^(how|why|what|when|where|does|do|is|are|can|which|explain)\b/i;
    const subject =
        /\b(books?|pages?|collections?|bloom|pictures?|images?|text|styles?|fonts?|themes?|layouts?|record\w*|audio|video|publish\w*|epub|bloompub|cover|template|toolbox|leveled|decodable|games?|bubbles?|language|x-?matter|branding|origami|canvas)\b/i;
    return question.test(text) && subject.test(text);
}
