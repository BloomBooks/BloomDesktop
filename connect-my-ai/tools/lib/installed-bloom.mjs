// Finds the Bloom that this package came with and those that are installed on this computer, for the
// fonts, the templates and the picture program that come with them. It never starts Bloom.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Codex has Windows shut in the commands that it runs (an "AppContainer"). Windows then gives each command a
// LOCALAPPDATA of its own that is gone afterwards: Packages\<name>\AC inside the real folder.
const kShutIn = /[\\/]Packages[\\/][^\\/]+[\\/]AC[\\/]?$/i;

/** Whether Windows has shut this program in, as it does for Codex. */
export const isShutInByWindows = () => kShutIn.test(process.env.LOCALAPPDATA ?? "");

/** The folder in which this person's programs are installed and keep their data. */
export const localAppData = () => process.env.LOCALAPPDATA?.replace(kShutIn, "");

const kPackage = fileURLToPath(new URL("../..", import.meta.url));

/** The folders with what came with the same Bloom as this package. In a developer's copy they are three. */
function foldersOfOurBloom(packageFolder) {
    const parent = path.dirname(path.resolve(packageFolder));
    if (fs.existsSync(path.join(parent, "Bloom.dll"))) return [parent];
    if (fs.existsSync(path.join(parent, "DistFiles")))
        return ["DistFiles", "output", "lib"].map((n) => path.join(parent, n));
    return [];
}

/**
 * The folders to look in for a file that comes with Bloom: of the Bloom that this package came with, and
 * then of every Bloom installed here, the ordinary release first.
 */
export function installedBlooms(packageFolder = kPackage) {
    const root = localAppData();
    const names =
        root && fs.existsSync(root) ? fs.readdirSync(root).filter((n) => /^Bloom/i.test(n)) : [];
    const rank = (n) => ["bloom", "bloombeta", "bloomalpha"].indexOf(n.toLowerCase()) + 1 || 9;
    return [
        process.env.BLOOM_FOLDER, // For an installation in an unusual place.
        ...foldersOfOurBloom(packageFolder),
        ...names.sort((a, b) => rank(a) - rank(b)).map((n) => path.join(root, n, "current")),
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
