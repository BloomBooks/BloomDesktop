// The "describe a theme in words and let an LLM color it" feature: the model list, the
// scope setting, the prompts, and the parser for what comes back.
//
// Everything here is pure (no DOM, no network) so it can be unit-tested and so the editor
// stays self-contained: the host does the actual network call and owns the credentials (see
// requestAiCompletion in IGameThemeEditorHost). The editor owns the prompt because only it
// knows the variable model.

import { themeVariables, rootVariableNames } from "./themeModel";

/** One entry in the model dropdown. */
export interface AiModelChoice {
    /** the OpenRouter model id, e.g. "anthropic/claude-sonnet-5". */
    id: string;
    /** what the dropdown shows. */
    label: string;
}

/**
 * The ten models offered for comparison, spread across vendors and price points so the cost
 * readout after each run is actually informative. These are OpenRouter model ids; edit this
 * list freely — nothing else depends on which models are in it.
 */
export const aiModels: AiModelChoice[] = [
    { id: "anthropic/claude-opus-5", label: "Claude Opus 5" },
    { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5" },
    { id: "anthropic/claude-haiku-4.5", label: "Claude Haiku 4.5" },
    { id: "openai/gpt-6-astra", label: "GPT-6 Astra" },
    { id: "openai/gpt-5.4", label: "GPT-5.4" },
    { id: "openai/gpt-5.4-mini", label: "GPT-5.4 Mini" },
    { id: "google/gemini-3.1-pro-preview", label: "Gemini 3.1 Pro" },
    { id: "x-ai/grok-4.7", label: "Grok 4.7" },
    { id: "deepseek/deepseek-v4-pro", label: "DeepSeek V4 Pro" },
    { id: "z-ai/glm-5.3", label: "GLM 5.3" },
];

export const kDefaultAiModel = "anthropic/claude-sonnet-5";

/**
 * How much of the theme the model is allowed to set. A game theme derives nearly everything
 * from two root colors, so "roots" produces the most coherent theme while "all" gives the model
 * the most control; "asNeeded" lets it set the roots plus whatever genuinely has to differ.
 */
export type AiScope = "roots" | "asNeeded" | "all";

export const aiScopes: { value: AiScope; label: string; title: string }[] = [
    {
        value: "roots",
        label: "Main colors only",
        title: "The model sets only the two root colors; everything else derives from them.",
    },
    {
        value: "asNeeded",
        label: "Only what's needed",
        title: "The model sets the two root colors plus any individual color that genuinely has to differ.",
    },
    {
        value: "all",
        label: "Every color",
        title: "The model sets every color in the theme explicitly.",
    },
];

export const kDefaultAiScope: AiScope = "asNeeded";

/** The variables the model may set under a given scope. */
export const variableNamesForScope = (scope: AiScope): string[] =>
    scope === "roots"
        ? [...rootVariableNames]
        : themeVariables.map((v) => v.name);

// One line per variable the model may set: its name, what it colors, and (for a derived color)
// what it would otherwise follow, so the model understands it only needs to name the exceptions.
const describeVariables = (
    allowed: string[],
    currentColors: Record<string, string>,
): string => {
    const allowedSet = new Set(allowed);
    return themeVariables
        .filter((v) => allowedSet.has(v.name))
        .map((v) => {
            const now = currentColors[v.name];
            const derives =
                v.parent && allowedSet.has(v.parent)
                    ? `, follows ${v.parent} unless you set it`
                    : "";
            return `${v.name} — ${v.displayName}${derives}${
                now ? ` (currently ${now})` : ""
            }`;
        })
        .join("\n");
};

const scopeInstruction = (scope: AiScope): string => {
    if (scope === "roots")
        return "Set ONLY --game-primary-color and --game-secondary-color. Every other color derives from those two, so choosing them well is the whole job.";
    if (scope === "all")
        return "Set EVERY variable listed above explicitly, even where the derived value would already be right.";
    return "Always set --game-primary-color and --game-secondary-color. Beyond those, set a variable only when the color it would otherwise derive to is wrong for this theme (for example a drop-target outline that would vanish against the page). Fewer, well-chosen overrides make a better theme than many.";
};

/**
 * The system prompt: what a game theme is, which variables the model may set under the current
 * scope, what they currently are, and the contrast rules the editor's Elements pane will judge
 * the result by.
 */
export const buildSystemPrompt = (
    scope: AiScope,
    currentColors: Record<string, string>,
): string => {
    const allowed = variableNamesForScope(scope);
    return `You choose colors for "game themes" in Bloom, a program for making children's books. A game theme is a set of CSS custom properties that color one game page: its background, its text, the draggable pieces the child moves, the dashed outlines of the places those pieces go, the check/try-again buttons, and the header band.

The variables you may set:
${describeVariables(allowed, currentColors)}

${scopeInstruction(scope)}

Rules:
- Every value must be a plain CSS color: #rrggbb, #rrggbbaa, rgb(...), rgba(...), hsl(...), or a CSS color name. No var(), no color-mix(), no gradients.
- The children reading these books often use cheap screens in bright sunlight, so keep contrast high: at least 4.5:1 for text against what it sits on, and at least 3:1 for a shape (a draggable, a button outline, a dashed drop target) against the page behind it.
- The dashed drop-target outline sits directly on the page background and is the easiest thing to lose. Make sure it stays clearly visible.
- Honor the mood the user describes, but never at the cost of legibility.

Reply with JSON only — no prose outside it, no markdown fences:
{"summary": "<one short sentence about the palette you chose>", "variables": {"--game-primary-color": "#112233", ...}}`;
};

/** The user turn: just what they typed, framed as the theme to build. */
export const buildUserPrompt = (description: string): string =>
    `Make a game theme for: ${description.trim()}`;

/** What the editor got back from a model, after parsing. */
export interface ParsedAiTheme {
    /** the colors to apply, already filtered to known variables with usable values. */
    variables: Record<string, string>;
    /** the model's one-line note about its palette, if it gave one. */
    summary: string;
    /** variables the model named that we refused (unknown name, or not a color). */
    rejected: string[];
}

// A value we are willing to hand to setLiveVariable. Deliberately strict: a var() or
// color-mix() reply would break the "explicit color" round-trip through save, and anything
// unparseable would silently blank an element.
const colorPattern =
    /^(#[0-9a-f]{3,8}|rgba?\([^()]*\)|hsla?\([^()]*\)|[a-z]+)$/i;

const isUsableColor = (value: unknown): value is string =>
    typeof value === "string" && colorPattern.test(value.trim());

// Pull the JSON object out of a reply that may be wrapped in prose or ```json fences. We take
// the outermost braces rather than trusting the fences, because models disagree about both.
const extractJsonObject = (text: string): string | null => {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    return text.substring(start, end + 1);
};

/**
 * Parse a model's reply into colors we can apply. Lenient about the wrapper (fences, a stray
 * sentence, a bare variables map with no envelope) and strict about the values, so a model that
 * ignores half the format still produces a usable theme instead of an error. Throws only when
 * there is no JSON object at all or it names no usable color.
 */
export const parseAiThemeReply = (
    text: string,
    allowed: string[],
): ParsedAiTheme => {
    const json = extractJsonObject(text || "");
    if (!json) throw new Error("The model did not reply with JSON.");
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        throw new Error("The model's JSON could not be parsed.");
    }
    const envelope = parsed as Record<string, unknown>;
    // Accept either {"variables": {...}} or a bare map of variables.
    const rawVariables = (
        envelope && typeof envelope.variables === "object"
            ? envelope.variables
            : envelope
    ) as Record<string, unknown>;

    const allowedSet = new Set(allowed);
    const variables: Record<string, string> = {};
    const rejected: string[] = [];
    Object.keys(rawVariables || {}).forEach((name) => {
        // Models sometimes drop the leading dashes or quote the name oddly.
        const normalized = name.trim().startsWith("--")
            ? name.trim()
            : `--${name.trim().replace(/^-+/, "")}`;
        const value = rawVariables[name];
        if (!allowedSet.has(normalized) || !isUsableColor(value)) {
            rejected.push(name);
            return;
        }
        variables[normalized] = (value as string).trim();
    });

    if (Object.keys(variables).length === 0)
        throw new Error("The model's reply contained no usable colors.");

    const summary =
        typeof envelope.summary === "string" ? envelope.summary.trim() : "";
    return { variables, summary, rejected };
};
