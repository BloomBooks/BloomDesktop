// Talk to the Bloom Library SANDBOX, dev.bloomlibrary.org, from a test: which books are there,
// and deleting the ones a test uploaded. Nothing here talks to Bloom, and nothing here can reach
// bloomlibrary.org itself: every address below is the sandbox's.
//
// The sandbox has two back ends, the same two the website talks to (see BloomLibrary2's
// src/connection): a parse-server, which holds the book records and answers anonymous reads with
// the application id below, and the Bloom Library API, which takes the writes and wants the
// signed-in user's parse session token. Both ids here are public; the website ships them.
//
// The files of an uploaded book sit in the sandbox's public S3 bucket, at the record's baseUrl; a
// test reads the uploaded HTML from there to see what Bloom actually sent.

import { xmatterPackInBookHtml } from "./bookHtml";
import { slowed } from "../fixtures/slowMode";

/** The sandbox parse-server, where the book records live. */
export const DEV_PARSE_SERVER_URL = "https://dev-server.bloomlibrary.org/parse";
export const DEV_PARSE_APPLICATION_ID =
    "yrXftBF6mbAuVu3fO6LnhCJiHxZPIdE7gl1DUVGR";

/** The Bloom Library API; "env=dev" on every request keeps it to the sandbox. */
const BLOOM_LIBRARY_API_URL = "https://api.bloomlibrary.org/v1";

/** A signed-in Bloom Library user, as the parse-server describes one. */
export interface IBloomLibraryLogin {
    email: string;
    /** The parse-server's id for the user; Bloom keeps it as LastLoginUserId. */
    userId: string;
    /** The parse session token; Bloom keeps it as LastLoginSessionToken and sends it with uploads. */
    sessionToken: string;
}

/** One book record on the sandbox. Only the fields a test reads. */
export interface IBookOnServer {
    /** The record's own id, which the API's delete route takes. */
    objectId: string;
    /** The book's id inside Bloom (meta.json's bookInstanceId), which uploads are matched on. */
    bookInstanceId: string;
    title: string;
    /** Bloom's tags, e.g. "bookshelf:test-bookshelf-1". */
    tags: string[];
    /** The bookshelves the book sits on, by url key: the "bookshelf:" tags without their prefix. */
    bookshelves: string[];
    /** The email of the account that uploaded it. */
    uploaderEmail: string | undefined;
    /**
     * The parse-server id of the account Bloom Library names as the book's uploader, which an
     * upload with "Change the official uploader" ticked changes. Compare it with
     * IBloomLibraryLogin.userId: unlike the email, the id is there whoever reads the record.
     */
    uploaderId: string | undefined;
    /** Whether Bloom Library shows the book as a draft. */
    draft: boolean;
    /**
     * Where the book's files are on S3, as Bloom wrote it (BloomS3Client.GetBaseUrl): URL-encoded
     * with the slashes as %2f and spaces as +. Ends with the book folder's name.
     */
    baseUrl: string;
    /** When the record was made, which is when the book was first uploaded (ISO 8601). */
    createdAt: string;
    /**
     * The subscription the record names (its brandingProjectName), e.g. "Test", or undefined while
     * it names none. Uploads do not set it; the harvester does, from the uploaded meta.json, when it
     * finishes processing an upload (BL-17234).
     */
    subscription: string | undefined;
    /**
     * Where the harvester is with the book, e.g. "New" or "Updated" (waiting), "InProgress", or
     * "Done", or undefined while the record has none.
     */
    harvestState: string | undefined;
    /** When the harvester last started on the book (ISO 8601), or undefined if it never has. */
    harvestStartedAt: string | undefined;
    /**
     * What the harvester logged about the book the last time it processed it, one entry per line
     * as "<level>: <type> - <message>" (bloom-harvester's LogEntry), such as
     * "Error: MissingFont - Andika" for a font that the harvester does not have. Empty while the
     * record has none.
     */
    harvestLog: string[];
    /** When the record last changed (ISO 8601). */
    updatedAt: string;
}

const parseHeaders = {
    "X-Parse-Application-Id": DEV_PARSE_APPLICATION_ID,
    "Content-Type": "application/json",
};

/**
 * How long to wait before each new try of a read that the sandbox's server failed with a 5xx
 * answer: about a minute in all. The sandbox has outages shorter than that, in which its
 * parse-server answers 500 with no text to any query (BL-17406). A server that is still failing
 * after these tries fails the read.
 */
const SANDBOX_READ_RETRY_DELAYS_MS = [2000, 5000, 15000, 40000];

/** How long one try of a sandbox read may take before it counts as getting no answer. */
const SANDBOX_READ_TIMEOUT_MS = slowed(30000);

/**
 * GET `url` from the sandbox, trying again after each of `retryDelaysMs` while the server answers
 * with a 5xx status or the request gets no answer. Any other answer, 4xx included, is returned at
 * once: it says something about the request, which a new try would not change. Only for reads,
 * because a write that the server failed may still have been made. Throws, saying `describe` and
 * every try's status, when the last try fails too.
 */
export async function getFromSandboxRetryingServerErrors(
    url: string,
    headers: Record<string, string>,
    describe: string,
    retryDelaysMs: readonly number[] = SANDBOX_READ_RETRY_DELAYS_MS,
): Promise<Response> {
    const failures: string[] = [];
    for (const delayMs of [...retryDelaysMs, undefined]) {
        try {
            const response = await fetch(url, {
                headers,
                signal: AbortSignal.timeout(SANDBOX_READ_TIMEOUT_MS),
            });
            if (response.status < 500) return response;
            failures.push(`${response.status}: ${await response.text()}`);
        } catch (error) {
            failures.push(`no answer (${(error as Error).message})`);
        }
        if (delayMs !== undefined)
            await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    throw new Error(
        `The sandbox's server failed every one of ${failures.length} tries of ${describe}: ` +
            `${failures.join("; ")}.`,
    );
}

/**
 * Query the sandbox's book records with this parse "where" clause, as the signed-in user when a
 * login is given (the website sends the session token for a user's own records, so a test does
 * too). Returns the records in no particular order.
 */
async function queryBooksOnDevServer(
    where: object,
    describe: string,
    login?: IBloomLibraryLogin,
): Promise<IBookOnServer[]> {
    const url =
        `${DEV_PARSE_SERVER_URL}/classes/books?where=${encodeURIComponent(JSON.stringify(where))}` +
        `&include=uploader&keys=title,bookInstanceId,tags,uploader,draft,baseUrl,createdAt,brandingProjectName,harvestState,harvestStartedAt,harvestLog,updatedAt&limit=1000`;
    const headers = login
        ? { ...parseHeaders, "X-Parse-Session-Token": login.sessionToken }
        : parseHeaders;
    const response = await getFromSandboxRetryingServerErrors(
        url,
        headers,
        `a query for ${describe} on the parse-server`,
    );
    if (!response.ok)
        throw new Error(
            `The sandbox parse-server answered ${response.status} to a query for ${describe}: ${await response.text()}`,
        );
    const body = (await response.json()) as {
        results: {
            objectId: string;
            bookInstanceId: string;
            title: string;
            tags?: string[];
            uploader?: { objectId?: string; email?: string };
            draft?: boolean;
            baseUrl: string;
            createdAt: string;
            brandingProjectName?: string;
            harvestState?: string;
            harvestStartedAt?: { iso: string };
            harvestLog?: string[];
            updatedAt: string;
        }[];
    };
    const bookshelfPrefix = "bookshelf:";
    return body.results.map((r) => ({
        objectId: r.objectId,
        bookInstanceId: r.bookInstanceId,
        title: r.title,
        tags: r.tags ?? [],
        bookshelves: (r.tags ?? [])
            .filter((tag) => tag.startsWith(bookshelfPrefix))
            .map((tag) => tag.substring(bookshelfPrefix.length)),
        uploaderEmail: r.uploader?.email,
        uploaderId: r.uploader?.objectId,
        draft: r.draft ?? false,
        baseUrl: r.baseUrl,
        createdAt: r.createdAt,
        subscription: r.brandingProjectName || undefined,
        harvestState: r.harvestState || undefined,
        harvestStartedAt: r.harvestStartedAt?.iso,
        harvestLog: r.harvestLog ?? [],
        updatedAt: r.updatedAt,
    }));
}

/**
 * The book records on the sandbox for these book instance ids, in no particular order. A book that
 * is not there is simply absent from the result, so a test compares lengths.
 */
export async function findBooksOnDevServer(
    bookInstanceIds: string[],
): Promise<IBookOnServer[]> {
    return queryBooksOnDevServer(
        { bookInstanceId: { $in: bookInstanceIds } },
        "books",
    );
}

/**
 * Wait until the sandbox's harvester has finished with the latest upload of the book with this
 * book instance id: its record's harvestState is "Done" (or "Failed"). An upload sets it to "New"
 * or "Updated", and the harvester starts on the book about a minute later.
 *
 * A test calls this before an upload whose record must not be overwritten by the harvester's work
 * on the upload before it. When the harvester finishes, it writes back the record as it read it
 * when it started, with the bookshelf tags reset to the ones the uploaded collection names
 * (BL-16921), so an upload that lands while it is still busy can lose what it changed.
 */
export async function waitForHarvestToFinish(
    bookInstanceId: string,
): Promise<IBookOnServer> {
    const deadline = Date.now() + slowed(600000);
    let books: IBookOnServer[] = [];
    while (Date.now() < deadline) {
        books = await findBooksOnDevServer([bookInstanceId]);
        if (books.length > 1)
            throw new Error(
                `The sandbox has ${books.length} books with the id ${bookInstanceId}, not one.`,
            );
        if (
            books.length === 1 &&
            (books[0].harvestState === "Done" ||
                books[0].harvestState === "Failed")
        )
            return books[0];
        await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    throw new Error(
        `The sandbox's harvester did not finish with book ${bookInstanceId} within 10 minutes ` +
            `(its harvestState is ${books[0]?.harvestState ?? "missing: no such book"}). Has the ` +
            `sandbox's harvester stopped?`,
    );
}

/**
 * How many books the sandbox counts in this language, by the same Bloom Library API query that
 * Bloom's Collection tab progress bar makes (BloomLibraryBookApiClient.GetBookCountByLanguage):
 * the books whose language is this tag, leaving out drafts, rebrands and books out of circulation.
 * Anonymous, like Bloom's own request. The trailing slash on `/books/` matches Bloom's request too;
 * the API refuses the exact `/v1/books` path, as a temporary stopgap against bots scraping the
 * catalog.
 */
export async function countBooksInLanguageOnDevServer(
    languageTag: string,
): Promise<number> {
    const response = await getFromSandboxRetryingServerErrors(
        `${BLOOM_LIBRARY_API_URL}/books/?lang=${encodeURIComponent(languageTag)}&limit=0&count=true&env=dev`,
        {},
        `counting the books in "${languageTag}" through the Bloom Library API`,
    );
    if (!response.ok)
        throw new Error(
            `The Bloom Library API answered ${response.status} to counting the sandbox's books in ` +
                `"${languageTag}": ${await response.text()}`,
        );
    const body = (await response.json()) as { count: number };
    if (typeof body.count !== "number")
        throw new Error(
            `The Bloom Library API's count of the sandbox's books in "${languageTag}" has no number: ${JSON.stringify(body)}`,
        );
    return body.count;
}

/**
 * The books the signed-in account has on the sandbox whose titles start with `titlePrefix`. Cleanup
 * uses this so a run can delete not only the books it just uploaded but any a crashed earlier run
 * of the same test left behind.
 *
 * Every real-upload test signs in as the same account, and the nightly runs its shards at the same
 * time, so two such tests can have books on the account at once. Each test therefore gives its
 * books titles with a prefix of its own and reads and deletes only those: a test that counted or
 * deleted all the account's books would break whichever other one was running.
 */
export async function findBooksUploadedBy(
    login: IBloomLibraryLogin,
    titlePrefix: string,
): Promise<IBookOnServer[]> {
    const books = await queryBooksOnDevServer(
        {
            uploader: {
                __type: "Pointer",
                className: "_User",
                objectId: login.userId,
            },
        },
        "the account's books",
        login,
    );
    return books.filter((book) => book.title.startsWith(titlePrefix));
}

/**
 * The S3 folder a baseUrl names, decoded: Bloom writes baseUrl with HttpUtility.UrlEncode, which
 * puts spaces as "+", so undo that before the general decoding turns the %2f slashes (and any %2b
 * plus) back into themselves.
 */
function decodeBaseUrl(baseUrl: string): string {
    return decodeURIComponent(baseUrl.replace(/\+/g, " "));
}

/**
 * The name of the book folder an upload wrote, the last part of its baseUrl. Bloom names it after
 * the book's folder on disk, so a test can tell which book an uploaded copy is.
 */
export function folderNameOfUploadedBook(baseUrl: string): string {
    return decodeBaseUrl(baseUrl).split("/").filter(Boolean).pop()!;
}

/**
 * The bloom:// book order that Bloom Library's download buttons open for the upload whose files are
 * at `baseUrl` (BloomLinkArgs): the bucket and the S3 folder that holds the book folder, and the
 * title. With `forEdit`, it is the order of "Download for Editing", which adds forEdit=true and the
 * id of the book's record; without it, the order of "Download into Bloom", which puts the book in
 * "Books from BloomLibrary.org".
 */
export function bookOrderForUpload(
    baseUrl: string,
    title: string,
    forEdit?: { recordId: string },
): string {
    const match = /^https:\/\/s3\.amazonaws\.com\/([^/]+)\/(.+)$/.exec(baseUrl);
    if (!match)
        throw new Error(`The upload's baseUrl is not on S3: ${baseUrl}`);
    const [, bucket, encodedFolder] = match;
    const parts = decodeBaseUrl(encodedFolder).split("/").filter(Boolean);
    // The folder above the book folder: <record id>/<upload time>/.
    const parent = parts.slice(0, -1).join("/") + "/";
    return (
        `bloom://localhost/order?orderFile=${bucket}/${encodeURIComponent(parent)}` +
        `&title=${encodeURIComponent(title)}` +
        (forEdit ? `&forEdit=true&database-id=${forEdit.recordId}` : "")
    );
}

/**
 * One file of a book as it was uploaded, read from the sandbox's S3 bucket. `baseUrl` is the folder
 * the upload wrote, in the form Bloom writes it (BloomS3Client.GetBaseUrl): take it from the
 * bulk-upload results file (IBulkUploadBookResult.baseUrl), not from the book's record, which can point
 * at an older upload's folder once the harvester has written a stale record back (BL-16921).
 * `fileName` is a name inside that folder, or a function of the folder's name (the .htm is named
 * after the folder). The bucket is public-read; that is how the website shows books.
 */
async function fetchUploadedBookFile(
    baseUrl: string,
    fileName: string | ((folderName: string) => string),
    describe: string,
): Promise<string> {
    return (
        await fetchUploadedBookResponse(baseUrl, fileName, describe)
    ).text();
}

/**
 * The PDF of a book as it was uploaded: `<baseUrl><folder>.pdf`. This is the file Bloom Library's
 * "Download PDF" link serves: BloomLibrary2's getArtifactUrl takes the PDF from the upload, not from
 * the harvester.
 */
export async function fetchUploadedBookPdf(baseUrl: string): Promise<Buffer> {
    const response = await fetchUploadedBookResponse(
        baseUrl,
        (folder) => `${folder}.pdf`,
        "PDF",
    );
    return Buffer.from(await response.arrayBuffer());
}

/** The S3 response for one file of an uploaded book. See fetchUploadedBookFile. */
async function fetchUploadedBookResponse(
    baseUrl: string,
    fileName: string | ((folderName: string) => string),
    describe: string,
): Promise<Response> {
    const folderPath = decodeBaseUrl(baseUrl);
    const folderName = folderNameOfUploadedBook(baseUrl);
    const name = typeof fileName === "string" ? fileName : fileName(folderName);
    // The URL constructor re-encodes the spaces and the rest of the path for the request.
    const url = new URL(folderPath).href + encodeURIComponent(name);
    const response = await fetch(url);
    if (!response.ok)
        throw new Error(
            `S3 answered ${response.status} for the uploaded ${describe} of "${folderName}" at ${url}`,
        );
    return response;
}

/**
 * The bytes of one file at the top of an upload's folder, such as a picture, by its name in the
 * book. The name is encoded for the address, so a "+" in it reaches S3 as "%2B", not as a space.
 */
export async function fetchUploadedBookBytes(
    baseUrl: string,
    fileName: string,
): Promise<Buffer> {
    return Buffer.from(
        await (
            await fetchUploadedBookResponse(baseUrl, fileName, fileName)
        ).arrayBuffer(),
    );
}

/** The HTML of a book as it was uploaded: `<baseUrl><folder>.htm`. */
export async function fetchUploadedBookHtml(baseUrl: string): Promise<string> {
    return fetchUploadedBookFile(baseUrl, (folder) => `${folder}.htm`, "HTML");
}

/**
 * The bookshelves the uploaded copy of a book names, by url key: the "bookshelf:" tags of the
 * meta.json Bloom uploaded with it. Bloom writes the collection's bookshelf into those tags just
 * before uploading (BookUpload.UploadBookAsync), so this is exactly what Bloom sent.
 *
 * A test checks this rather than the record's own tags (IBookOnServer.bookshelves) because the
 * sandbox's harvester can overwrite the record after an upload: it processes each upload in the
 * background and, when it finishes, writes the whole record back from the copy it read when it
 * started, so a re-upload that lands mid-harvest loses its new tags there (BL-16921). What Bloom
 * uploaded is unaffected, and it is Bloom's behavior a test here is about.
 */
export async function getBookshelvesOfUploadedBook(
    baseUrl: string,
): Promise<string[]> {
    const meta = JSON.parse(
        await fetchUploadedBookFile(baseUrl, "meta.json", "meta.json"),
    ) as { tags?: string[] };
    const bookshelfPrefix = "bookshelf:";
    return (meta.tags ?? [])
        .filter((tag) => tag.startsWith(bookshelfPrefix))
        .map((tag) => tag.substring(bookshelfPrefix.length));
}

/**
 * The subscription the uploaded copy of a book was made under, e.g. "Test" or "Default": the
 * brandingProjectName of the meta.json Bloom uploaded with it (BookMetaData.SubscriptionDescriptor).
 */
export async function getSubscriptionOfUploadedBook(
    baseUrl: string,
): Promise<string | undefined> {
    const meta = JSON.parse(
        await fetchUploadedBookFile(baseUrl, "meta.json", "meta.json"),
    ) as { brandingProjectName?: string };
    return meta.brandingProjectName;
}

/**
 * The features the uploaded copy of a book claims, such as "video" or "signLanguage:ase": the
 * `features` of the meta.json Bloom uploaded with it (BookInfo.Features), which Bloom works out
 * afresh for each upload from the book and the choices on the Web screen.
 */
export async function getFeaturesOfUploadedBook(
    baseUrl: string,
): Promise<string[]> {
    const meta = JSON.parse(
        await fetchUploadedBookFile(baseUrl, "meta.json", "meta.json"),
    ) as { features?: string[] };
    return meta.features ?? [];
}

/**
 * Where the latest upload of `book` put its files, as a baseUrl in the form Bloom writes it. Each
 * upload goes to a new folder, `<bucket>/<record id>/<upload time>/<book folder>/`, and the record's
 * own baseUrl can point at an older upload's folder once the harvester has written a stale record
 * back (BL-16921). So this lists the record's folders in the sandbox's bucket, which is public-read,
 * and takes the one with the latest upload time.
 */
export async function getLatestUploadBaseUrl(
    book: IBookOnServer,
): Promise<string> {
    const match = /^(https:\/\/s3\.amazonaws\.com\/[^/]+\/)(.+)$/.exec(
        book.baseUrl,
    );
    if (!match)
        throw new Error(
            `The record of "${book.title}" has a baseUrl that is not on S3: ${book.baseUrl}`,
        );
    const [, bucketUrl, encodedPrefix] = match;
    const recordFolder = decodeBaseUrl(encodedPrefix).split("/")[0];
    /** The folders directly inside `prefix` in the bucket, each ending with "/". */
    const listFolders = async (prefix: string): Promise<string[]> => {
        const url = `${bucketUrl}?list-type=2&delimiter=/&prefix=${encodeURIComponent(prefix)}`;
        const response = await fetch(url);
        if (!response.ok)
            throw new Error(`S3 answered ${response.status} to listing ${url}`);
        return [
            ...(await response.text()).matchAll(
                /<CommonPrefixes><Prefix>([^<]+)<\/Prefix><\/CommonPrefixes>/g,
            ),
        ].map(([, folder]) => folder.replace(/&amp;/g, "&"));
    };
    const uploads = (await listFolders(`${recordFolder}/`)).sort(
        (a, b) => Number(a.split("/")[1]) - Number(b.split("/")[1]),
    );
    if (uploads.length === 0)
        throw new Error(
            `The sandbox's bucket has no uploads of "${book.title}" under ${bucketUrl}${recordFolder}/.`,
        );
    const latest = uploads[uploads.length - 1];
    const bookFolders = await listFolders(latest);
    if (bookFolders.length !== 1)
        throw new Error(
            `The latest upload of "${book.title}" (${latest}) holds ${bookFolders.length} book folders: ${bookFolders.join(", ")}`,
        );
    return bucketUrl + encodeURIComponent(bookFolders[0]);
}

/** Undo the five XML escapes S3 uses in a listing. */
function unescapeXml(text: string): string {
    return text
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&");
}

/**
 * Every file an upload wrote, as paths inside its book folder (e.g. "audio/x.mp3"), read by listing
 * the sandbox's public bucket. `baseUrl` is the upload's folder in the form Bloom writes it, such as
 * getLatestUploadBaseUrl returns. S3 lists at most 1000 keys per answer, so this follows the
 * continuation tokens until the listing is complete.
 */
export async function listUploadedBookFiles(
    baseUrl: string,
): Promise<string[]> {
    const match = /^(https:\/\/s3\.amazonaws\.com\/[^/]+\/)(.+)$/.exec(
        decodeBaseUrl(baseUrl),
    );
    if (!match) throw new Error(`The baseUrl is not on S3: ${baseUrl}`);
    const [, bucketUrl, folder] = match;
    const prefix = folder.endsWith("/") ? folder : `${folder}/`;
    const files: string[] = [];
    let continuationToken: string | undefined;
    do {
        const url =
            `${bucketUrl}?list-type=2&prefix=${encodeURIComponent(prefix)}` +
            (continuationToken
                ? `&continuation-token=${encodeURIComponent(continuationToken)}`
                : "");
        const response = await fetch(url);
        if (!response.ok)
            throw new Error(`S3 answered ${response.status} to listing ${url}`);
        const listing = await response.text();
        for (const [, key] of listing.matchAll(/<Key>([^<]+)<\/Key>/g))
            files.push(unescapeXml(key).substring(prefix.length));
        continuationToken = /<IsTruncated>true<\/IsTruncated>/.test(listing)
            ? unescapeXml(
                  /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(
                      listing,
                  )?.[1] ?? "",
              ) || undefined
            : undefined;
        if (
            /<IsTruncated>true<\/IsTruncated>/.test(listing) &&
            !continuationToken
        )
            throw new Error(
                `S3's listing of ${url} is truncated but gives no continuation token.`,
            );
    } while (continuationToken);
    return files;
}

/**
 * The address of the thumbnail that Bloom Library's pages show for `book`, worked out from its
 * record the way the website does (BloomLibrary2's Book.getThumbnailUrl, at size 256). Once the
 * harvester is done with the book, that is the thumbnail the harvester made, in the harvester's
 * bucket beside the upload's folder (getHarvesterBaseUrlFromBaseUrl). Before that, it is the
 * thumbnail-256.png that Bloom uploaded, in the folder the record's baseUrl names. Either way the
 * website adds the record's updatedAt, so that a browser fetches it afresh after a change.
 */
export function thumbnailUrlBloomLibraryShows(book: IBookOnServer): string {
    const version = `?version=${book.updatedAt}`;
    const harvested =
        book.harvestState === "Done" &&
        book.harvestStartedAt !== undefined &&
        // The website trusts no harvester thumbnail older than this (February 12, 2020, 11:00).
        new Date(book.harvestStartedAt) >= new Date(2020, 1, 11, 11);
    if (harvested) {
        const folder = harvesterFolderOfUpload(book.baseUrl);
        if (folder) return `${folder}/thumbnails/thumbnail-256.png${version}`;
    }
    return `${book.baseUrl}thumbnail-256.png${version}`;
}

/**
 * The folder in the harvester's bucket that holds what the harvester made from the upload whose
 * folder `baseUrl` names, in the same encoded form as `baseUrl` and without a slash at the end:
 * `<harvester bucket>/<record id>%2f<upload time>`. The harvester puts it beside the upload's own
 * book folder, in its own bucket (BloomLibrary2's getHarvesterBaseUrlFromBaseUrl). Bloom writes the
 * slashes of a record's baseUrl as "%2f", and getLatestUploadBaseUrl as "%2F"; either will do.
 * Undefined for a baseUrl with no folder above the book's.
 */
export function harvesterFolderOfUpload(baseUrl: string): string | undefined {
    const folder = /%2f$/i.test(baseUrl)
        ? baseUrl.substring(0, baseUrl.length - 3)
        : baseUrl;
    const lastSlash = folder.toLowerCase().lastIndexOf("%2f");
    if (lastSlash < 0) return undefined;
    return folder
        .substring(0, lastSlash)
        .replace("BloomLibraryBooks-Sandbox", "bloomharvest-sandbox")
        .replace("BloomLibraryBooks", "bloomharvest");
}

/** What the sandbox's harvester made from one upload of a book. */
export interface IHarvestedBook {
    /** The harvester's folder for the upload, decoded, ending with "/". */
    folderUrl: string;
    /**
     * Every file in that folder, as paths inside it, such as "epub/<title>.epub",
     * "<title>.bloompub", "bloomdigital/fonts.css" and "thumbnails/thumbnail-256.png".
     */
    files: string[];
}

/**
 * List what the sandbox's harvester made from the upload whose folder `baseUrl` names (in the form
 * Bloom writes it, such as getLatestUploadBaseUrl returns), by listing the harvester's folder for it
 * in the harvester's bucket, which is public-read like the upload's.
 */
export async function listHarvestedBookFiles(
    baseUrl: string,
): Promise<IHarvestedBook> {
    const folder = harvesterFolderOfUpload(baseUrl);
    if (!folder)
        throw new Error(
            `The upload's folder ${baseUrl} has no folder above the book's, so the harvester has none for it.`,
        );
    return {
        folderUrl: `${decodeBaseUrl(folder)}/`,
        files: await listUploadedBookFiles(folder),
    };
}

/**
 * The bytes of one file that the sandbox's harvester made, by its path in the harvester's folder
 * (one of IHarvestedBook.files). Each part of the path is encoded for the address.
 */
export async function fetchHarvestedBookFile(
    harvested: IHarvestedBook,
    path: string,
): Promise<Buffer> {
    return fetchSandboxFile(
        new URL(harvested.folderUrl).href +
            path.split("/").map(encodeURIComponent).join("/"),
    );
}

/** The bytes of a file on the sandbox's S3 buckets, such as a thumbnail. */
export async function fetchSandboxFile(url: string): Promise<Buffer> {
    const response = await fetch(url);
    if (!response.ok)
        throw new Error(`S3 answered ${response.status} to fetching ${url}`);
    return Buffer.from(await response.arrayBuffer());
}

/**
 * The front/back matter pack the uploaded copy of a book carries (see xmatterPackInBookHtml): how
 * a test sees that an upload sent the book with the collection's current pack.
 */
export async function getXmatterPackOfUploadedBook(
    baseUrl: string,
): Promise<string> {
    return xmatterPackInBookHtml(await fetchUploadedBookHtml(baseUrl));
}

/**
 * Delete every book the signed-in account has on the sandbox whose title starts with
 * `titlePrefix`, and return how many. The safety net a real-upload test calls in cleanup, so
 * nothing it uploaded (or a crashed run of it uploaded before) is left on dev.bloomlibrary.org.
 * See findBooksUploadedBy for why it takes a prefix.
 *
 * With `olderThanMinutes`, only books first uploaded at least that long ago are deleted: a run
 * clearing up after crashed runs must not delete the book of another run of the same test that is
 * going on now (the nightly and a bot's verification run can overlap).
 */
export async function deleteBooksUploadedBy(
    login: IBloomLibraryLogin,
    titlePrefix: string,
    olderThanMinutes?: number,
): Promise<number> {
    const cutoff =
        olderThanMinutes === undefined
            ? Infinity
            : Date.now() - olderThanMinutes * 60000;
    const books = (await findBooksUploadedBy(login, titlePrefix)).filter(
        (book) => Date.parse(book.createdAt) <= cutoff,
    );
    for (const book of books) await deleteBookFromDevServer(book, login);
    return books.length;
}

/**
 * Delete one book from the sandbox, the way the website's Delete button does (BloomLibrary2's
 * deleteBook): through the Bloom Library API, as the signed-in user, who must be its uploader.
 * Returns once the parse-server no longer lists the record.
 */
export async function deleteBookFromDevServer(
    book: IBookOnServer,
    login: IBloomLibraryLogin,
): Promise<void> {
    const response = await fetch(
        `${BLOOM_LIBRARY_API_URL}/books/${book.objectId}?env=dev`,
        {
            method: "DELETE",
            headers: { "Authentication-Token": login.sessionToken },
        },
    );
    if (!response.ok)
        throw new Error(
            `The Bloom Library API answered ${response.status} to deleting book ${book.objectId} ` +
                `("${book.title}") from the sandbox: ${await response.text()}`,
        );
    const deadline = Date.now() + slowed(30000);
    while (Date.now() < deadline) {
        const left = await findBooksOnDevServer([book.bookInstanceId]);
        if (!left.some((b) => b.objectId === book.objectId)) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(
        `Book ${book.objectId} ("${book.title}") is still on the sandbox 30 seconds after the API accepted its deletion.`,
    );
}
