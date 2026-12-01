// Tests for the pure half of the AI theme feature: what we send a model and, mostly, what we
// accept back. The parser is the part that has to survive ten different models each formatting
// their reply slightly differently, so that is where the cases are.

import { describe, it, expect } from "vitest";
import {
    aiModels,
    buildSystemPrompt,
    parseAiThemeReply,
    variableNamesForScope,
} from "./aiTheme";
import { rootVariableNames, themeVariableNames } from "./themeModel";

const allVariables = variableNamesForScope("all");

describe("variableNamesForScope", () => {
    it("offers only the two roots for the 'roots' scope", () => {
        expect(variableNamesForScope("roots")).toEqual(rootVariableNames);
    });

    it("offers every theme variable for the other scopes", () => {
        expect(variableNamesForScope("all")).toEqual(themeVariableNames);
        expect(variableNamesForScope("asNeeded")).toEqual(themeVariableNames);
    });
});

describe("buildSystemPrompt", () => {
    it("lists the allowed variables and their current colors", () => {
        const prompt = buildSystemPrompt("asNeeded", {
            "--game-primary-color": "#0058cc",
        });
        expect(prompt).toContain("--game-primary-color");
        expect(prompt).toContain("currently #0058cc");
        expect(prompt).toContain("--game-draggable-target-outline-color");
    });

    it("names only the roots when the scope is 'roots'", () => {
        const prompt = buildSystemPrompt("roots", {});
        expect(prompt).toContain("--game-primary-color");
        // A variable outside the scope must not be offered, or models will set it anyway.
        expect(prompt).not.toContain("--game-header-bg-color");
    });
});

describe("parseAiThemeReply", () => {
    it("reads a clean reply", () => {
        const result = parseAiThemeReply(
            '{"summary":"Deep sea blues","variables":{"--game-primary-color":"#012a4a","--game-secondary-color":"#e8f1f8"}}',
            allVariables,
        );
        expect(result.summary).toBe("Deep sea blues");
        expect(result.variables["--game-primary-color"]).toBe("#012a4a");
        expect(result.variables["--game-secondary-color"]).toBe("#e8f1f8");
        expect(result.rejected).toEqual([]);
    });

    it("reads a reply wrapped in markdown fences and chatter", () => {
        const reply = [
            "Sure! Here is a spooky theme:",
            "```json",
            '{"summary":"Pumpkin","variables":{"--game-primary-color":"#ff7518"}}',
            "```",
            "Let me know if you want it darker.",
        ].join("\n");
        const result = parseAiThemeReply(reply, allVariables);
        expect(result.variables["--game-primary-color"]).toBe("#ff7518");
    });

    it("accepts a bare map of variables with no envelope", () => {
        const result = parseAiThemeReply(
            '{"--game-primary-color":"rgb(1, 2, 3)"}',
            allVariables,
        );
        expect(result.variables["--game-primary-color"]).toBe("rgb(1, 2, 3)");
        expect(result.summary).toBe("");
    });

    it("restores dashes a model dropped from a variable name", () => {
        const result = parseAiThemeReply(
            '{"variables":{"game-primary-color":"#123456"}}',
            allVariables,
        );
        expect(result.variables["--game-primary-color"]).toBe("#123456");
    });

    it("rejects a variable outside the requested scope", () => {
        const rootsOnly = variableNamesForScope("roots");
        // Sanity check: this variable IS acceptable at a wider scope, so the rejection below
        // is about the scope and not about the name being unknown.
        expect(
            parseAiThemeReply(
                '{"variables":{"--game-primary-color":"#111111","--game-header-bg-color":"#222222"}}',
                allVariables,
            ).variables["--game-header-bg-color"],
        ).toBe("#222222");

        const result = parseAiThemeReply(
            '{"variables":{"--game-primary-color":"#111111","--game-header-bg-color":"#222222"}}',
            rootsOnly,
        );
        expect(result.variables["--game-header-bg-color"]).toBeUndefined();
        expect(result.rejected).toEqual(["--game-header-bg-color"]);
    });

    it("rejects values that are not plain colors", () => {
        const result = parseAiThemeReply(
            JSON.stringify({
                variables: {
                    "--game-primary-color": "#111111",
                    "--game-text-color": "var(--game-primary-color)",
                    "--game-page-bg-color": "linear-gradient(red, blue)",
                    "--game-header-color": "color-mix(in srgb, red 50%, blue)",
                },
            }),
            allVariables,
        );
        expect(Object.keys(result.variables)).toEqual(["--game-primary-color"]);
        expect(result.rejected).toEqual([
            "--game-text-color",
            "--game-page-bg-color",
            "--game-header-color",
        ]);
    });

    it("accepts the CSS color forms a model is likely to use", () => {
        const result = parseAiThemeReply(
            JSON.stringify({
                variables: {
                    "--game-primary-color": "#abc",
                    "--game-secondary-color": "#aabbccdd",
                    "--game-text-color": "rgba(1, 2, 3, 0.5)",
                    "--game-page-bg-color": "hsl(200, 50%, 40%)",
                    "--game-header-color": "papayawhip",
                },
            }),
            allVariables,
        );
        expect(Object.keys(result.variables).length).toBe(5);
        expect(result.rejected).toEqual([]);
    });

    it("throws when there is no JSON at all", () => {
        expect(() =>
            parseAiThemeReply(
                "I'm sorry, I can't help with that.",
                allVariables,
            ),
        ).toThrow(/did not reply with JSON/);
    });

    it("throws when the JSON holds no usable color", () => {
        expect(() =>
            parseAiThemeReply(
                '{"summary":"nice","variables":{"--not-a-game-variable":"#123456"}}',
                allVariables,
            ),
        ).toThrow(/no usable colors/);
    });
});

describe("aiModels", () => {
    it("offers ten distinct models", () => {
        expect(aiModels.length).toBe(10);
        expect(new Set(aiModels.map((m) => m.id)).size).toBe(10);
    });
});
