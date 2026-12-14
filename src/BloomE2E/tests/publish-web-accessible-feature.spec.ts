// The "Accessible to the Visually Impaired in <language 1>" row of the Web screen's Features list.
// A book with no image description cannot claim it: the check box is disabled and its tooltip says
// why. Once a picture has a description, the check box is offered, unchecked, and its tooltip says
// what checking it does. Uploading the book with the box unchecked does not mark it accessible on
// Bloom Library; uploading it again with the box checked does, in language 1.
//
// Automates the manual test "Accessible Feature Needs Descriptions" (Test Case ID 176).
//
// The collection's language 1 is French, so that the row names a language that is not the UI's.
// The uploads go to dev.bloomlibrary.org for real, as the test account; see
// upload-sign-language-only-book.spec.ts for how a real-upload test keeps its books apart from
// other runs'. The account's password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without
// it the upload test skips locally and fails on CI.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson, getUiString } from "../helpers/api";
import {
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    getFeaturesOfUploadedBook,
    getLatestUploadBaseUrl,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import { hoverForTooltip } from "../helpers/publish";
import { enableToolForBook } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const L1 = "fr";
const L1_NAME = "French";

test.use({
    collectionSpec: {
        name: "publish-web-accessible-feature",
        languages: [L1, "en"],
    },
});

test.describe.configure({ mode: "serial" });

const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
const DESCRIPTION = "Un petit oiseau est assis sur le toit.";

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Upload Accessible Feature";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

/** The Accessible row of the Web screen's Features list, as a person sees it. */
interface IAccessibleFeature {
    /** The row's label, e.g. "Accessible to the Visually Impaired in French". */
    label: string;
    enabled: boolean;
    checked: boolean;
    tooltip: string;
}

/** The words of the row's label in the UI language, naming language 1. */
async function getAccessibleLabel(page: Page): Promise<string> {
    const label = await getUiString(
        page,
        "PublishTab.AccessibleVisually",
        "Accessible to the Visually Impaired in %0",
    );
    return label.replace("%0", L1_NAME);
}

/**
 * The tooltip the row shows, in the UI language: "none" when the book has no image description,
 * "possible" when it has one. Spaces are collapsed, as the tooltip shows them.
 */
async function getAccessibleTooltipText(
    page: Page,
    which: "none" | "possible",
): Promise<string> {
    const text =
        which === "none"
            ? await getUiString(
                  page,
                  "PublishTab.Feature.Vision.None",
                  "This is disabled because this book does not have any image descriptions in the primary language.",
              )
            : await getUiString(
                  page,
                  "PublishTab.Feature.Vision.Possible",
                  "Select this if you want to list this book as accessible to the visually impaired in the primary language.  This only affects how the book is categorized, it does not affect the content of the book.",
              );
    return text.replace(/\s+/g, " ").trim();
}

/**
 * Read the Accessible row of the Web screen. The tooltip needs a real pointer over the row, which
 * hoverForTooltip gives, after moving the pointer off any earlier tooltip.
 */
async function getAccessibleFeature(page: Page): Promise<IAccessibleFeature> {
    const label = await getAccessibleLabel(page);
    const checkbox = page.getByRole("checkbox", { name: label, exact: true });
    await checkbox.waitFor({ state: "attached", timeout: slowed(30000) });
    const tooltip = await hoverForTooltip(
        page,
        page.getByText(label, { exact: true }).first(),
    );
    return {
        label,
        enabled: await checkbox.isEnabled(),
        checked: await checkbox.isChecked(),
        tooltip: (await tooltip.innerText()).replace(/\s+/g, " ").trim(),
    };
}

/**
 * Wait until the Accessible row is as expected. The row is filled in from requests the screen makes
 * after it shows (language 1's name, whether the book has image descriptions, the saved choice).
 */
async function expectAccessibleFeature(
    page: Page,
    expected: Omit<IAccessibleFeature, "label">,
    message: string,
): Promise<void> {
    const label = await getAccessibleLabel(page);
    await expect
        .poll(() => getAccessibleFeature(page), {
            timeout: slowed(30000),
            message,
        })
        .toEqual({ label, ...expected });
}

/** The features that mark a book accessible to the visually impaired, as an upload records them. */
function blindFeatures(features: string[]): string[] {
    return features.filter(
        (feature) => feature === "blind" || feature.startsWith("blind:"),
    );
}

test.describe("the Accessible feature on Publish: Web", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("is disabled until a picture has a description in language 1, then offered unchecked [Test Case ID 176]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        const bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        // Before the title is typed: the title renames the book's folder.
        await enableToolForBook(page, bookFolder, "imageDescription");
        await goToPage(page, (await getPages(page))[0].id);
        await typeInGroup(page, ".bookTitle", L1, BOOK_TITLE);
        const [contentPage] = await getContentPages(page);
        await goToPage(page, contentPage.id);
        await chooseImageFile(page, PICTURE);

        await openPublishToWeb(page);
        await expectAccessibleFeature(
            page,
            {
                enabled: false,
                checked: false,
                tooltip: await getAccessibleTooltipText(page, "none"),
            },
            `With a picture but no image description, the Accessible row should name ${L1_NAME}, be disabled and unchecked, and say why.`,
        );
        // The row is also disabled while the screen is still asking Bloom whether the book has an
        // image description. Bloom's own answer shows the disabled row is the settled one.
        expect(
            await apiGetJson<boolean>(page, "publish/visuallyImpairedEnabled"),
            "Bloom should say the Accessible feature is unavailable for a book with no image description.",
        ).toBe(false);

        await switchTab(page, "edit");
        await goToPage(page, contentPage.id);
        await openImageDescriptionTool(page);
        await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);

        await openPublishToWeb(page);
        await expectAccessibleFeature(
            page,
            {
                enabled: true,
                checked: false,
                tooltip: await getAccessibleTooltipText(page, "possible"),
            },
            "Once the picture has a description in language 1, the Accessible row should be offered, unchecked, with a tooltip that says what checking it does.",
        );
    });

    test("an upload marks the book accessible in language 1 only when the box is checked [Test Case ID 176]", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        // Two real uploads.
        test.setTimeout(slowed(600000));
        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        // A copyright, which an upload needs, through Publish: Web's "Click to fix".
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        await openPublishToWeb(page);
        await acceptAllAgreements(page);

        // ---- Uploaded with the box unchecked: not marked accessible --------------------------------
        await expectAccessibleFeature(
            page,
            {
                enabled: true,
                checked: false,
                tooltip: await getAccessibleTooltipText(page, "possible"),
            },
            "sanity check: the previous test left the Accessible box offered and unchecked",
        );
        await uploadBookForReal(page);
        const books = await findBooksUploadedBy(login, BOOK_TITLE);
        expect(
            books.map((book) => book.title),
            "The sandbox should have the one book this run uploaded.",
        ).toEqual([BOOK_TITLE]);
        const firstFeatures = await getFeaturesOfUploadedBook(
            await getLatestUploadBaseUrl(books[0]),
        );
        expect(
            blindFeatures(firstFeatures),
            `Uploaded with the Accessible box unchecked, the book should not be marked accessible to the visually impaired. Its features: ${firstFeatures.join(", ")}`,
        ).toEqual([]);

        // ---- Uploaded again with the box checked: accessible in language 1 -------------------------
        await page
            .getByRole("checkbox", {
                name: await getAccessibleLabel(page),
                exact: true,
            })
            .check();
        await expectAccessibleFeature(
            page,
            {
                enabled: true,
                checked: true,
                tooltip: await getAccessibleTooltipText(page, "possible"),
            },
            "The Accessible box should stay checked once clicked.",
        );
        await uploadBookForReal(page);
        const [book] = await findBooksUploadedBy(login, BOOK_TITLE);
        const secondFeatures = await getFeaturesOfUploadedBook(
            await getLatestUploadBaseUrl(book),
        );
        expect(
            blindFeatures(secondFeatures),
            `Uploaded with the Accessible box checked, the book should be marked accessible to the visually impaired in ${L1}. Its features: ${secondFeatures.join(", ")}`,
        ).toEqual(["blind", `blind:${L1}`]);
    });
});
