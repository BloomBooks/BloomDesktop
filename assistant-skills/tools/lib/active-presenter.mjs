// Reads what an ActivePresenter widget holds, from its file rlprez.js, without ever running that file. The names of the
// parts are ActivePresenter's own short ones; what each means was found by reading its player and by playing 40 widgets.

const kStart = /\bvar d = (?=\{)/;

/** Where the object that `var d =` gets begins and ends in rlprez.js, or undefined. */
function findData(source) {
    const match = kStart.exec(source);
    if (!match) return undefined;
    const start = match.index + match[0].length;
    let depth = 0;
    let quote = "";
    for (let i = start; i < source.length; i++) {
        const c = source[i];
        if (quote) {
            if (c === "\\") i++;
            else if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === "{" || c === "[") depth++;
        else if ((c === "}" || c === "]") && --depth === 0)
            return { start, end: i + 1 };
    }
    return undefined;
}

const kToken =
    /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|[A-Za-z_$][\w$]*|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[{}[\]:,]|\s+/y;

/** Turns an object that is written in JavaScript, with only plain values in it, into JSON. */
function toJson(text) {
    const out = [];
    let isKey = false;
    const stack = [];
    kToken.lastIndex = 0;
    while (kToken.lastIndex < text.length) {
        const token = kToken.exec(text)?.[0];
        if (token === undefined)
            throw new Error("something in rlprez.js is not plain data");
        const c = token[0];
        if (/\s/.test(c)) continue;
        if ("{[".includes(c)) stack.push(c);
        if ("}]".includes(c)) stack.pop();
        if (c === '"' || c === "'")
            out.push(
                `"${token
                    .slice(1, -1)
                    .replace(/\\x([\da-fA-F]{2})/g, "\\u00$1")
                    .replace(/\\(?:\r\n|[\r\n])/g, "")
                    .replace(/\\'/g, "'")
                    .replace(/\\v/g, "\\u000b")
                    .replace(/\\0/g, "\\u0000")
                    .replace(
                        /(\\[\s\S])|"/g,
                        (all, escaped) => escaped ?? '\\"',
                    )
                    .replace(
                        /[\u0000-\u001f]/g,
                        (x) =>
                            `\\u${x.charCodeAt(0).toString(16).padStart(4, "0")}`,
                    )}"`,
            );
        else if (/[A-Za-z_$]/.test(c)) {
            if (isKey) out.push(`"${token}"`);
            else if (/^(true|false|null)$/.test(token)) out.push(token);
            else if (token === "undefined") out.push("null");
            else throw new Error(`rlprez.js has "${token}" as a value`);
        } else if (/[-.\d]/.test(c))
            out.push(isKey ? `"${token}"` : String(Number(token)));
        else out.push(token);
        isKey = c === "{" || (c === "," && stack.at(-1) === "{");
    }
    return out.join("");
}

/** What `var d =` gets in rlprez.js. */
export function readPresentation(source) {
    const place = findData(source);
    if (!place) throw new Error("rlprez.js is not in the form that we know");
    return JSON.parse(toJson(source.slice(place.start, place.end)));
}

/**
 * The same file with the slides that are drawn at random also at the end of the list of slides, so that the player can go
 * to each. Its own order of play stays as it is.
 */
export function withAllSlides(source) {
    const { start, end } = findData(source) ?? {};
    if (!start) return source;
    return `${source.slice(0, start)}(function (d) { for (var k in d.pools || {}) d.slides = d.slides.concat(d.pools[k]); return d; })(${source.slice(start, end)})${source.slice(end)}`;
}
