// Pasting plain text that looks like broken markup into a text box shows exactly the text that was
// pasted. Nothing in it is taken for a tag: no element appears, the "&" stays, the page saves with
// that text in it, and a Bloom started again shows it from the saved book.
// Automates the manual test "Paste Invalid XML" (Test Case ID 681).
//
// The text arrives as a person's would who copied it in another program: as plain text on Bloom's
// clipboard, pasted through the page's own paste handling (pasteTextInGroup).

import { expect, test } from "../fixtures/bloomTest";
import { readBook } from "../helpers/bookHtml";
import {
    addPage,
    clickInGroup,
    editBook,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    pasteTextInGroup,
} from "../helpers/bookMaking";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-invalid-xml", languages: ["en"] },
});

const L1 = "en";
const GROUP = ".bloom-translationGroup";
/** The text the manual case pastes: a tag that is never closed, a stray "&", and a wrong end tag. */
const INVALID_XML = "<div>blah&</notdiv>";

test("pasting invalid XML into a text box shows just the raw text that was pasted [Test Case ID 681]", async ({
    page,
    bloomApp,
    step,
}) => {
    let bookFolder = "";
    await step("Make a book with two pages of text", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 2);
    });
    const [pastePage, otherPage] = await getContentPages(page);

    await step("Paste the invalid XML into the text box", async () => {
        await goToPage(page, pastePage.id);
        const box = await clickInGroup(page, GROUP, L1);
        // Sanity check: the box starts empty, so whatever it holds next came from the paste.
        await expect(box).toHaveText("", { useInnerText: true });
        // pasteTextInGroup returns only once the box shows exactly the pasted text.
        await pasteTextInGroup(page, GROUP, L1, INVALID_XML);
    });

    await step(
        "Check that the box shows the raw text, not markup",
        async () => {
            const box = await clickInGroup(page, GROUP, L1);
            await expect(box).toHaveText(INVALID_XML, { useInnerText: true });
            await expect(
                box.locator("div, notdiv"),
                "Part of the pasted text was taken for a tag.",
            ).toHaveCount(0);
        },
    );

    await step(
        "Leave the page, and check that the saved book holds the raw text",
        async () => {
            await goToPage(page, otherPage.id);
            // readBook joins the texts of the page's boxes with " | "; one of them must be the
            // pasted text, whole. Markup taken from it would have left only "blah&".
            await expect
                .poll(
                    async () =>
                        (
                            (await readBook(page, bookFolder)).pages.find(
                                (p) => p.id === pastePage.id,
                            )?.text ?? "(no such page in the saved book)"
                        ).split(" | "),
                    {
                        message:
                            "The saved page should hold the pasted text as text.",
                        timeout: slowed(15000),
                    },
                )
                .toContain(INVALID_XML);
        },
    );

    await step(
        "Come back to the page, and check that it still shows the raw text",
        async () => {
            await goToPage(page, pastePage.id);
            const box = await clickInGroup(page, GROUP, L1);
            await expect(box).toHaveText(INVALID_XML, { useInnerText: true });
            await expect(box.locator("div, notdiv")).toHaveCount(0);
        },
    );

    await step(
        "Start Bloom again, open the book, and check that the page still shows the raw text",
        async () => {
            // The file already holds the text (checked above), so stopping Bloom loses nothing.
            // The new Bloom reads the book from that file, through its own book loader.
            const shell = await bloomApp.restart();
            await editBook(shell, bookFolder);
            await goToPage(shell, pastePage.id);
            const box = await clickInGroup(shell, GROUP, L1);
            await expect(box).toHaveText(INVALID_XML, { useInnerText: true });
            await expect(box.locator("div, notdiv")).toHaveCount(0);
        },
    );
});
