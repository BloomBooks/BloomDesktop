// What the "add every page" tests share: reading which pages of the templates installed with Bloom
// the Add Page dialog offers, checked against the template files on disk; adding offered pages one
// by one; and checking that the saved book holds a page made from each.

import { expect, type Page } from "@playwright/test";
import * as Path from "node:path";
import {
    addPageFromDialog,
    getAddPageDialogGroups,
    type IAddPageGroup,
    openAddPageDialog,
} from "./addPageDialog";
import { readPagesOnDisk } from "./bookHtml";
import {
    getFactoryTemplateFolder,
    getPages,
    getShownPageId,
    goToPage,
} from "./bookMaking";
import type { StepFunction } from "./caption";
import { isInsideFolder } from "./files";
import { getPageSize } from "./pageSize";
import { slowed } from "../fixtures/slowMode";

/**
 * The folders of the templates installed with Bloom whose pages Add Page offers to every book.
 * Activity and Games both show under "Games".
 */
export const INSTALLED_TEMPLATES_WITH_PAGES = [
    "Basic Book",
    "Activity",
    "Arithmetic Template",
    "Digital Comic Book",
    "Games",
    "Paper Comic Book",
    "Sign Language",
    "Special",
];

/** One page the dialog offers from a template installed with Bloom. */
export interface IOfferedPage {
    label: string;
    /** The folder of the template book that holds the page. */
    templateBookFolder: string;
    /**
     * The folder name the dialog knows the page's group by. Two templates of one title share a
     * group (Activity and Games are both "Games"), and the group goes by the first one's folder.
     */
    groupFolderName: string;
    /** The id of the template page in the template's own file. */
    templatePageId: string;
}

/** A page a test added: what it was made from, and the id Bloom gave it. */
export interface IAddedPage extends IOfferedPage {
    id: string;
}

/** The pages of the installed templates that an open Add Page dialog offers, read and checked. */
export interface IInstalledTemplateOffer {
    /** The dialog's groups, in order, as the dialog shows them. */
    groups: IAddPageGroup[];
    /** Every page offered from a template installed with Bloom, in the dialog's order. */
    offered: IOfferedPage[];
    /** The folder that holds the templates installed with Bloom. */
    installedTemplatesFolder: string;
    /** For each installed template the dialog shows, by folder name, its page labels on disk. */
    expectedByTemplate: Record<string, string[]>;
}

/** A page label with its line breaks and indentation reduced to single spaces. */
export function oneLine(label: string): string {
    return label.replace(/\s+/g, " ").trim();
}

/** Name an offered page for a step title or a failure: its label and its template's folder. */
export function describeOfferedPage(offered: IOfferedPage): string {
    return `"${oneLine(offered.label)}" (${Path.basename(offered.templateBookFolder)})`;
}

/**
 * Open Add Page for the book being edited and read the pages it offers from the templates
 * installed with Bloom, leaving the dialog open. Checks them against the template files on disk:
 * each installed template the dialog shows must have every one of its template pages for a book
 * of this orientation on offer, in the file's order, and the dialog must show at least
 * `requiredTemplates`.
 *
 * The dialog also lists templates the person has downloaded or made, which differ from machine to
 * machine, so only the pages of the templates in Bloom's own installed folder are read.
 */
export async function readInstalledTemplatePagesOffered(
    page: Page,
    requiredTemplates: string[],
): Promise<IInstalledTemplateOffer> {
    const installedTemplatesFolder = Path.dirname(
        await getFactoryTemplateFolder(page, "Basic Book"),
    );
    // A template can hold a portrait and a landscape page under one label; the dialog offers the
    // one for this book.
    const orientation = (await getPageSize(page)).endsWith("Landscape")
        ? "landscape"
        : "portrait";
    await openAddPageDialog(page);
    const groups = await getAddPageDialogGroups(page);
    // Go by each page's own template folder, not its group's: the dialog groups templates by
    // title, so a downloaded template that shares a title with an installed one has its pages in
    // the same group.
    const offered: IOfferedPage[] = [];
    for (const group of groups)
        for (const offeredPage of group.pages)
            if (
                isInsideFolder(
                    offeredPage.templateBookFolder,
                    installedTemplatesFolder,
                )
            )
                offered.push({
                    label: offeredPage.label,
                    templateBookFolder: offeredPage.templateBookFolder,
                    groupFolderName: Path.basename(group.templateBookFolder),
                    templatePageId: "",
                });
    // The oracle is the template files on disk. Without it a test would pass when the dialog
    // stopped offering a page.
    const labels = (pages: { label: string }[]) =>
        pages.map((p) => oneLine(p.label));
    const expectedByTemplate: Record<string, string[]> = {};
    const offeredByTemplate: Record<string, string[]> = {};
    for (const folder of new Set(offered.map((o) => o.templateBookFolder))) {
        const templatePages = (await readPagesOnDisk(page, folder)).filter(
            (p) =>
                p.isTemplatePage &&
                ["", orientation].includes(p.onlyForOrientation),
        );
        const offeredFromIt = offered.filter(
            (o) => o.templateBookFolder === folder,
        );
        const folderName = Path.basename(folder);
        expectedByTemplate[folderName] = labels(templatePages);
        offeredByTemplate[folderName] = labels(offeredFromIt);
        // The dialog shows a template's pages in the file's order, so the two lists pair up; the
        // comparison below fails when they do not.
        offeredFromIt.forEach((o, i) => {
            o.templatePageId = templatePages[i]?.id ?? "";
        });
    }
    expect(
        offeredByTemplate,
        "Add Page did not offer exactly the template pages that the files of the templates it shows hold",
    ).toEqual(expectedByTemplate);
    // The files cannot say which templates the dialog should show at all, so the caller names them.
    expect(
        Object.keys(offeredByTemplate),
        "Add Page did not offer pages from every template installed with Bloom that has pages to add",
    ).toEqual(expect.arrayContaining(requiredTemplates));
    return { groups, offered, installedTemplatesFolder, expectedByTemplate };
}

/**
 * The installed template pages in the dialog's first group, as "<template folder>: <label>". The
 * first group holds the pages of the book's own template. A template of the person's own with the
 * same title would share that group, so this leaves out pages from anywhere but the installed
 * templates.
 */
export function firstGroupInstalledPages(offer: IInstalledTemplateOffer) {
    return offer.groups[0].pages
        .filter((p) =>
            isInsideFolder(
                p.templateBookFolder,
                offer.installedTemplatesFolder,
            ),
        )
        .map(
            (p) =>
                `${Path.basename(p.templateBookFolder)}: ${oneLine(p.label)}`,
        );
}

/**
 * Add each of `pagesToAdd` through the Add Page dialog, in turn, checking that each gives the book
 * one new page and that Bloom then shows it. The dialog must already be open for the first page;
 * each add closes it. Returns the pages added, with the ids Bloom gave them.
 */
export async function addOfferedPages(
    page: Page,
    step: StepFunction,
    pagesToAdd: IOfferedPage[],
): Promise<IAddedPage[]> {
    const added: IAddedPage[] = [];
    for (const [index, offered] of pagesToAdd.entries()) {
        await step(`Add ${describeOfferedPage(offered)}`, async () => {
            const before = await getPages(page);
            if (index > 0) await openAddPageDialog(page);
            await addPageFromDialog(
                page,
                offered.label,
                offered.groupFolderName,
            );
            const newPages = (await getPages(page)).filter(
                (p) => !before.some((b) => b.id === p.id),
            );
            expect(
                newPages.length,
                `adding ${describeOfferedPage(offered)} should give the book one new page`,
            ).toBe(1);
            expect(
                await getShownPageId(page),
                `after adding ${describeOfferedPage(offered)}, Bloom is not showing the new page`,
            ).toBe(newPages[0].id);
            added.push({ ...offered, id: newPages[0].id });
        });
    }
    return added;
}

/**
 * Leave the page being edited, so that Bloom saves it, and check that the book saved in
 * `bookFolder` holds a page made from each of `added`, in the order they were added.
 */
export async function expectSavedBookHoldsAddedPages(
    page: Page,
    step: StepFunction,
    bookFolder: string,
    added: IAddedPage[],
): Promise<void> {
    await step("Leave the last page, so that Bloom saves it", async () => {
        const cover = (await getPages(page))[0];
        await goToPage(page, cover.id);
    });

    await step(
        "Check the saved book holds a page made from each one, in the order added",
        async () => {
            // A page Bloom adds records, last in its lineage, the id of the template page it was
            // made from. Each page went in after the one before it, so the book has them in the
            // order they were added.
            const expected = added.map(
                (a) =>
                    `${a.id} from ${a.templatePageId} ${describeOfferedPage(a)}`,
            );
            await expect
                .poll(
                    async () => {
                        const saved = await readPagesOnDisk(page, bookFolder);
                        return saved
                            .filter((p) => added.some((a) => a.id === p.id))
                            .map((p) => {
                                const from = added.find((a) => a.id === p.id)!;
                                return `${p.id} from ${p.lineage[p.lineage.length - 1]} ${describeOfferedPage(from)}`;
                            });
                    },
                    {
                        timeout: slowed(60000),
                        message:
                            "the saved book never held the added pages, each made from its template page",
                    },
                )
                .toEqual(expected);
        },
    );
}
