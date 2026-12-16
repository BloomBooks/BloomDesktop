// "Paste Image Credits" in a book whose pictures, on different pages, all have the same credit.
// Automates the manual test "Image Credits All Same" (Test Case ID 274).
//
// The link at the end of the hint bubble of the title page's contributions box collects the
// credits of every picture in the book (ImageApi.HandleCopyImageCreditsForWholeBook). When the
// pictures have different credits, each credit names the pages it covers ("Images on pages 1-2
// by ..."); when every picture has the same credit, Bloom writes it once as "Images by {0}." and
// names no page (ImageApi.CollectFormattedCredits). So two different pictures on two content
// pages, given the same copyright holder, must paste as one line that mentions no page.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    expectImageInfoButton,
    imageInfoButton,
    pictureCanvasOf,
} from "../helpers/canvasElements";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import { realClick } from "../helpers/realClick";
import {
    getOriginalContributions,
    goToTitlePage,
    pasteImageCredits,
} from "../helpers/titlePage";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "paste-image-credits-same-credit",
        languages: ["en"],
    },
});

/** The path of a picture in the suite's fixtures/images folder. */
function fixtureImage(name: string): string {
    return Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );
}

// Two different pictures, so that the book holds two image files, each with its own credits, and
// the single line can only come from Bloom finding that the credits are the same. Neither file
// has credits of its own.
const kPictures = ["bird.png", "blue-square.png"];

// The copyright holder both pictures get. Unusual enough that finding it cannot be a coincidence.
const kHolder = "Kingfisher Pictures";

/** The picture on the content page being edited. */
function contentPicture(page: Parameters<typeof editablePageFrame>[0]) {
    return editablePageFrame(page).locator(FIRST_IMAGE).first();
}

test("Paste Image Credits names no page when every picture has the same credit [Test Case ID 274]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));

    // The Copyright and License dialog's fields and buttons are found by their English wording,
    // and a freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    await step(
        `Make a Basic Book with ${kPictures.length} picture pages`,
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image", kPictures.length);
        },
    );

    const contentPages = await getContentPages(page);
    expect(
        contentPages,
        `Sanity check: the book should have ${kPictures.length} content pages.`,
    ).toHaveLength(kPictures.length);

    for (const [index, picture] of kPictures.entries()) {
        await step(
            `Put ${picture} on content page ${index + 1} and give it the copyright holder "${kHolder}"`,
            async () => {
                await goToPage(page, contentPages[index].id);
                await chooseImageFile(page, fixtureImage(picture));
                const pictureBox = pictureCanvasOf(contentPicture(page));
                // A picture with no copyright gets the red "missing information" button, which
                // always shows; that is the button a person clicks.
                await expectImageInfoButton(
                    page,
                    { showing: true, missingInfo: true },
                    `${picture}, which has no copyright yet, does not show the red image information button.`,
                    pictureBox,
                );
                await realClick(imageInfoButton(page, pictureBox));
                await setCopyrightHolder(page, kHolder);
                await expect
                    .poll(
                        async () =>
                            contentPicture(page).evaluate(
                                (img) =>
                                    img.getAttribute("data-copyright") ?? "",
                            ),
                        {
                            timeout: slowed(30000),
                            message: `OK in the Copyright and License dialog did not put the copyright on ${picture}.`,
                        },
                    )
                    .toContain(kHolder);
            },
        );
    }

    let credits: string[] = [];
    await step('Click "Paste Image Credits" on the title page', async () => {
        await goToTitlePage(page);
        expect(
            await getOriginalContributions(page),
            "The title page's contributions box should start empty.",
        ).toEqual([]);
        await pasteImageCredits(page);
        credits = await getOriginalContributions(page);
    });

    await step(
        "Check that the credits are one line that names no page",
        async () => {
            expect(
                credits,
                "Every picture has the same credit, so Bloom should paste exactly one line of credits, with nothing missing.",
            ).toHaveLength(1);
            const [credit] = credits;
            // Bloom writes "Images by {0}." when every credited picture has the same credit.
            expect(credit).toMatch(/^Images by /);
            expect(credit).toContain(kHolder);
            expect(
                credit,
                "Credits that every picture shares should not list any page.",
            ).not.toMatch(/\bpages?\b/i);
        },
    );
});
