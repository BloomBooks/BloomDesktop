// Which theme (look) Bloom will give a book that has no appearance.json, because it was made before
// Bloom 6.0. Bloom decides once, when it first updates the book. This follows its rule in
// AppearanceSettings.GetThemeAndSubstituteCss and AppearanceMigrator, with the data of the installed Bloom.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { findBookHtml } from "../validate/lib/check-book.mjs";
import { installedBlooms } from "./installed-bloom.mjs";

const kLegacy = "legacy-5-6";
const readText = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "") : "";

/** Bloom's checksum of a stylesheet: without the comment that nearly all of them start with. */
export const cssChecksum = (css) =>
    crypto
        .createHash("md5")
        .update(
            css
                .replace(
                    /\/\* *Some books may need control over aspects of layout that cannot yet be adjusted[\s\S]*?\*\//g,
                    "",
                )
                .trim(),
        )
        .digest("hex");

/** The old stylesheets that Bloom has a modern theme for: a map from checksum to { theme, name }. */
function knownStylesheets(bloom) {
    const root = path.join(bloom, "browser", "appearanceMigrations");
    const known = new Map();
    if (!fs.existsSync(root)) return undefined;
    for (const name of fs.readdirSync(root)) {
        // The checksums are in a comment at the top of the file. The .css beside it is the replacement, not the old one.
        const text = readText(path.join(root, name, "appearance.json"));
        const theme = text.match(/"cssThemeName"\s*:\s*"([^"]+)"/)?.[1] ?? "default";
        for (const checksum of text.match(/ with checksum ([a-f0-9, ]*)/)?.[1].split(",") ?? [])
            known.set(checksum.trim(), { theme, name });
    }
    return known;
}

/** Whether a stylesheet sets sizes that the themes now decide, so that Bloom keeps the old look for its sake. */
function isIncompatible(css) {
    const version = Number(css.match(/compatibleWithAppearanceVersion:\s*(\d+(\.\d+)?)/)?.[1] || 0);
    if (version >= 6) return false;
    return /\.marginBox\s*{[^}]*?(?<![-\w])(padding[-:]|left:|top:|right:|bottom:|margin[-:]|width:|height:)[^}]*}/i.test(
        css,
    );
}

/** Whether a front and back matter pack refuses the old look. */
function packRefusesLegacy(bloom, pack) {
    const root = path.join(bloom, "browser", "templates", "xMatter");
    return [root, path.join(root, "project-specific")].some((folder) =>
        /"legacyThemeCanBeUsed"\s*:\s*false/i.test(
            readText(path.join(folder, `${pack}-XMatter`, "xmatter.json")),
        ),
    );
}

/**
 * The theme of a book: { theme, isForecast, sure, why }. `sure` is "certain" when the book has a theme
 * already, and else "likely" or "unsure".
 */
export function themeOf(folder, collection) {
    const appearance = readText(path.join(folder, "appearance.json"));
    if (appearance) {
        const theme = appearance.match(/"cssThemeName"\s*:\s*"([^"]+)"/)?.[1] ?? "default";
        return {
            theme,
            isForecast: false,
            sure: "certain",
            why: "the book has this theme already",
        };
    }
    const html = readText(findBookHtml(folder).file);
    const forecast = (theme, sure, why) => ({ theme, isForecast: true, sure, why });
    const level = Number(html.match(/name="maintenanceLevel"\s+content="(\d+)"/)?.[1] ?? 0);
    if (level >= 4)
        return forecast(
            kLegacy,
            "likely",
            "Bloom 6 has seen the book, and it has no appearance.json",
        );
    const bloom = installedBlooms().find((b) =>
        fs.existsSync(path.join(b, "browser", "appearanceMigrations")),
    );
    const known = bloom && knownStylesheets(bloom);
    if (!known)
        return forecast(
            "unknown",
            "unsure",
            "there is no Bloom 6 or later on this computer to take the rules from",
        );

    const result = decide(html, readStylesheets(folder), known);
    if (result.theme === kLegacy && packRefusesLegacy(bloom, collection?.xmatter))
        return forecast(
            "default",
            "likely",
            `${result.why}, but the pack ${collection.xmatter} does not allow the old look`,
        );
    return forecast(result.theme, "likely", result.why);
}

const readStylesheets = (folder) =>
    [
        path.join(folder, "customBookStyles.css"),
        path.join(folder, "..", "customCollectionStyles.css"),
    ]
        .map((file) => ({ name: path.basename(file), css: readText(file) }))
        .filter((s) => s.css.trim());

function decide(html, stylesheets, known) {
    if (/<div[^>]*class="[^"]*bloom-textOverPicture/.test(html))
        return {
            theme: kLegacy,
            why: "it has text over a picture, and Bloom keeps the old look for such books",
        };
    let theme = "default";
    let why = stylesheets.length
        ? "its own stylesheet does not stand in the way"
        : "it has no stylesheet of its own";
    let match;
    for (const { name, css } of stylesheets) {
        const found = known.get(cssChecksum(css));
        if (found && (!match || match === found)) {
            match = found;
            continue;
        }
        if (!isIncompatible(css)) continue;
        match = undefined;
        theme = kLegacy;
        why = `its ${name} sets margins or sizes of the page, and Bloom does not know this stylesheet`;
    }
    if (match)
        return {
            theme: match.theme,
            why: `Bloom knows its stylesheet (${match.name}) and replaces it`,
        };
    return { theme, why };
}
