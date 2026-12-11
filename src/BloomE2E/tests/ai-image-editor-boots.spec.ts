// The AI image editor is a separate app (the bloom-ai-image-tools package) that Bloom's build
// copies into browser/aiImageEditor. When that step breaks, Bloom still starts and "Edit with
// AI..." still shows, but choosing it gets a 503 and nothing opens. Bloom's unit tests cannot see
// this, because they run Bloom's half of the editor's messages against a stub.
// Automates the manual test "AI Image Editor Launches and Boots" (Test Case ID 816).
//
// The case's own steps are Bloom's: the launch, and the editor app's boot in an iframe. Using the
// editor once it has opened is Test Case ID 805 (ai-image-editing.spec.ts).

import { expect, test } from "../fixtures/bloomTest";
import {
    bootAiImageEditorInIframe,
    launchAiImageEditorSession,
} from "../helpers/aiImageEditor";
import { makeBookFromTemplate } from "../helpers/bookMaking";

test.use({
    collectionSpec: {
        name: "ai-image-editor-boots",
        languages: ["en"],
    },
});

test("the AI image editor launches for a book and its app boots in an iframe [Test Case ID 816]", async ({
    page,
    step,
}) => {
    // A selected book is the launch's one precondition: without one Bloom answers "No book
    // selected". Making a book selects it.
    await makeBookFromTemplate(page, "Basic Book");

    let editorUrl = "";
    await step(
        "Ask Bloom to launch the AI image editor for the book",
        async () => {
            const launch = await launchAiImageEditorSession(page);
            expect(launch.status, `The launch answered: ${launch.body}`).toBe(
                200,
            );
            expect(
                launch.editorUrl,
                `The launch's reply has no editorUrl: ${launch.body.slice(0, 500)}`,
            ).toBeTruthy();
            expect(
                launch.sessionToken,
                `The launch's reply has no sessionToken: ${launch.body.slice(0, 500)}`,
            ).toBeTruthy();
            editorUrl = launch.editorUrl!;
        },
    );

    await step(
        "Load the editor's URL in an iframe, as the overlay does, and wait for the app's ready message",
        async () => {
            const boot = await bootAiImageEditorInIframe(page, editorUrl);
            expect(boot.booted, boot.detail).toBe(true);
        },
    );
});
