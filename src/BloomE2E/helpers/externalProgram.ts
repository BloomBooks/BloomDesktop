// What another program, such as a person's own AI, asks of a running Bloom when it changes a book.

import { expect, type Page } from "@playwright/test";
import { apiGetJson, apiPost } from "./api";

/**
 * Have Bloom do something that takes long, such as external/process-book. Its reply names a job, and
 * <endpoint>-status says how that goes. Waits until the job has ended and returns its last status.
 */
export async function runExternalJob<TStatus>(
    page: Page,
    endpoint: string,
    request: Record<string, unknown>,
    timeoutMs: number,
): Promise<TStatus> {
    const reply = await apiPost(
        page,
        endpoint,
        JSON.stringify(request),
        "application/json",
    );
    const { jobId } = JSON.parse(reply.body);
    let status: { state: string } = { state: "running" };
    await expect
        .poll(
            async () => {
                status = await apiGetJson(
                    page,
                    `${endpoint}-status?jobId=${jobId}`,
                );
                return status.state;
            },
            { timeout: timeoutMs },
        )
        .not.toBe("running");
    return status as TStatus;
}

/**
 * Lock a book (external/lock-book), and return the folder that it has then. Bloom first saves what the person
 * typed, which can rename the folder. `chat` names the conversation of Bloom's Assistant that the AI
 * belongs to (helpers/standInAi.ts), and is left out for any other program.
 */
export async function lockBook(
    page: Page,
    bookFolder: string,
    chat?: string,
): Promise<string> {
    const reply = await apiPost(
        page,
        "external/lock-book",
        JSON.stringify({ paths: [bookFolder], chat }),
        "application/json",
    );
    return JSON.parse(reply.body).books[0].newBookFolder;
}

/** Say that the book has been changed, which ends the lock (external/update-book). */
export async function sayBookIsChanged(
    page: Page,
    bookId: string,
): Promise<void> {
    await apiPost(
        page,
        "external/update-book",
        JSON.stringify({ id: bookId, keepPlace: true }),
        "application/json",
    );
}
