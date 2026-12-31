// What a person sees the first time a newly installed Bloom starts: the license first, then the
// Choose Collection dialog, where they can change Bloom's UI language before anything else, then
// the New Collection wizard, which begins with its welcome page because there is no collection yet
// (NewCollectionWizard.CreateNewCollection). Once the wizard has made the first collection, Bloom
// opens it and asks what it should do about new versions. The test changes the UI language to
// French in the Choose Collection dialog and checks that each of those comes in French.
//
// Automates the manual test "First-Install Wizard Language" (Test Case ID 647, Dokimion's TC218).
// The test reads what the wizard's language chooser shows, but gives the collection its language
// through the call that the chooser makes when a language is picked, as collection-create-after-
// setup.spec.ts does: the case is about the language that each page is in, not about picking one.
//
// Under --e2e Bloom accepts the license for the user and skips the question about new versions, so
// this Bloom runs without --e2e (IChooserLaunchOptions.firstRun). The license dialog and the wizard
// are WinForms windows, which the test reads and drives through UI Automation
// (helpers/licenseDialog.ts, helpers/newCollectionWizard.ts). Without --e2e, each of Bloom's
// dialogs has a browser process of its own, and only the first of them is sure to answer CDP
// (helpers/webPageOverUia.ts). So the test uses CDP only in the first Choose Collection dialog,
// where it changes the language, and reads every page after that through UI Automation, and asks
// Bloom's API from Node.
//
// The wizard makes its collections in the Bloom folder under the real Documents folder of whoever
// runs the test (AUTOMATION-DEBT.md, "The New Collection wizard has no folder of its own under
// `--e2e`"), so the test names its collection uniquely and deletes it at the end.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectOverCdpWithRetry } from "../fixtures/bloomTest";
import {
    LAUNCH_DEADLINE_MS,
    launchBloomIntoChooser,
    launchWithDontDisturb,
    type ILaunchedChooserBloom,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { findPageShowing } from "../helpers/joinTeamCollection";
import { readAndAcceptLicenseDialog } from "../helpers/licenseDialog";
import {
    chooseNewCollectionLanguage,
    newCollectionParentFolder,
    oneLine,
    pressNewCollectionFinish,
    pressNewCollectionNext,
    readNewCollectionWizard,
    readNewCollectionWizardTexts,
    typeNewCollectionName,
    type IWizardBloom,
} from "../helpers/newCollectionWizard";
import {
    clickUiLanguageInChooser,
    getCurrentUiLanguageTag,
} from "../helpers/uiLanguage";
import {
    pressButtonInBloomWindows,
    waitForNamesInBloomWindows,
} from "../helpers/webPageOverUia";

// Without --e2e, the license dialog, the wizard and the question about new versions take the
// developer's keyboard. The test runs where Bloom behaves as it does for a user: on CI, or with
// BLOOM_E2E_DONT_DISTURB=0.
test.skip(
    launchWithDontDisturb(),
    "Bloom's first-run dialogs would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
);

/**
 * Check that the wizard's current page shows the title `pageTitle` and each of `texts`, all in
 * French, and that the wizard's window title and its buttons are in French too: Cancel, and
 * `forward`, its button that goes on (Next, or Finish on the last page). Each text may be part of
 * a longer one (the welcome page shows its three lines as one text). Returns once the page shows
 * them all, or fails naming the texts that it lacks.
 */
async function expectWizardPageInFrench(
    bloom: IWizardBloom,
    pageTitle: string,
    texts: string[],
    forward = "Suivant",
): Promise<void> {
    const wanted = [pageTitle, ...texts, forward, "Annuler"].map(oneLine);
    let shown: string[] = [];
    await expect
        .poll(
            async () => {
                const read = await readNewCollectionWizardTexts(bloom);
                shown = read.texts;
                return {
                    windowTitle: read.title,
                    missing: wanted.filter(
                        (text) => !shown.some((s) => s.includes(text)),
                    ),
                };
            },
            {
                message: `the wizard's page "${pageTitle}" should show its texts in French`,
                timeout: slowed(30000),
            },
        )
        .toEqual({ windowTitle: "Créer une nouvelle collection", missing: [] });
    expect(
        shown,
        `the page title "${pageTitle}" should be the wizard's own title line`,
    ).toContain(oneLine(pageTitle));
}

/**
 * Check that the Bloom `bloomPid` shows, in a page of one of its windows, an element named each of
 * `names` (in French), waiting up to 60 seconds. `what` says what should show them.
 */
async function expectBloomShowsInFrench(
    bloomPid: number,
    names: string[],
    what: string,
): Promise<void> {
    expect(
        await waitForNamesInBloomWindows(bloomPid, names, slowed(60000)),
        `${what} should show these in French, and is missing those listed`,
    ).toEqual([]);
}

test("a newly installed Bloom shows its license first, then lets the user make the first collection in French [Test Case ID 647]", async () => {
    // A cold first launch, a change of UI language, six wizard pages and the opening of the new
    // collection.
    test.setTimeout(LAUNCH_DEADLINE_MS + slowed(8 * 60 * 1000));

    const parent = newCollectionParentFolder();
    const collectionName = `TC647 ${randomUUID().slice(0, 8)}`;
    const collectionFolder = Path.join(parent, collectionName);
    const collectionFile = Path.join(
        collectionFolder,
        `${collectionName}.bloomCollection`,
    );
    expect(
        fs.existsSync(collectionFolder),
        `${collectionFolder} must not exist before the test`,
    ).toBe(false);

    let launched: ILaunchedChooserBloom | undefined;
    let browser: Browser | undefined;
    try {
        let licenseAcceptedBeforeChooser = false;
        await test.step("A newly installed Bloom shows its license before anything else, and goes on once it is accepted", async () => {
            launched = await launchBloomIntoChooser(
                { name: "unused", languages: ["en"] },
                {
                    firstRun: async (bloomPid) => {
                        const license = await readAndAcceptLicenseDialog(
                            bloomPid,
                            LAUNCH_DEADLINE_MS,
                        );
                        expect(
                            license.otherWindows,
                            "nothing else, such as the Choose Collection dialog with its language menu, should show with the license",
                        ).toEqual([]);
                        licenseAcceptedBeforeChooser = true;
                    },
                },
            );
            expect(
                licenseAcceptedBeforeChooser,
                "Bloom should reach the Choose Collection dialog only after the license was accepted",
            ).toBe(true);
        });
        const bloomPid = launched!.bloomPid;
        // The wizard's helpers reach Bloom's API by its port: none of its pages stays open.
        const wizardBloom: IWizardBloom = {
            page: launched!.httpPort,
            bloomPid,
        };

        await test.step("Choose French in the Choose Collection dialog; the dialog comes back in French", async () => {
            // The dialog's browser is Bloom's only one so far, so it answers CDP.
            let chooser: Page | undefined;
            await expect(async () => {
                await browser?.close();
                browser = await connectOverCdpWithRetry(launched!.cdpPort);
                chooser = await findPageShowing(
                    browser,
                    "#uiLanguageMenuButton",
                    slowed(5000),
                );
            }).toPass({ timeout: slowed(90000) });
            await clickUiLanguageInChooser(chooser!, "fr");
            await browser!.close();
            browser = undefined;
            await expect
                .poll(() => getCurrentUiLanguageTag(launched!.httpPort), {
                    message: "Bloom should report French as its UI language",
                    timeout: slowed(60000),
                })
                .toBe("fr");
            await expectBloomShowsInFrench(
                bloomPid,
                [
                    "Ouvrir/Créer des collections",
                    "Créer une nouvelle collection",
                ],
                "the Choose Collection dialog",
            );
        });

        await test.step("Create New Collection opens the wizard on its welcome page, in French", async () => {
            await pressButtonInBloomWindows(
                bloomPid,
                "Créer une nouvelle collection",
                slowed(30000),
            );
            await expect
                .poll(
                    async () =>
                        (await readNewCollectionWizard(wizardBloom)).open,
                    {
                        message: "the New Collection wizard should open",
                        timeout: slowed(60000),
                    },
                )
                .toBe(true);
            await expectWizardPageInFrench(
                wizardBloom,
                "Bienvenue chez Bloom !",
                ["Vous êtes quasiment prêt à créer des livres."],
            );
            await pressNewCollectionNext(wizardBloom, "Bienvenue chez Bloom !");
        });

        await test.step("The language page and its language chooser are in French", async () => {
            await expectWizardPageInFrench(
                wizardBloom,
                "Sélectionner la langue principale applicable à cette collection",
                [],
            );
            // What the chooser shows before anything is typed: its search box, the help beside
            // it, whose two sentences are one element, and the button for a language that is not
            // listed, whose name ends with the tag that such a language gets.
            await expectBloomShowsInFrench(
                bloomPid,
                [
                    "Recherche par nom, code ou pays",
                    "Commencez à taper pour trouver votre langue. Nous disposons d'une liste de presque toutes les langues connues, avec indication des lieux où elles sont parlées et de la manière dont elles s'écrivent.",
                    "Créer une langue non inscrite qaa-x-",
                ],
                "the wizard's language chooser",
            );
            // Give the language through the call that the chooser makes when one is picked.
            await chooseNewCollectionLanguage(wizardBloom, "fr", "français");
            await pressNewCollectionNext(
                wizardBloom,
                "Sélectionner la langue principale applicable à cette collection",
            );
        });

        await test.step("The Font and Script page is in French", async () => {
            await expectWizardPageInFrench(wizardBloom, "Police et écriture", [
                "Ce script s'écrit de droite à gauche comme l'arabe, l'hébreu et l'ourdou",
                "Il faut un espace interligne spécial",
            ]);
            await pressNewCollectionNext(wizardBloom, "Police et écriture");
        });

        await test.step("The location page is in French", async () => {
            await expectWizardPageInFrench(
                wizardBloom,
                "Indiquer l'origine géographique de la langue",
                [
                    "Pays",
                    "Ceux-ci sont facultatifs. Bloom les mettra aux emplacements appropriés sur la page de titre de vos livres.",
                ],
            );
            await pressNewCollectionNext(
                wizardBloom,
                "Indiquer l'origine géographique de la langue",
            );
        });

        await test.step("The name page is in French, and proposes the name in French", async () => {
            await expectWizardPageInFrench(
                wizardBloom,
                "Nom de la Collection",
                ["Comment voulez-vous appeler cette collection ?"],
            );
            expect(
                (await readNewCollectionWizard(wizardBloom)).name,
                "the wizard should propose a name in the French pattern, Livres en {0}",
            ).toBe("Livres en français");
            await typeNewCollectionName(wizardBloom, collectionName);
            await pressNewCollectionNext(wizardBloom, "Nom de la Collection");
        });

        await test.step("The last page is in French, and offers Finish in French", async () => {
            await expectWizardPageInFrench(
                wizardBloom,
                "Prêt à créer une nouvelle collection",
                [
                    `Voilà ! C'est tout ce qu'il nous faut pour commencer avec votre nouvelle collection de « ${collectionName} ».`,
                ],
                "Terminer",
            );
        });

        await test.step("Finish makes the collection; Bloom opens it and asks, in French, what to do about new versions", async () => {
            await pressNewCollectionFinish(wizardBloom, "Terminer");
            await expectBloomShowsInFrench(
                bloomPid,
                [
                    "Mises à Jour du Logiciel",
                    "Que doit faire Bloom lorsqu'une nouvelle version est disponible ?",
                    "Télécharger et installer automatiquement",
                    "M'informer simplement de la nouvelle version",
                ],
                "the question about new versions",
            );
            expect(
                fs.existsSync(collectionFile),
                `the wizard should have made ${collectionFile}`,
            ).toBe(true);
            await pressButtonInBloomWindows(bloomPid, "OK", slowed(30000));
        });

        await test.step("Bloom shows the new collection in French", async () => {
            expect(await getCurrentUiLanguageTag(launched!.httpPort)).toBe(
                "fr",
            );
            await expectBloomShowsInFrench(
                bloomPid,
                ["Autre collection", "Livre simple"],
                "the new collection's workspace",
            );
        });
    } finally {
        // A launch that failed has already stopped its Bloom.
        try {
            await browser?.close();
            await launched?.stop();
        } finally {
            fs.rmSync(collectionFolder, { recursive: true, force: true });
        }
    }
});
