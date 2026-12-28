// The Game Theme Editor's contrast table, whose list of checks is shared with the Assistant's
// check-theme.mjs. It runs in a real browser because the browser turns the theme's colors into numbers.
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContrastChecker } from "../../../../gameThemeEditor/src/ContrastChecker";

describe("ContrastChecker", () => {
    let container: HTMLElement;
    afterEach(() => container.remove());

    // The label of each check, with whether its row says "Low Contrast".
    const showChecks = async (colors: Record<string, string>) => {
        container = document.createElement("div");
        document.body.append(container);
        createRoot(container).render(
            React.createElement(ContrastChecker, {
                resolvedValues: colors,
                onSelectVars: () => {},
            }),
        );
        await vi.waitFor(() =>
            expect(container.querySelector("tr")).not.toBeNull(),
        );
        return Object.fromEntries(
            Array.from(container.querySelectorAll("tr")).map((row) => {
                const [label, verdict] = Array.from(row.cells);
                return [
                    label.textContent!.replace(/^(Aa|✓)/, ""),
                    verdict.textContent === "Low Contrast",
                ];
            }),
        );
    };

    it("flags what is too much alike, and not a button whose border shows", async () => {
        const isLow = await showChecks({
            "--game-page-bg-color": "white",
            "--game-text-color": "rgba(0, 0, 0, 0.1)",
            "--game-page-number-color": "#707070",
            "--game-header-bg-color": "color-mix(in srgb, black 10%, white)",
            "--game-header-color": "black",
            "--game-button-bg-color": "white",
            "--game-button-outline-color": "black",
        });
        expect(isLow["Text on page"]).toBe(true);
        expect(isLow["Page number"]).toBe(false);
        expect(isLow["Header band"]).toBe(true);
        expect(isLow["Header text"]).toBe(false);
        expect(isLow["Normal button"]).toBe(false);
    });
});
