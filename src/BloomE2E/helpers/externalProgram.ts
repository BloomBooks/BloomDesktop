// What another program, such as a person's own AI, asks of a running Bloom when it changes a book.

import { type Page } from "@playwright/test";
import { apiPost } from "./api";

/**
 * Lock a book (external/lock-book), and return the folder that it has then. Bloom first saves what the person
 * typed, which can rename the folder.
 */
export async function lockBook(
    page: Page,
    bookFolder: string,
): Promise<string> {
    const reply = await apiPost(
        page,
        "external/lock-book",
        JSON.stringify({ paths: [bookFolder] }),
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
