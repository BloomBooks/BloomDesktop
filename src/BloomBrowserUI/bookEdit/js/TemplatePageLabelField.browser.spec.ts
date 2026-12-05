import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import { tidyPageLabel } from "./pageLabel";
import { TemplatePageLabelField } from "./TemplatePageLabelField";

// The field in the bar above the page edits the template page's own label (BL-17185). These need
// real typing, focus and innerText, so this runs in the "browser" vitest project, not jsdom.

let pageLabel: HTMLElement;
let container: HTMLElement;

beforeEach(() => {
    pageLabel = document.createElement("div");
    pageLabel.className = "pageLabel";
    pageLabel.setAttribute("contenteditable", "true");
    pageLabel.setAttribute("data-i18n", "TemplateBooks.PageLabel.Just Text");
    pageLabel.innerText = "Just Text";
    // The page's own label tidies what is typed in it when it loses the focus, as
    // ConstrainContentsOfPageLabel in bloomEditing.ts sets it up to.
    pageLabel.addEventListener("blur", () => tidyPageLabel(pageLabel));
    document.body.appendChild(pageLabel);
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
        renderRoot(
            React.createElement(TemplatePageLabelField, { pageLabel }),
            container,
        );
    });
});

afterEach(() => {
    unmountRoot(container);
    container.remove();
    pageLabel.remove();
});

function field(): HTMLInputElement {
    return container.querySelector<HTMLInputElement>(".template-page-label")!;
}

describe("the template page label field", () => {
    it("shows the page's label", () => {
        expect(field().value).toBe("Just Text");
    });

    it("puts what is typed in it into the page's label, tidied when the typing is done", async () => {
        await userEvent.clear(field());
        await userEvent.type(field(), "Story: Page");
        // Sanity check: while typing, the page's label holds exactly what was typed.
        expect(pageLabel.innerText).toBe("Story: Page");

        await userEvent.keyboard("{Enter}");

        expect(pageLabel.innerText).toBe("Story Page");
        expect(pageLabel.getAttribute("data-i18n")).toBe(
            "TemplateBooks.PageLabel.Story Page",
        );
        expect(field().value).toBe("Story Page");
    });

    it("follows what is typed in the page's own label", async () => {
        await userEvent.click(pageLabel);
        await userEvent.keyboard("{Control>}a{/Control}Pictures? Here");
        await expect.poll(() => field().value).toBe("Pictures? Here");

        // The page's label loses the focus, and tidies away the question mark.
        await userEvent.click(document.body);

        expect(pageLabel.innerText).toBe("Pictures Here");
        await expect.poll(() => field().value).toBe("Pictures Here");
    });

    it("follows a label that localization translates after the field is drawn", async () => {
        // Sanity check: the field starts with the label's English text.
        expect(field().value).toBe("Just Text");

        // What localize() does: it puts the translation in place without any input event.
        pageLabel.innerText = "Texte seul";

        await expect.poll(() => field().value).toBe("Texte seul");
    });
});
