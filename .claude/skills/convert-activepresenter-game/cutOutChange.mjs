// Cut out what changed between two photographs of a widget: a thing that appeared, with its tilt, its shadow, its
// paleness and whatever stands in front of it, as the player sees it. Take the photographs with `photograph` of
// openWidget (playOriginal.mjs), one before and one after the step.
//
//   node cutOutChange.mjs <before.png> <after.png> <new picture.png> [<height of the slide to look at>]
//
// It prints the place of the picture on the slide, [left, top, width, height] in the slide's own pixels, or
// "nothing changed". The height, such as 480, leaves out what stands lower, such as a row of buttons.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const magick = (...words) =>
    execFileSync("magick", words.map(String), { encoding: "utf8" });

// Bloom makes no picture box smaller than about 30 pixels of its page, and draws a smaller picture larger and out
// of place, with no message. So a small one gets a clear margin. In the slide's pixels; 0.525 of it on a Bloom page.
const smallest = 66;

/** Writes the picture `out`, and returns its place on the slide, or undefined when nothing changed. */
export function cutOutChange(before, after, out, slideHeight = 720) {
    const scale = Number(magick("identify", "-format", "%w", after)) / 1280;
    const part = [
        "-crop",
        `${1280 * scale}x${Math.round(slideHeight * scale)}+0+0`,
        "+repage",
    ];
    const mask = `${out}.mask.png`;
    magick(
        ...[before, after, ...part, "-compose", "difference", "-composite"],
        ...["-colorspace", "gray", "-threshold", "0.8%"],
        ...["-morphology", "Close", "Disk:1.5", mask],
    );
    try {
        if (!Number(magick(mask, "-format", "%[fx:maxima]", "info:")))
            return undefined;
        const [w, h, x, y] = magick(mask, "-format", "%@", "info:")
            .match(/\d+/g)
            .map(Number);
        const width = Math.max(w, Math.round(smallest * scale));
        const height = Math.max(h, Math.round(smallest * scale));
        magick(
            ...["(", after, ...part, ")", mask, "-alpha", "off"],
            ...["-compose", "CopyOpacity", "-composite"],
            ...["-crop", `${w}x${h}+${x}+${y}`, "+repage"],
            ...["-background", "none", "-gravity", "center"],
            ...["-compose", "Over", "-extent", `${width}x${height}`],
            ...["-strip", out],
        );
        return [x - (width - w) / 2, y - (height - h) / 2, width, height].map(
            (n) => n / scale,
        );
    } finally {
        rmSync(mask, { force: true });
    }
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const [before, after, out, height] = process.argv.slice(2);
    const place = cutOutChange(before, after, out, Number(height) || undefined);
    console.log(place ? JSON.stringify(place) : "nothing changed");
}
