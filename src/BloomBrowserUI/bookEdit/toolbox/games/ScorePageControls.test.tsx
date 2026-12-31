import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { NumberOfScorePictures } from "./ScorePageControls";

const roots: { unmount: () => void }[] = [];

const show = (canvas: string) => {
    const page = document.createElement("div");
    page.innerHTML = canvas;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(<NumberOfScorePictures page={page} />));
    return { page, container };
};

afterEach(() => {
    act(() => roots.splice(0).forEach((root) => root.unmount()));
    document.body.innerHTML = "";
});

describe("NumberOfScorePictures", () => {
    it("changes the pictures that show the score, and no others", () => {
        const { page, container } = show(
            '<div id="score" data-repeat="points" data-repeat-of="mostPoints"></div>' +
                '<div id="round" data-repeat="round" data-repeat-of="rounds"></div>',
        );

        act(() => {
            container
                .querySelector('[role="combobox"]')!
                .dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true, button: 0 }),
                );
        });
        act(() =>
            document
                .querySelector<HTMLElement>('[role="option"][data-value="3"]')!
                .click(),
        );

        const getNumber = (id: string) =>
            page.querySelector("#" + id)!.getAttribute("data-repeat-of");
        expect(getNumber("score")).toBe("3");
        expect(getNumber("round")).toBe("rounds");
    });

    it("shows nothing on a page without such a picture", () => {
        expect(show("<div></div>").container.innerHTML).toBe("");
    });
});
