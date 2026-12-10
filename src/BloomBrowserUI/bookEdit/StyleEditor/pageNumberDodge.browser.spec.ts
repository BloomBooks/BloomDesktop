// Runs in the browser vitest project: getPageNumberRect reads the layout of a ::after box,
// which jsdom does not do.
import { afterEach, describe, expect, it } from "vitest";
import { getPageNumberRect, IRect } from "./pageNumberDodge";

let host: HTMLElement | undefined;

/** A page with a page number drawn the way pageNumbers.less draws it, with the given CSS for it. */
function makePage(pageClasses: string, afterCss: string): HTMLElement {
    host = document.createElement("div");
    host.innerHTML = `<style>
        .bloom-page { position: absolute; left: 100px; top: 50px; width: 400px; height: 300px; border: 1px solid black; }
        .numberedPage::after { content: attr(data-page-number); position: absolute; font-size: 16px; line-height: 20px; ${afterCss} }
    </style>
    <div class="bloom-page ${pageClasses}" data-page-number="7"></div>`;
    document.body.appendChild(host);
    return host.querySelector(".bloom-page") as HTMLElement;
}

/** The page number's box, failing the test if there is none. */
function pageNumberRectOf(page: HTMLElement, scale: number): IRect {
    const r = getPageNumberRect(page, scale);
    if (!r) throw new Error("getPageNumberRect found no page number");
    return r;
}

afterEach(() => {
    host?.remove();
    host = undefined;
});

describe("getPageNumberRect", () => {
    it("finds a number placed by left and bottom", () => {
        const page = makePage("numberedPage", "left: 10px; bottom: 15px;");
        const pageRect = page.getBoundingClientRect();
        expect(
            pageRect.left,
            "sanity check: the page is where the CSS puts it",
        ).toBe(100);

        const r = pageNumberRectOf(page, 1);

        // The page's 1px border puts its padding box 1px in from its outer edge.
        expect(r.left).toBe(100 + 1 + 10);
        expect(r.bottom).toBe(50 + 1 + 300 - 15);
        expect(r.bottom - r.top).toBe(20);
        expect(r.right).toBeGreaterThan(r.left);
    });

    it("finds a number placed by right and given a width, like the circled numbers", () => {
        const page = makePage(
            "numberedPage",
            "right: 20px; bottom: 5px; width: 33px; height: 33px;",
        );

        const r = pageNumberRectOf(page, 1);

        expect(r.right).toBe(100 + 1 + 400 - 20);
        expect(r.left).toBe(100 + 1 + 400 - 20 - 33);
        expect(r.bottom).toBe(50 + 1 + 300 - 5);
    });

    it("includes the padding and border of a circled number", () => {
        const page = makePage(
            "numberedPage",
            "left: 10px; bottom: 5px; width: 15px; height: 15px; padding: 4px; border: 2px solid black;",
        );

        const r = pageNumberRectOf(page, 1);

        expect(r.left).toBe(100 + 1 + 10);
        expect(r.right - r.left).toBe(15 + 2 * 4 + 2 * 2);
        expect(r.bottom - r.top).toBe(15 + 2 * 4 + 2 * 2);
        expect(r.bottom).toBe(50 + 1 + 300 - 5);
    });

    it("finds a number centred with auto margins in the middle, not at the left", () => {
        const page = makePage(
            "numberedPage",
            "left: 0; right: 0; bottom: 5px; width: 40px; margin: 0 auto;",
        );

        const r = pageNumberRectOf(page, 1);

        expect(r.left).toBe(100 + 1 + (400 - 40) / 2);
        expect(r.right).toBe(100 + 1 + (400 + 40) / 2);
    });

    it("finds nothing on a page that is not numbered", () => {
        const page = makePage("", "left: 10px; bottom: 15px;");
        expect(getPageNumberRect(page, 1)).toBeUndefined();
    });

    it("finds nothing when the page number is hidden", () => {
        const page = makePage(
            "numberedPage",
            "left: 10px; bottom: 15px; display: none;",
        );
        expect(getPageNumberRect(page, 1)).toBeUndefined();
    });

    it("scales the number's offsets by the page's zoom", () => {
        const page = makePage("numberedPage", "left: 10px; bottom: 15px;");
        page.style.transformOrigin = "0 0";
        page.style.transform = "scale(2)";

        const r = pageNumberRectOf(page, 2);

        expect(r.left).toBe(100 + 2 * (1 + 10));
        expect(r.bottom).toBe(50 + 2 * (1 + 300 - 15));
        expect(r.bottom - r.top).toBe(40);
    });
});
