import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import { setPageLabelText } from "./pageLabel";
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
    pageLabel.addEventListener("blur", () =>
        setPageLabelText(pageLabel, pageLabel.innerText),
    );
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

    it("puts what is typed in it into the page's label, tidied and with its l10n id, at once", async () => {
        await userEvent.clear(field());
        await userEvent.type(field(), "Story: Page");

        // Still typing: a save now gets the tidied text and the id that matches it.
        expect(document.activeElement).toBe(field());
        expect(pageLabel.innerText).toBe("Story Page");
        expect(pageLabel.getAttribute("data-i18n")).toBe(
            "TemplateBooks.PageLabel.Story Page",
        );

        await userEvent.keyboard("{Enter}");

        expect(field().value).toBe("Story Page");
    });

    it("leaves the caret where the author typed a character that the label drops", async () => {
        await userEvent.clear(field());
        await userEvent.type(field(), "Story Page");
        await userEvent.keyboard(
            "{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}:",
        );

        expect(field().value).toBe("Story: Page");
        expect(field().selectionStart).toBe("Story:".length);
        expect(pageLabel.innerText).toBe("Story Page");
    });

    it("keeps Ctrl+Z and Ctrl+Y typed in it from the document, where Change Layout mode would undo the layout", async () => {
        // What origami.ts listens with in Change Layout mode.
        const keysThatReachedTheDocument: string[] = [];
        const listener = (e: KeyboardEvent) => {
            if (e.ctrlKey && e.key !== "Control")
                keysThatReachedTheDocument.push(e.key);
        };
        document.documentElement.addEventListener("keydown", listener);
        try {
            await userEvent.click(field());
            // Sanity check: a Ctrl key that is not undo or redo still reaches the document.
            await userEvent.keyboard("{Control>}b{/Control}");
            expect(keysThatReachedTheDocument).toEqual(["b"]);

            await userEvent.keyboard(
                "{Control>}z{/Control}{Control>}y{/Control}",
            );

            expect(keysThatReachedTheDocument).toEqual(["b"]);
        } finally {
            document.documentElement.removeEventListener("keydown", listener);
        }
    });

    it("leaves a label that the author did not change, and its l10n id, as they are", async () => {
        // What localize() does: it puts the translation in place, under the English label's id.
        // This translation has a slash, which a label typed in Bloom may not have.
        pageLabel.innerText = "Texte/seul";
        await expect.poll(() => field().value).toBe("Texte/seul");

        await userEvent.click(field());
        await userEvent.keyboard("{Enter}");

        expect(pageLabel.innerText).toBe("Texte/seul");
        expect(pageLabel.getAttribute("data-i18n")).toBe(
            "TemplateBooks.PageLabel.Just Text",
        );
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
