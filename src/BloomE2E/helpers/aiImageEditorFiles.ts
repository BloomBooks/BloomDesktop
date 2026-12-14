// Bloom's side of the AI image editor's file storage. The editor keeps its working images and
// history in the book's ".ai-image-editor" folder, and reaches them only through Bloom's
// aiImageEditor/file endpoint, never the disk. That endpoint is reachable by anything running in
// the browser, so it is also a security boundary: it takes only the current session's token, and
// only the file names that its allow-list accepts (AiImageEditorApi.HandleFile).
//
// Nothing here asks an AI for an image. A test writes the files that the editor would write and
// checks what Bloom does with them. To drive the editor itself, see helpers/aiImageEditor.ts.

import type { Page } from "@playwright/test";
import { apiPost } from "./api";

/** The folder, inside a book's folder, where Bloom keeps the editor's files. */
export const kAiImageEditorFolderName = ".ai-image-editor";

/** How Bloom answered a file call, a refusal included. */
export interface IAiImageEditorFileResponse {
    status: number;
    body: string;
    contentType: string | null;
}

/** What a test asks Bloom to do with one of the editor's files. */
export interface IAiImageEditorFileRequest {
    /** The session token, or undefined to send none at all. Sent exactly as given. */
    session?: string;
    /** The file's name within the book's editor folder, such as "history/abc.png". */
    name: string;
    /** Text to store. */
    content?: string;
    /** Base64 of an image to store, in place of `content`, so that real bytes reach Bloom. */
    imageBase64?: string;
}

/**
 * Start an AI image editor session for the book that Bloom has selected, as choosing "Edit with
 * AI..." does first, and return the token that every later file call has to present. Each call
 * ends the previous session, as reopening the editor does.
 *
 * Throws when Bloom refuses: "No book selected" without a selected book, or 503 "The AI Image
 * Editor is not included in this build of Bloom" when the editor app was not staged into
 * browser/aiImageEditor. Only the token is read from the reply, which also carries the Windows
 * user's stored OpenRouter key.
 */
export async function startAiImageEditorSession(page: Page): Promise<string> {
    const reply = await apiPost(page, "aiImageEditor/launch");
    const { sessionToken } = JSON.parse(reply.body) as {
        sessionToken?: string;
    };
    if (!sessionToken)
        throw new Error(
            "aiImageEditor/launch answered without a sessionToken, which the editor needs.",
        );
    return sessionToken;
}

/**
 * Store one of the editor's files, as the editor does when it saves a result or its history.
 *
 * The file helpers here report Bloom's answer instead of throwing on a refusal, which is why they
 * do not use helpers/api.ts: refusing is half of what this endpoint is for, so the status is what
 * a test reads. Like those helpers, they go through the page, because Bloom's server accepts only
 * a "localhost" Host header.
 */
export async function writeAiImageEditorFile(
    page: Page,
    request: IAiImageEditorFileRequest,
): Promise<IAiImageEditorFileResponse> {
    return callFileEndpoint(page, "POST", request);
}

/** Read one of the editor's files back, as the editor does when it reopens a book's history. */
export async function readAiImageEditorFile(
    page: Page,
    request: IAiImageEditorFileRequest,
): Promise<IAiImageEditorFileResponse> {
    return callFileEndpoint(page, "GET", request);
}

/** Delete one of the editor's files, as the editor does when the user drops a history entry. */
export async function deleteAiImageEditorFile(
    page: Page,
    request: IAiImageEditorFileRequest,
): Promise<IAiImageEditorFileResponse> {
    return callFileEndpoint(page, "DELETE", request);
}

async function callFileEndpoint(
    page: Page,
    method: "GET" | "POST" | "DELETE",
    request: IAiImageEditorFileRequest,
): Promise<IAiImageEditorFileResponse> {
    return await page.evaluate(
        async (call: {
            method: string;
            session?: string;
            name: string;
            content?: string;
            imageBase64?: string;
        }) => {
            const session =
                call.session === undefined
                    ? ""
                    : `session=${encodeURIComponent(call.session)}&`;
            const url = `/bloom/api/aiImageEditor/file?${session}name=${encodeURIComponent(
                call.name,
            )}`;
            // Decoding inside the page keeps the bytes binary: a Uint8Array does not survive
            // page.evaluate's argument serialization.
            const body = call.imageBase64
                ? Uint8Array.from(atob(call.imageBase64), (c) =>
                      c.charCodeAt(0),
                  )
                : call.content;
            const response = await fetch(url, { method: call.method, body });
            return {
                status: response.status,
                body: await response.text(),
                contentType: response.headers.get("content-type"),
            };
        },
        { method, ...request },
    );
}
