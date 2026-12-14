/**
 * Returns the given text without the characters that a template page's label may not hold.
 * The label becomes part of a file name, and some other characters break other things.
 */
export function cleanTemplatePageLabel(text: string): string {
    return (
        text
            // characters that cause problem in windows file names (linux is less picky, according to mono source)
            .split(/[\/\\*:?"<>|]/)
            .join("")
            // characters that mess something else up, found through experimentation
            .split(/[#%\r\n]/)
            .join("")
    );
}
