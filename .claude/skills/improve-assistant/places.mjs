// Works out which files a tool call touched, and whether they are where the person's AI was meant to look.

const localAppData = "C:/Users/~/AppData/Local";
const pathInTool = ["file_path", "path", "notebook_path"];

/** Windows, Git Bash and file: forms of one path, as one form. */
export function normalize(name) {
    return name
        .replace(/\\+/g, "/")
        .replace(/^file:\/+/, "")
        .replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:")
        .replace(/%20/g, " ")
        .replace(/\/+/g, "/")
        .replace(/(?<=.)\/$/, "")
        .replace(/^[a-z]:/, (drive) => drive.toUpperCase());
}

/**
 * Fills in the variables that a command sets itself (P="..." and $P, in Bash or PowerShell). This is
 * a reading aid and not a shell: what it cannot follow stays as it was.
 */
function fillVariables(command) {
    let text = command
        .replace(/\$\(cygpath "?\$LOCALAPPDATA"?\)/g, localAppData)
        .replace(/\$\{?(env:)?LOCALAPPDATA\}?/gi, localAppData);
    const setting =
        /(?:^|[\s;(])\$?([A-Za-z_]\w*)\s?=\s?(?:"([^"\n]*)"|'([^'\n]*)'|([^\s;&|"'()]+))/g;
    const values = new Map();
    const fill = (piece) =>
        piece.replace(
            /\$\{?([A-Za-z_]\w*)\}?(?!\s?=)/g,
            (all, name) => values.get(name) ?? all,
        );
    for (const [, name, double, single, bare] of text.matchAll(setting))
        values.set(name, fill(double ?? single ?? bare));
    return fill(text);
}

/** A command with its variables filled in, and without the parts that only set one. */
export const spellOut = (command) =>
    fillVariables(command).replace(
        /(^|[\n;])\s*(?:\$?[A-Za-z_]\w*=(?:"[^"\n]*"|'[^'\n]*'|[^\s;"']+)\s*(?:;|\n|$)\s*)+/g,
        "$1",
    );

/** Every path that a tool call names. */
export function pathsIn(tool, input) {
    const command = input.command;
    if (typeof command !== "string")
        return pathInTool
            .filter((name) => input[name])
            .map((name) => normalize(input[name]));
    const text = spellOut(command);
    const found = [];
    const start = String.raw`(?:file:\/+)?(?:(?<![A-Za-z])[A-Za-z]:[\\/]|\/[a-zA-Z]\/)`;
    const quoted = new RegExp(
        String.raw`(["'\x60])(${start}(?:(?!\1)[^\n])*)\1`,
        "g",
    );
    const bare = new RegExp(
        String.raw`(?<![\w"'\x60/.])${start}[^\s"'\x60;|&<>(),]*`,
        "g",
    );
    const rest = text.replace(quoted, (all, quote, name) => {
        found.push(name);
        return " ";
    });
    found.push(...(rest.match(bare) ?? []));
    // Paths in Bloom's repo and in assistant-skills are often written from the folder above, after a `cd`.
    found.push(
        ...(rest.match(
            /(?<![\w/.])(?:src\/|output\/|DistFiles\/|assistant(?:-skills)?\/)[^\s"'`;|&<>(),]+/g,
        ) ?? []),
    );
    return [...new Set(found.map(normalize))].filter((name) => name.length > 3);
}

/**
 * Says where a path is: "assistant-skills", "books", "own" (the session's folder and temporary files), "bloom"
 * (Bloom's program folder or source), "other books", or "elsewhere". `session` has skillsFolders,
 * collection and cwd.
 */
export function placeOf(name, session) {
    const file = name.toLowerCase();
    const within = (folder) => {
        const root = folder && normalize(folder).toLowerCase();
        return !!root && (file === root || file.startsWith(root + "/"));
    };
    if (/(^|\/)assistant(-skills)?(\/|$)/.test(file)) return "assistant-skills";
    if (within(session.collection)) return "books";
    if (session.collection) {
        // "<collection>@2" is a saved copy of it. A path without quotes ends at its first space.
        const books = normalize(session.collection).toLowerCase();
        if (file.replace(/@\d+$/, "") === books || books.startsWith(file + " "))
            return "books";
    }
    if (
        /^(src|output|distfiles)\//.test(file) ||
        /\/src\/(bloomexe|bloombrowserui|bloome2e|bloomtests|content)(\/|$)/.test(
            file,
        ) ||
        /\/appdata\/local\/bloom[^/]*(\/|$)/.test(file)
    )
        return "bloom";
    if (
        within(session.cwd) ||
        /\/(temp|tmp)\//.test(file) ||
        /\/\.claude\//.test(file)
    )
        return "own";
    // assistant-skills sits in Bloom's program folder, or at the root of its repo.
    const besideSkills = session.skillsFolders.map((folder) =>
        normalize(folder).replace(/\/[^/]*$/, ""),
    );
    if (besideSkills.some(within)) return "bloom";
    if (
        session.collection &&
        within(normalize(session.collection).replace(/\/[^/]*$/, ""))
    )
        return "other books";
    return "elsewhere";
}
