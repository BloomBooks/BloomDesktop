import { useEffect, useState } from "react";

// The page grid waits for these stylesheets, so requests that never answer must not keep it
// waiting for ever: after this long, the grid is drawn without the ones still outstanding.
const stylesheetDeadlineMs = 10000;

// Gets the contents of the stylesheets needed to display the html of each page in a
// thumbnail. Returns undefined until they have loaded for this book. The caller should not
// lay out any thumbnails before then: the thumbnails are a different size without these
// styles, so a grid drawn early changes size when they arrive, and that can push the
// selected page back out of view after it has been scrolled to.
export function usePageStyles(bookId?: string): string | undefined {
    const [loaded, setLoaded] = useState<{ bookId: string; styles: string }>();

    useEffect(() => {
        if (!bookId) {
            return;
        }

        let canceled = false;
        const requests = new AbortController();
        const deadline = setTimeout(
            () => requests.abort(),
            stylesheetDeadlineMs,
        );
        const stylesheetUrls = [
            "/bloom/bookEdit/pageThumbnailList/pageThumbnailList.css",
            "/bloom/bookLayout/basePage.css",
            "/bloom/bookLayout/previewMode.css",
            // Without this, the area with the pictures and texts of a canvas page has no height.
            "/bloom/bookLayout/origami.css",
            // The colors of the themes of games.
            "/bloom/templates/template books/Games/Games2027.css",
            `/bloom/api/collections/bookFile?book-id=${bookId}&file=appearance.css`,
            `/bloom/api/collections/bookFile?book-id=${bookId}&file=defaultLangStyles.css`,
        ];
        const loadStyles = async () => {
            const styleContents = await Promise.all(
                stylesheetUrls.map((url) =>
                    fetchStylesheetContent(url, requests.signal),
                ),
            );
            clearTimeout(deadline);

            if (!canceled) {
                setLoaded({ bookId, styles: styleContents.join("\n") });
            }
        };

        loadStyles();

        return () => {
            canceled = true;
            clearTimeout(deadline);
            requests.abort();
        };
    }, [bookId]);

    return loaded && loaded.bookId === bookId ? loaded.styles : undefined;
}

const fetchStylesheetContent = async (
    url: string,
    signal: AbortSignal,
): Promise<string> => {
    try {
        const response = await fetch(url, { signal });
        if (!response.ok) {
            console.warn(`Failed to load stylesheet: ${url}`);
            return "";
        }
        return await response.text();
    } catch (error) {
        console.warn(`Error fetching stylesheet ${url}:`, error);
        return "";
    }
};
