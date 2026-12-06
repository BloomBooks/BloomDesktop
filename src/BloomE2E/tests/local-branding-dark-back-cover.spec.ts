// The Bloom Local branding's words on the outside back cover of a book whose cover is dark
// (BL-9984).
//
// The Bloom Local branding puts its logo and two lines of text ("Published with a Bloom Local
// subscription gifted from SIL Global to: ...") at the bottom of the outside back cover. The
// Paper Comic Book template (US Comic size) keeps its cover black, and Bloom marks such a cover
// with the class darkCoverColor (Book.DetectAndMarkDarkCoverColor). The branding's text must stay
// readable there, in Edit and in every published form, as it is on a light cover.
//
// This measures the contrast between the branding's text colour and the back cover's background
// in the Edit tab. It does not check how the fix gets there: a white back cover (as the Bible for
// Children branding does, BL-13138) or light text on the dark cover both pass.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    kEnterpriseSubscriptionCode,
    setBranding,
} from "../helpers/collectionSettings";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "local-branding-dark-back-cover",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kTitle = "Dark Back Cover";

/** WCAG's least contrast ratio for ordinary text. */
const kLeastContrast = 4.5;

interface IBackCoverColors {
    pageClasses: string;
    background: string;
    text: string;
}

/** Reads the colour of the Bloom Local text and of the background that it is drawn on. */
async function readBackCoverColors(page: Page): Promise<IBackCoverColors> {
    const text = editablePageFrame(page)
        .locator(
            '.bloom-page.outsideBackCover [data-book="outside-back-cover-branding-bottom-html"] .local-text p',
        )
        .first();
    await expect(text).toBeVisible();
    return text.evaluate((el) => {
        // The colour that shows behind the text: the first ancestor with a background that is
        // not transparent.
        let background = "rgb(255, 255, 255)";
        for (
            let e: HTMLElement | null = el as HTMLElement;
            e;
            e = e.parentElement
        ) {
            const color = getComputedStyle(e).backgroundColor;
            if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
                background = color;
                break;
            }
        }
        return {
            pageClasses: (el.closest(".bloom-page") as HTMLElement).className,
            background,
            text: getComputedStyle(el).color,
        };
    });
}

function relativeLuminance(rgb: string): number {
    const parts = rgb.match(/[\d.]+/g);
    if (!parts || parts.length < 3) throw new Error(`Not a colour: ${rgb}`);
    const [r, g, b] = parts.slice(0, 3).map((p) => {
        const c = Number(p) / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test("the Bloom Local branding's text is readable on the black back cover of a Paper Comic Book", async ({
    page,
    step,
}) => {
    let backCoverId = "";
    await step("Make a Paper Comic Book", async () => {
        await makeBookFromTemplate(page, "Paper Comic Book");
        await typeInGroup(page, ".bookTitle", "en", kTitle);
        const pages = await getPages(page);
        backCoverId = pages[pages.length - 1].id;
    });

    await step(
        "Put the collection under the Bloom Local branding",
        async () => {
            await switchTab(page, "collection");
            await selectBook(page, await findBookFolder(page, kTitle));
            await setBranding(page, "Local-Community");
            await switchTab(page, "edit");
            await goToPage(page, backCoverId);
        },
    );

    await step(
        "The branding's text contrasts with the back cover",
        async () => {
            const colors = await readBackCoverColors(page);
            // The template's black cover is what makes this case: check that it still is one.
            expect(colors.pageClasses).toContain("darkCoverColor");
            const ratio = contrastRatio(colors.text, colors.background);
            expect(
                ratio,
                `text ${colors.text} on ${colors.background}`,
            ).toBeGreaterThanOrEqual(kLeastContrast);
        },
    );
});
