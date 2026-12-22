import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../utils/reactRender";
import { BloomTooltip } from "./BloomToolTip";
import theOneLocalizationManager from "../lib/localizationManager/localizationManager";

// The answer that Bloom gives to a request for a translation, as
// asyncGetTextAndSuccessInfo hands it to its done() callback.
type TranslationAnswer = { success: boolean; text: string };

let renderedContainer: HTMLDivElement | undefined;

// Makes every request for a translation wait until the test releases it, as a busy Bloom does.
// Returns a function that answers each waiting request with the given text.
function holdBackTranslations(): (answerText: string) => void {
    const waiting: ((answer: TranslationAnswer) => void)[] = [];
    // getLocalization only calls done() on what this returns, so the mock has nothing else.
    const heldBackRequest = () => ({
        done: (callback: (answer: TranslationAnswer) => void) => {
            waiting.push(callback);
        },
    });
    vi.spyOn(
        theOneLocalizationManager,
        "asyncGetTextAndSuccessInfo",
    ).mockImplementation(
        heldBackRequest as unknown as typeof theOneLocalizationManager.asyncGetTextAndSuccessInfo,
    );
    return (answerText: string) => {
        if (waiting.length === 0) {
            throw new Error(
                "The tip never asked Bloom for its translation, so the test cannot release the answer.",
            );
        }
        act(() => {
            waiting.forEach((callback) =>
                callback({ success: true, text: answerText }),
            );
        });
    };
}

afterEach(() => {
    if (renderedContainer) {
        unmountRoot(renderedContainer);
        renderedContainer.remove();
        renderedContainer = undefined;
    }
    vi.restoreAllMocks();
});

describe("BloomTooltip", () => {
    it("shows a tip's English while Bloom has not answered, then the translation", () => {
        const releaseTranslation = holdBackTranslations();
        const container = document.createElement("div");
        document.body.appendChild(container);
        renderedContainer = container;

        act(() => {
            renderRoot(
                <BloomTooltip
                    id="tipUnderTest"
                    open={true}
                    tip={{
                        l10nKey: "EditTab.Toolbox.CanvasTool.Table",
                        english:
                            "A table whose cells can hold text or pictures",
                    }}
                >
                    <span>palette item</span>
                </BloomTooltip>,
                container,
            );
        });
        // MUI puts the open tooltip in a portal on document.body.
        const tooltip =
            document.body.querySelector<HTMLElement>('[role="tooltip"]');
        if (!tooltip) {
            throw new Error(
                "The tooltip did not open, so its text cannot be read.",
            );
        }

        expect(tooltip.textContent).toBe(
            "A table whose cells can hold text or pictures",
        );

        releaseTranslation("translated wording");
        expect(tooltip.textContent).toBe("translated wording");
    });
});
