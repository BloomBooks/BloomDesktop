// Replaces one font with another in a downloaded book's collection, in the two places Bloom keeps a
// font choice, then lists every remaining mention of the old font:
//   - the .bloomCollection: each language font (the <Languages> list, which Bloom reads, and the
//     legacy DefaultLanguageNFontName elements kept beside it). Bloom regenerates the book's
//     defaultLangStyles.css from these the next time the book is selected.
//   - each book's .htm: font-family values inside the userModifiedStyles block (the rules the Format
//     dialog writes), and nowhere else. Every other byte is left as it was, line endings included.
// Bloom must not have this collection open (open the placeholder collection first), or it may write
// its own copy of these files over the change.
//
// Usage: node replaceFont.mjs <collection folder> "<old font>" "<new font>"
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [collectionDir, oldFont, newFont] = process.argv.slice(2);
if (!newFont) {
    console.error(
        'usage: node replaceFont.mjs <collection folder> "<old font>" "<new font>"',
    );
    process.exit(2);
}
const escaped = oldFont.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

for (const f of readdirSync(collectionDir).filter((f) =>
    f.endsWith(".bloomCollection"),
)) {
    const p = join(collectionDir, f);
    const xml = readFileSync(p, "utf8");
    let n = 0;
    const out = xml.replace(
        new RegExp(
            `(<(DefaultLanguage\\d?FontName)>)\\s*${escaped}\\s*(</\\2>)`,
            "gi",
        ),
        (m, open, tag, close) => {
            n++;
            return `${open}${newFont}${close}`;
        },
    );
    if (n) writeFileSync(p, out, "utf8");
    console.log(`${f}: ${n} language font element(s) changed`);
}

// The font name as a whole font-family item: bare, or in single or double quotes.
const item = new RegExp(
    `(^|,)(\\s*)(["']?)${escaped}\\3(?=\\s*(,|!|;|$))`,
    "gi",
);
for (const bookFolder of readdirSync(collectionDir).filter((f) =>
    statSync(join(collectionDir, f)).isDirectory(),
)) {
    const htm = readdirSync(join(collectionDir, bookFolder)).find((f) =>
        f.endsWith(".htm"),
    );
    if (!htm) continue;
    const p = join(collectionDir, bookFolder, htm);
    const html = readFileSync(p, "utf8");
    const block =
        /(<style[^>]*title="userModifiedStyles"[^>]*>)([\s\S]*?)(<\/style>)/i.exec(
            html,
        );
    let n = 0;
    if (block) {
        const css = block[2].replace(
            /font-family\s*:\s*([^;}]*)/gi,
            (decl, value) =>
                decl.replace(
                    value,
                    value.replace(item, (m, sep, space, quote) => {
                        n++;
                        return `${sep}${space}${quote || '"'}${newFont}${quote || '"'}`;
                    }),
                ),
        );
        if (n)
            writeFileSync(
                p,
                html.slice(0, block.index) +
                    block[1] +
                    css +
                    block[3] +
                    html.slice(block.index + block[0].length),
                "utf8",
            );
    }
    console.log(
        `${bookFolder}/${htm}: ${n} userModifiedStyles font-family value(s) changed`,
    );
}

// What is left. Bloom never uploads *.bak, so those do not count.
const textFile = /\.(htm|html|css|json|bloomCollection|xml|txt)$/i;
const left = [];
const walk = (dir) => {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (textFile.test(f) && !f.endsWith(".bak")) {
            const hits = readFileSync(p, "utf8").match(
                new RegExp(`.{0,60}${escaped}.{0,30}`, "gi"),
            );
            if (hits)
                left.push(
                    ...hits.map(
                        (h) =>
                            `${p.slice(collectionDir.length + 1)}: ${h.trim()}`,
                    ),
                );
        }
    }
};
walk(collectionDir);
console.log(
    left.length
        ? `STILL NAMES ${oldFont}:\n  ` + left.join("\n  ")
        : `no file names ${oldFont} any more`,
);
process.exitCode = left.length ? 1 : 0;
