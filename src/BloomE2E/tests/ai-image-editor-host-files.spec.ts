// The AI image editor keeps its working images and history beside the book, in the book's
// ".ai-image-editor" folder, through Bloom's aiImageEditor/file endpoint rather than by touching
// the disk itself. That endpoint is also a security boundary, since anything running in the
// browser can reach it: it accepts only the current session's token, and only the file names that
// its allow-list accepts.
// Automates the manual test "AI Image Editor Host File Storage" (Test Case ID 817).
//
// Nothing here asks an AI for an image or opens the editor's window: the test writes the files
// that the editor would write and checks what Bloom does with them.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    deleteAiImageEditorFile,
    kAiImageEditorFolderName,
    readAiImageEditorFile,
    startAiImageEditorSession,
    writeAiImageEditorFile,
} from "../helpers/aiImageEditorFiles";
import { makeBookFromTemplate } from "../helpers/bookMaking";

test.use({
    collectionSpec: { name: "ai-image-editor-host-files", languages: ["en"] },
});

// A 1x1 PNG: small, but a real image, so that Bloom has real bytes to serve back.
const kOnePixelPngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Make a book, which Bloom then has selected, and start an editor session for it. */
async function startSessionOnNewBook(
    page: Page,
): Promise<{ bookFolder: string; session: string }> {
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const session = await startAiImageEditorSession(page);
    return { bookFolder, session };
}

/** Every file under a folder, as paths relative to it, sorted. */
function listFilesUnder(folder: string): string[] {
    return (fs.readdirSync(folder, { recursive: true }) as string[])
        .filter((relative) => fs.statSync(Path.join(folder, relative)).isFile())
        .sort();
}

test.describe("AI image editor host file storage [Test Case ID 817]", () => {
    test("a history file survives a write, a read back and a delete", async ({
        page,
    }) => {
        const { bookFolder, session } = await startSessionOnNewBook(page);
        const name = "history/tc817-roundtrip.json";
        const onDisk = Path.join(
            bookFolder,
            kAiImageEditorFolderName,
            "history",
            "tc817-roundtrip.json",
        );
        const content = JSON.stringify({ testCase: 817, marker: "round-trip" });

        const written = await writeAiImageEditorFile(page, {
            session,
            name,
            content,
        });
        expect(written.status, "writing a history file should succeed").toBe(
            200,
        );
        // The editor's files belong beside the book, so that they travel with it.
        expect(
            fs.readFileSync(onDisk, "utf8"),
            "Bloom should store the file in the book's editor folder",
        ).toBe(content);

        const read = await readAiImageEditorFile(page, { session, name });
        expect(read.status, "the file just written should be readable").toBe(
            200,
        );
        expect(
            read.body,
            "reading should return exactly what was written",
        ).toBe(content);

        const deleted = await deleteAiImageEditorFile(page, { session, name });
        expect(deleted.status, "deleting the file should succeed").toBe(200);
        expect(
            fs.existsSync(onDisk),
            "the file should be gone from the book's editor folder",
        ).toBe(false);

        const readAgain = await readAiImageEditorFile(page, { session, name });
        expect(
            readAgain.status,
            "reading a deleted file should report it as not found",
        ).toBe(404);
    });

    test("an image file comes back with an image content type", async ({
        page,
    }) => {
        const { session } = await startSessionOnNewBook(page);
        const name = "history/tc817-image.png";

        const written = await writeAiImageEditorFile(page, {
            session,
            name,
            imageBase64: kOnePixelPngBase64,
        });
        expect(written.status, "writing a history image should succeed").toBe(
            200,
        );

        const read = await readAiImageEditorFile(page, { session, name });
        expect(read.status, "the image should be readable").toBe(200);
        // The editor puts what comes back straight into an <img>, so the type must say image.
        expect(
            read.contentType,
            "an image file should come back with an image content type",
        ).toMatch(/^image\//);
    });

    test("a request with no session token or the wrong one is refused", async ({
        page,
    }) => {
        const { session } = await startSessionOnNewBook(page);
        const name = "history/tc817-guarded.json";
        // A file that the real session can read, so that each refusal below is about the token
        // and not about a missing file.
        expect(
            (
                await writeAiImageEditorFile(page, {
                    session,
                    name,
                    content: "{}",
                })
            ).status,
            "writing with the real session should succeed",
        ).toBe(200);

        const noToken = await readAiImageEditorFile(page, { name });
        expect(
            noToken.status,
            "a request with no session token should be refused as unauthorized",
        ).toBe(401);

        const wrongToken = await readAiImageEditorFile(page, {
            session: "not-the-real-token",
            name,
        });
        expect(
            wrongToken.status,
            "a request with the wrong session token should be refused as unauthorized",
        ).toBe(401);

        const wrongTokenWrite = await writeAiImageEditorFile(page, {
            session: "not-the-real-token",
            name,
            content: "overwritten",
        });
        expect(
            wrongTokenWrite.status,
            "a write with the wrong session token should be refused as unauthorized",
        ).toBe(401);

        const read = await readAiImageEditorFile(page, { session, name });
        expect(
            read.body,
            "the refused write should not have changed the file",
        ).toBe("{}");
    });

    test("file names outside the allow-list are refused", async ({ page }) => {
        const { bookFolder, session } = await startSessionOnNewBook(page);
        const filesBefore = listFilesUnder(bookFolder);

        // A file at the top level, an escape out of the history folder, a state file with an
        // extra extension, and a history image whose name hides an escape.
        const refusedNames = [
            "secret.txt",
            "history/../evil.png",
            "state.json.exe",
            "history/pic/../../escape.png",
        ];
        for (const name of refusedNames) {
            const attempt = await writeAiImageEditorFile(page, {
                session,
                name,
                content: "should not be written",
            });
            expect(
                attempt.status,
                `'${name}' should be refused as a bad file name`,
            ).toBe(400);
        }

        expect(
            listFilesUnder(bookFolder),
            "a refused name should write nothing in the book's folder",
        ).toEqual(filesBefore);
    });
});
