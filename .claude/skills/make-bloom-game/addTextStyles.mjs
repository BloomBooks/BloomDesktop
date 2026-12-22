// Give a book text styles of its own, with Bloom closed. Bloom keeps them, and a list for buildPages.mjs can then
// name them as `style`. Run it again to change them.
//
//   node addTextStyles.mjs <book folder> <styles.json>
//
// styles.json holds the rules of each style by its name, without a dot:
//   { "SpokenWords-style": "font-size: 13pt; line-height: 1.3; text-align: center" }
// Each rule becomes !important, because Bloom's own styles are.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [folder, stylesFile] = process.argv.slice(2);
const styles = JSON.parse(readFileSync(stylesFile, "utf8"));
const htm = path.join(
    folder,
    readdirSync(folder).find((n) => n.endsWith(".htm")),
);
let html = readFileSync(htm, "utf8");
const start =
    /<style[^>]*title="userModifiedStyles"[^>]*>\s*(?:\/\*<!\[CDATA\[\*\/)?/;
if (!start.test(html)) throw new Error(`${htm} has no userModifiedStyles`);
let rules = "";
for (const [name, css] of Object.entries(styles)) {
    if (!/^[\w-]+-style$/.test(name))
        throw new Error(`"${name}" is no style name: it must end in -style`);
    html = html.replace(
        new RegExp(`[ \\t]*\\.${name} \\{[^}]*\\}\\r?\\n?`, "g"),
        "",
    );
    const body = css
        .split(";")
        .map((rule) => rule.trim())
        .filter((rule) => rule)
        .map((rule) => `${rule.replace(/\s*!important$/, "")} !important;`)
        .join(" ");
    rules += `\n    .${name} { ${body} }`;
}
writeFileSync(
    htm,
    html.replace(start, (tag) => `${tag}${rules}\n`),
);
console.log(`${Object.keys(styles).join(", ")} in ${path.basename(htm)}`);
