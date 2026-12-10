// Bloom's own part of manual Test Case ID 689, "Dutch Locale Install Error": on a Windows that is in
// a language that Bloom has no translation for (Dutch), Bloom starts without an error and asks
// which language to show its UI in.
//
// Bloom asks for the UI language that the user chose, or, when they never chose one, for the
// language of Windows (GetDesiredUiLanguage in Program.cs). When Bloom has no translation for it,
// L10NSharp shows its "Choose a Language" box while Bloom starts (LocalizationManagerWinforms.
// Create), and Bloom goes on in the language that the user picks there. A test cannot put Windows
// in Dutch for one process, so this test starts Bloom with Dutch saved as the user's UI language,
// which takes Bloom down the same path from the request for Dutch onwards. It then checks that the
// box names Dutch, that Bloom starts in the language picked there, and that a Bloom started again
// does not ask again.
//
// The case's other steps stay manual: running the installer on a Windows in Dutch, and Bloom's
// first start with Windows itself in Dutch (the step from the Windows language to the request for
// Dutch).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getCurrentUiLanguageTag } from "../helpers/uiLanguage";
import { putSavedUserSetting } from "../helpers/userSettings";
import {
    answerLanguageChooserOfNextBloom,
    type ILanguageChooser,
} from "../helpers/winformsLanguageChooser";

test.use({
    collectionSpec: {
        name: "ui-language-without-translation",
        languages: ["en"],
    },
});

test("Bloom asks which UI language to use when it has no translation for the one it wants, and remembers the answer [Test Case ID 689]", async ({
    bloomApp,
    step,
}) => {
    let chooser: Promise<ILanguageChooser | null> | undefined;
    // Stops the watch when the restart fails, so that it cannot answer a later test's Bloom.
    const stopWatchingOnFailure = new AbortController();
    const page = (await step(
        "Start Bloom wanting Dutch, which it has no translation for, and pick French in the box it shows",
        () =>
            bloomApp
                .restart(() => {
                    putSavedUserSetting(
                        bloomApp.userSettingsDir,
                        "UserInterfaceLanguage",
                        "nl",
                    );
                    putSavedUserSetting(
                        bloomApp.userSettingsDir,
                        "UserInterfaceLanguageSetExplicitly",
                        "True",
                    );
                    // Bloom waits for the box's answer before it serves anything, so the watch has
                    // to start before Bloom does.
                    chooser = answerLanguageChooserOfNextBloom(
                        "fran",
                        slowed(120000),
                        stopWatchingOnFailure.signal,
                    );
                })
                .catch((error: unknown) => {
                    stopWatchingOnFailure.abort();
                    throw error;
                }),
    ))!;

    await step("The box named Dutch, and Bloom started in French", async () => {
        const shown = await chooser!;
        expect(
            shown,
            "Bloom should have asked which language to use, since it has no Dutch",
        ).not.toBeNull();
        expect(
            shown!.message,
            "the box should say which language is missing",
        ).toContain("Dutch");
        expect(shown!.chosen.toLowerCase()).toMatch(/^fran/);
        expect(
            await getCurrentUiLanguageTag(page),
            "Bloom should show its UI in the language picked in the box",
        ).toBe("fr");
    });

    await step(
        "Quit Bloom and start it again: it does not ask again, and stays in French",
        async () => {
            const stopWatching = new AbortController();
            const askedAgain = answerLanguageChooserOfNextBloom(
                "English",
                slowed(180000),
                stopWatching.signal,
            );
            let restarted;
            try {
                restarted = await bloomApp.quitAndRestart();
            } finally {
                // A Bloom that serves its collection is past the point where it could ask, and
                // a failed restart must not leave the watch to answer a later test's Bloom.
                stopWatching.abort();
            }
            expect(
                await askedAgain,
                "Bloom should remember the language picked in the box, not ask again",
            ).toBeNull();
            expect(
                await getCurrentUiLanguageTag(restarted),
                "Bloom should start again in the language picked in the box",
            ).toBe("fr");
        },
    );
});
