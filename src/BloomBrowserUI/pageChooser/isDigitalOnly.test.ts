import { expect, test } from "vitest";
import { isDigitalOnly } from "./isDigitalOnly";

test.each([
    ["an ordinary page", "", false],
    ["a page that is not printed", "bloom-nonprinting", true],
    ["a page for no reader", "bloom-nonprinting bloom-noreader", false],
    ["a Game Media page", "bloom-nonprinting bloom-game-media-page", false],
])("%s", (_, classes, expected) => {
    const page = document.createElement("div");
    page.className = "bloom-page " + classes;
    expect(isDigitalOnly(page)).toBe(expected);
});
