// Colors as people see them.

/** Whether a text is a color such as #0058cc. */
export const isHex = (color) => /^#[0-9a-f]{6}$/.test(color ?? "");

/** Such a color as [red, green, blue]. */
export const rgbOf = (hex) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** A color as people see it, in the OKLab system: { l, a, b, strength }, where equal distances look equally different. */
export function toLab([red, green, blue]) {
    const [r, g, b] = [red, green, blue].map((v) =>
        v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const lab = {
        l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z,
        a: 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z,
        b: 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z,
    };
    return { ...lab, strength: Math.hypot(lab.a, lab.b) };
}

/** How differently people see two colors of toLab. Two shades that nobody would tell apart at a glance are below 0.1. */
export const labDistance = (p, q) =>
    Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b);

/** Such as #0058cc. */
export const toHex = (rgb) =>
    `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** The color, as [red, green, blue], of a place in the OKLab system, or undefined when no screen can show it. */
export function fromLab({ l, a, b }) {
    const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const light = [
        4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
        -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
        -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
    ];
    if (light.some((v) => v < -0.0005 || v > 1.0005)) return undefined;
    return light.map((v) => {
        const part = Math.min(1, Math.max(0, v));
        return Math.round(
            255 *
                (part <= 0.0031308
                    ? 12.92 * part
                    : 1.055 * part ** (1 / 2.4) - 0.055),
        );
    });
}

/** Lighter and darker colors of the same hue: [red, green, blue] each, from black to white, as strong as this one where a screen can show that. */
export function sameHue(rgb) {
    const { a, b } = toLab(rgb);
    const colors = [];
    for (let step = 0; step <= 200; step++)
        for (let strength = 1; ; strength = Math.max(0, strength - 0.05)) {
            const color = fromLab({
                l: step / 200,
                a: a * strength,
                b: b * strength,
            });
            if (color) colors.push(color);
            if (color || !strength) break;
        }
    return colors;
}
