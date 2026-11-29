// The ePUB screen's Book Metadata dialog lets a person fill in what Bloom cannot work out for itself
// (the author, the reading level, the subjects, the accessibility claims), and shows what it can
// (the name, the language, the number of pages, the license). The ePUB that Bloom makes carries
// all of it in its package document (content/content.opf), which is where a reader app finds the
// author and the rest.
//
// Automates the manual test "Book Metadata In ePUB" (Test Case ID 254): fill in every blank of the
// dialog and check that each value is in the ePUB's content.opf.
//
// The ePUB is read from the ePUB screen's preview, which stages the very files that Save... zips.
// Save... itself opens the operating system's save dialog, which no test can answer.

import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    bookMetadataCheckbox,
    bookMetadataField,
    chooseBookMetadataA11yLevel,
    chooseBookMetadataSubject,
    clickBookMetadataOk,
    getBookMetadataCheckboxLabels,
    getBookMetadataSubjectCodes,
    getBookMetadataValue,
    getEpubPackageMetadataEntries,
    type IEpubMetadataEntry,
    openBookMetadataDialog,
    openEpubPublishScreen,
    readEpubPreviewPackage,
    showEpubPreview,
} from "../helpers/epubPublish";

test.use({
    collectionSpec: {
        name: "epub-book-metadata",
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The title typed on the front cover, which Book Metadata shows as the book's name. */
const TITLE = "The Hen Who Counted";

/** What the test types in each text box of the dialog, by the key Bloom gives the box. */
const TYPED = {
    author: "Wanjiru Kamau",
    summary: "A hen counts her chicks every evening.",
    typicalAgeRange: "4-7",
    level: "Level 2: first sentences",
    a11yCertifier: "Nairobi Accessible Books Review",
};

/**
 * Two top-level Thema subjects, by code and label (ThemaData.json), in the order Bloom keeps them:
 * by code. The test ticks them in the other order. Only top-level subjects can be reached in the
 * chooser for now (BL-17241).
 */
const SUBJECTS = [
    { code: "A", label: "The Arts" },
    { code: "F", label: "Fiction & Related items" },
];

test("every value of the Book Metadata dialog is in the ePUB's content.opf [Test Case ID 254]", async ({
    page,
    step,
}) => {
    test.setTimeout(300000);
    let contentPageCount = 0;

    await step(
        "Make a book with a title and open the ePUB screen",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await goToPage(page, (await getPages(page))[0].id);
            await typeInGroup(page, ".bookTitle", "en", TITLE);
            // Give the book a page of text, so that it has a numbered page that the ePUB keeps.
            await addPage(page, "Just Text");
            await goToPage(page, (await getContentPages(page))[0].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                "The hen counts her chicks.",
            );
            contentPageCount = (await getContentPages(page)).length;
            for (const key of [
                ...Object.keys(TYPED),
                "a11yLevel",
                "hazards",
                "a11yFeatures",
            ])
                expect(
                    await getBookMetadataValue(page, key),
                    `A new book should start with no ${key}, or the checks below prove nothing.`,
                ).toBe("");
            expect(
                await getBookMetadataSubjectCodes(page),
                "A new book should start with no subjects, or the checks below prove nothing.",
            ).toEqual([]);
            await openEpubPublishScreen(page);
        },
    );

    const checkboxLabels = await getBookMetadataCheckboxLabels(page);
    const levelAA = await getUiString(
        page,
        "BookMetadata.a11yLevelAA",
        "Level AA conformance",
    );

    await step(
        "Fill in every blank of Book Metadata and click OK",
        async () => {
            await openBookMetadataDialog(page);
            for (const [key, text] of Object.entries(TYPED)) {
                const field = bookMetadataField(page, key);
                await expect(
                    field,
                    `Book Metadata's ${key} box should start empty.`,
                ).toHaveValue("");
                await field.fill(text);
            }
            for (const subject of [...SUBJECTS].reverse())
                await chooseBookMetadataSubject(page, subject.label);
            // Close the tree of subjects, which covers the rows below it, by clicking outside it.
            await page
                .locator(".bookMetadataDialog .MuiDialogTitle-root")
                .click();
            await expect(
                page.locator(
                    ".bookMetadataDialog .subjectChooser .dropdown-content",
                ),
                "The tree of subjects should close on a click outside it.",
            ).toHaveCount(0);
            await chooseBookMetadataA11yLevel(page, levelAA);
            // A hazard box goes from "not said" to "no hazard" to "hazard" to "not said".
            const flashing = bookMetadataCheckbox(
                page,
                checkboxLabels.flashingHazard,
            );
            await flashing.click();
            await flashing.click();
            await expect(
                flashing,
                "Two clicks should leave Flashing Hazard ticked.",
            ).toBeChecked();
            const motion = bookMetadataCheckbox(
                page,
                checkboxLabels.motionSimulationHazard,
            );
            await motion.click();
            await expect(
                motion,
                "One click should leave Motion Simulation Hazard saying there is none.",
            ).not.toBeChecked();
            await expect(
                motion,
                "One click should take Motion Simulation Hazard off 'not said'.",
            ).toHaveAttribute("data-indeterminate", "false");
            for (const feature of ["alternativeText", "signLanguage"]) {
                const box = bookMetadataCheckbox(page, checkboxLabels[feature]);
                await box.check();
            }
            await clickBookMetadataOk(page);
            await expect
                .poll(() => getBookMetadataValue(page, "a11yFeatures"), {
                    timeout: 15000,
                    message: "Bloom never saved what Book Metadata held.",
                })
                .not.toBe("");
        },
    );

    await step("Bloom keeps every value of the dialog", async () => {
        for (const [key, text] of Object.entries(TYPED))
            expect(
                await getBookMetadataValue(page, key),
                `Bloom should keep the ${key} typed in Book Metadata.`,
            ).toBe(text);
        expect(
            await getBookMetadataSubjectCodes(page),
            "Bloom should keep the subjects chosen in Book Metadata.",
        ).toEqual(SUBJECTS.map((subject) => subject.code));
        expect(await getBookMetadataValue(page, "a11yLevel")).toBe("wcag-aa");
        expect(
            (await getBookMetadataValue(page, "hazards")).split(",").sort(),
        ).toEqual(["flashingHazard", "noMotionSimulationHazard"]);
        expect(
            (await getBookMetadataValue(page, "a11yFeatures"))
                .split(",")
                .sort(),
        ).toEqual(["alternativeText", "signLanguage"]);
    });

    await step(
        "The ePUB's content.opf carries every value of Book Metadata",
        async () => {
            const shown = {
                name: await getBookMetadataValue(page, "name"),
                inLanguage: await getBookMetadataValue(page, "inLanguage"),
                license: await getBookMetadataValue(page, "License"),
            };
            expect(
                shown.name,
                "Book Metadata should show the title typed on the cover as the book's name.",
            ).toBe(TITLE);
            await showEpubPreview(page);
            const entries = await getEpubPackageMetadataEntries(
                page,
                await readEpubPreviewPackage(page),
            );

            // What the dialog only shows.
            expect(
                texts(entries, "dc:title"),
                "The ePUB's title should be the name Book Metadata shows.",
            ).toEqual([shown.name]);
            expect(
                texts(entries, "dc:language"),
                "The ePUB's language should be the one Book Metadata shows.",
            ).toEqual([shown.inLanguage]);
            // Book Metadata counts the pages of the book as it is edited, whose front matter has a
            // page that counts but shows no number, while the ePUB is made with Device front
            // matter (EpubMaker's MakeDeviceXmatterTempBook), which has none: so the ePUB's count
            // is its own, the book's one content page.
            expect(
                metaTexts(entries, "schema:numberOfPages"),
                "The ePUB's number of pages should be its numbered pages: the book's one page of text.",
            ).toEqual([String(contentPageCount)]);
            expect(
                texts(entries, "dc:rights"),
                "The ePUB's rights should be the license Book Metadata shows.",
            ).toEqual([shown.license]);

            // What the test filled in.
            const creators = entries.filter(
                (entry) => entry.name === "dc:creator",
            );
            expect(
                creators.map((entry) => [entry.id, entry.text]),
                "The ePUB should have one creator, the author typed in Book Metadata.",
            ).toEqual([["author", TYPED.author]]);
            expect(
                texts(entries, "dc:description"),
                "The ePUB's description should be the summary typed in Book Metadata.",
            ).toEqual([TYPED.summary]);
            expect(
                metaTexts(entries, "schema:typicalAgeRange"),
                "The ePUB's typical age range should be the one typed in Book Metadata.",
            ).toEqual([TYPED.typicalAgeRange]);
            expect(
                metaTexts(entries, "dcterms:educationLevel"),
                "The ePUB's education level should be the reading level typed in Book Metadata.",
            ).toEqual([TYPED.level]);
            expect(
                metaTexts(entries, "a11y:certifiedBy"),
                "The ePUB should name the certifier typed in Book Metadata.",
            ).toEqual([TYPED.a11yCertifier]);
            expect(
                subjectsOf(entries),
                "The ePUB should have each subject chosen in Book Metadata, with its Thema code.",
            ).toEqual(
                SUBJECTS.map((subject) => ({
                    label: subject.label,
                    authority: "https://ns.editeur.org/thema/",
                    term: subject.code,
                })),
            );
            expect(
                entries
                    .filter(
                        (entry) =>
                            entry.name === "link" &&
                            entry.rel === "dcterms:conformsTo",
                    )
                    .map((entry) => entry.href),
                "The ePUB should claim the accessibility level chosen in Book Metadata.",
            ).toEqual([
                "http://www.idpf.org/epub/a11y/accessibility-20170105.html#wcag-aa",
            ]);
            expect(
                metaTexts(entries, "schema:accessibilityHazard").sort(),
                "The ePUB's hazards should be the ones set in Book Metadata, and nothing 'unknown'.",
            ).toEqual(["flashingHazard", "noMotionSimulationHazard"]);
            const features = metaTexts(entries, "schema:accessibilityFeature");
            for (const feature of ["alternativeText", "signLanguage"])
                expect(
                    features,
                    `The ePUB's accessibility features should include ${feature}, ticked in Book Metadata.`,
                ).toContain(feature);
        },
    );

    await step("Book Metadata shows what was filled in", async () => {
        await openBookMetadataDialog(page);
        for (const [key, text] of Object.entries(TYPED))
            await expect(
                bookMetadataField(page, key),
                `Book Metadata should show the ${key} typed before.`,
            ).toHaveValue(text);
        await expectChecked(page, checkboxLabels.flashingHazard, true);
        await expectChecked(page, checkboxLabels.motionSimulationHazard, false);
        await expectChecked(page, checkboxLabels.alternativeText, true);
        await expectChecked(page, checkboxLabels.signLanguage, true);
    });
});

/** The texts of the package's Dublin Core entries named `name`, such as "dc:title". */
function texts(entries: IEpubMetadataEntry[], name: string): string[] {
    return entries
        .filter((entry) => entry.name === name && !entry.refines)
        .map((entry) => entry.text);
}

/** The texts of the package's <meta> entries with the property `property`. */
function metaTexts(entries: IEpubMetadataEntry[], property: string): string[] {
    return entries
        .filter(
            (entry) =>
                entry.name === "meta" &&
                entry.property === property &&
                !entry.refines,
        )
        .map((entry) => entry.text);
}

/** Each dc:subject of the package with the authority and term that refine it. */
function subjectsOf(
    entries: IEpubMetadataEntry[],
): { label: string; authority?: string; term?: string }[] {
    return entries
        .filter((entry) => entry.name === "dc:subject")
        .map((subject) => {
            const refining = (property: string) =>
                entries.find(
                    (entry) =>
                        entry.refines === `#${subject.id}` &&
                        entry.property === property,
                )?.text;
            return {
                label: subject.text,
                authority: refining("epub32:authority"),
                term: refining("epub32:term"),
            };
        });
}

/** Expect a Book Metadata check box to be ticked (true) or to say "none" (false), not "not said". */
async function expectChecked(
    page: Page,
    label: string,
    checked: boolean,
): Promise<void> {
    const box = bookMetadataCheckbox(page, label);
    if (checked)
        await expect(
            box,
            `Book Metadata should show "${label}" ticked.`,
        ).toBeChecked();
    else {
        await expect(
            box,
            `Book Metadata should show "${label}" unticked.`,
        ).not.toBeChecked();
        await expect(
            box,
            `Book Metadata should show "${label}" as set, not left unsaid.`,
        ).toHaveAttribute("data-indeterminate", "false");
    }
}
