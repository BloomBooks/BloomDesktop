// Read-only access to Bloom Library for the replace-book-font scripts: the Parse `books` records and
// the uploaded book files on S3. Nothing here writes to the library.

// The public application id that bloomlibrary.org itself sends; it grants read access only.
const kParseUrl = "https://server.bloomlibrary.org/parse/classes/books";
const kParseAppId = "R6qNTeumQXjJCMutAJYAwPtip1qBulkFyLefkCE5";

/**
 * Returns the Parse book records for these objectIds, in the same order, with the uploader expanded.
 * Uses Parse's POST-with-_method-GET form, because a long $in list makes the GET URL too long (404).
 */
export async function getBookRecords(ids, keys) {
    const res = await fetch(kParseUrl, {
        method: "POST",
        headers: {
            "X-Parse-Application-Id": kParseAppId,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            _method: "GET",
            where: { objectId: { $in: ids } },
            include: "uploader",
            keys,
            limit: 1000,
        }),
    });
    if (!res.ok)
        throw new Error(
            `Parse query failed: ${res.status} ${await res.text()}`,
        );
    const byId = Object.fromEntries(
        (await res.json()).results.map((b) => [b.objectId, b]),
    );
    return ids.map((id) => byId[id] ?? { objectId: id, missing: true });
}

/**
 * Lists the files of a book's current upload: { bucket, prefix, files: [relative path] }.
 * baseUrl looks like https://s3.amazonaws.com/<bucket>/<id>%2f<timestamp>%2f<folder>%2f
 */
export async function listBookFiles(baseUrl) {
    const [, bucket, rest] = /https:\/\/s3\.amazonaws\.com\/([^/]+)\/(.*)/.exec(
        baseUrl,
    );
    const prefix = decodeURIComponent(rest.replace(/\+/g, " "));
    const list = await (
        await fetch(
            `https://s3.amazonaws.com/${bucket}?list-type=2&prefix=${encodeURIComponent(prefix)}`,
        )
    ).text();
    if (list.includes("<IsTruncated>true"))
        throw new Error("S3 listing truncated for " + prefix);
    const files = [...list.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) =>
        m[1]
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&amp;/g, "&")
            .slice(prefix.length),
    );
    return { bucket, prefix, files };
}

/** Fetches one file of a book's upload, as a Buffer. */
export async function fetchBookFile(bucket, prefix, relativePath) {
    const key = (prefix + relativePath)
        .split("/")
        .map(encodeURIComponent)
        .join("/");
    const res = await fetch(`https://s3.amazonaws.com/${bucket}/${key}`);
    if (!res.ok) throw new Error(`${res.status} fetching ${relativePath}`);
    return Buffer.from(await res.arrayBuffer());
}

/**
 * The bloom:// "download for editing" link that bloomlibrary.org's book page builds
 * (BloomLibrary2 ArtifactHelper.ts). Starting Bloom with it downloads the book into a new
 * "From Bloom Library - <title>" collection made from the book's own uploaded collection settings.
 */
export function downloadForEditLink(book) {
    const match = /https:\/\/s3\.amazonaws\.com\/(.*?%2f.*?%2f)/.exec(
        book.baseUrl,
    );
    return `bloom://localhost/order?orderFile=${match[1]}&title=${encodeURIComponent(
        book.title,
    )}&minVersion=6.0&forEdit=true&database-id=${book.objectId}`;
}
