// Finds the Bloom that is installed on this computer, for the fonts and the picture program that come
// with it. It never starts Bloom.

import fs from "node:fs";
import path from "node:path";

/**
 * The install folders of every Bloom here, the ordinary release first. Bloom's older installer has no "current", but a
 * folder for each version, such as app-6.2.7114, and there only the newest counts.
 */
export function installedBlooms() {
    const root = process.env.LOCALAPPDATA;
    const names =
        root && fs.existsSync(root) ? fs.readdirSync(root).filter((n) => /^Bloom/i.test(n)) : [];
    const rank = (n) => ["bloom", "bloombeta", "bloomalpha"].indexOf(n.toLowerCase()) + 1 || 9;
    return [
        process.env.BLOOM_FOLDER, // For an installation in an unusual place.
        ...names
            .sort((a, b) => rank(a) - rank(b))
            .map((n) => path.join(root, n))
            .filter((product) => fs.statSync(product).isDirectory())
            .map((product) => {
                const versions = fs.readdirSync(product).filter((n) => /^app-\d/.test(n));
                versions.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
                const current = path.join(product, "current");
                return fs.existsSync(current) || !versions.length
                    ? current
                    : path.join(product, versions[0]);
            }),
    ].filter((f) => f && fs.existsSync(f));
}

const firstWith = (relative) =>
    installedBlooms()
        .map((f) => path.join(f, relative))
        .find((f) => fs.existsSync(f));

/** Bloom's own picture program, GraphicsMagick, or undefined. */
export const findGm = () => firstWith("gm/gm.exe");

/** The fonts that Bloom brings along: [{ family, bold, italic, file }]. */
export function bloomFonts() {
    const folder = firstWith("fonts");
    if (!folder) return [];
    return fs.readdirSync(folder).flatMap((name) => {
        const match = name.match(/^(.+)-(Regular|Bold|Italic|BoldItalic)\.woff2$/);
        if (!match) return [];
        const [, family, style] = match;
        return [
            {
                family,
                bold: /Bold/.test(style),
                italic: /Italic/.test(style),
                file: path.join(folder, name),
            },
        ];
    });
}
