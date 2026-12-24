import OverflowChecker, { kMaxBoxesToCheck } from "./OverflowChecker";

// One text box whose text does not fit. C# reads these as OverflowingBox (PageTextFit.cs).
interface ITextBoxThatDoesNotFit {
    lang: string;
    // The start of the text, to recognize the box by.
    textStart: string;
    // True if the box itself runs past what contains it (a pane or the margin), rather than its text
    // running past the box.
    boxRunsPastItsContainer: boolean;
}

// Whether the text on one page fits. C# reads this as PageTextFit.
export interface IPageTextFit {
    boxes: ITextBoxThatDoesNotFit[];
    // True if this page's layout lets the reader scroll the text, as phone layouts do.
    readerCanScroll: boolean;
    // Why we can't say whether the text fits; undefined if we can.
    notCheckedBecause?: string;
}

// Check every text box that shows on the page, just as the Edit tab does, and say which do not fit.
//
// This puts the Edit tab's overflow marks on the page, and may resize canvas elements. So the
// off-screen capture calls it only after it has gathered the content to save.
//
// An empty box can be marked too, when its pane is lower than a line of text. We leave that out,
// since no words are lost.
export function findTextThatDoesNotFit(page: HTMLElement): IPageTextFit {
    const boxes = Array.from(
        page.querySelectorAll<HTMLElement>(
            ".bloom-editable.bloom-visibility-code-on",
        ),
    );
    if (boxes.length > kMaxBoxesToCheck) {
        return {
            boxes: [],
            readerCanScroll: false,
            notCheckedBecause: `Bloom does not check pages with more than ${kMaxBoxesToCheck} text boxes`,
        };
    }
    OverflowChecker.AdjustSizeOrMarkOverflowOfAll(boxes);
    return {
        boxes: boxes
            .filter(
                (box) =>
                    box.matches(".overflow, .thisOverflowingParent") &&
                    box.textContent?.trim(),
            )
            .map((box) => ({
                lang: box.getAttribute("lang") ?? "",
                textStart: startOfText(box.textContent ?? ""),
                boxRunsPastItsContainer: box.classList.contains(
                    "thisOverflowingParent",
                ),
            })),
        readerCanScroll: !page.classList.contains("pageOverflows"),
    };
}

// The first words of some text, on one line.
function startOfText(text: string): string {
    return text.replace(/\s+/g, " ").trim().substring(0, 60);
}
