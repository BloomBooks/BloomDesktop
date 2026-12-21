import { afterEach, describe, expect, it } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games.less?inline";

// The radio button or checkbox that Games.less draws beside each answer of a multiple-choice page
// in play. Bloom Reader runs books in the phone's Android WebView, which can be as old as Chrome 54
// and has no :has() before Chrome 105; iOS has none before 15.4. Such a browser drops every rule
// whose selector list contains :has(). These tests delete those rules from the stylesheet to see
// the page as such a browser does, and check that every answer still shows a marker.

let wrapper: HTMLElement | undefined;
let style: HTMLStyleElement | undefined;

function showPlayPage(mode: "single" | "multiple", withoutHas: boolean) {
    style = document.createElement("style");
    style.textContent =
        gamesCss +
        `
        .bloom-canvas { position: absolute; inset: 0; }
        .bloom-canvas-element { position: absolute; }
        .picture { width: 100%; height: 100%; background: #8c8; }`;
    document.head.appendChild(style);
    if (withoutHas) {
        deleteRulesUsingHas(style.sheet!);
    }
    wrapper = document.createElement("div");
    wrapper.className = "drag-activity-play";
    wrapper.innerHTML = `<div class="bloom-page" data-activity="multiple-choice" data-choice-mode="${mode}" style="position:relative;width:700px;height:500px;margin:20px">
        <div class="bloom-canvas">
            <div id="text" class="bloom-canvas-element game-choice" style="left:100px;top:30px;width:220px;height:60px">
                <div class="bloom-translationGroup">
                    <div class="bloom-editable bloom-visibility-code-on GameAnswer-style" style="font-size:30px;line-height:1.2"><p>Apple</p></div>
                </div>
            </div>
            <div id="picture" class="bloom-canvas-element game-choice" style="left:100px;top:230px;width:150px;height:100px"><div class="picture"></div></div>
        </div>
    </div>`;
    document.body.appendChild(wrapper);
}

// What a browser without :has() does with the stylesheet: it never had the rules that use it.
function deleteRulesUsingHas(sheet: CSSStyleSheet | CSSGroupingRule) {
    for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
        const rule = sheet.cssRules[i];
        if (
            rule instanceof CSSStyleRule &&
            rule.selectorText.includes(":has(")
        ) {
            sheet.deleteRule(i);
        } else if (rule instanceof CSSGroupingRule) {
            deleteRulesUsingHas(rule);
        }
    }
}

afterEach(() => {
    wrapper?.remove();
    style?.remove();
});

function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
}

function showsMarker(element: Element): boolean {
    const before = getComputedStyle(element, "::before");
    return (
        before.content !== "none" &&
        before.display !== "none" &&
        before.width !== "auto" &&
        parseFloat(before.width) > 0
    );
}

function firstParagraph(choiceId: string): Element {
    return el(choiceId).querySelector("p")!;
}

describe("answer markers in a browser without :has()", () => {
    it.each(["single", "multiple"] as const)(
        "in %s mode, a picture answer and a text answer each show a marker",
        (mode) => {
            showPlayPage(mode, true);

            expect(showsMarker(el("picture")), "picture").toBe(true);
            expect(showsMarker(el("text")), "text").toBe(true);
        },
    );

    it("a chosen answer's marker is filled", () => {
        showPlayPage("single", true);
        const emptyBackground = getComputedStyle(
            el("picture"),
            "::before",
        ).backgroundImage;

        el("picture").classList.add("game-choice-selected");

        expect(
            getComputedStyle(el("picture"), "::before").backgroundImage,
        ).not.toBe(emptyBackground);
    });
});

describe("answer markers where :has() works", () => {
    it("a text answer's marker is on its first line, and a picture answer's is on the answer", () => {
        showPlayPage("single", false);

        expect(showsMarker(el("picture")), "picture").toBe(true);
        expect(
            showsMarker(el("text")),
            "the text answer itself draws none",
        ).toBe(false);
        expect(showsMarker(firstParagraph("text")), "first paragraph").toBe(
            true,
        );
    });
});
