// A publisher can supply a PDF of their own for Bloom Library: put it, read-only, in the book's
// folder under the name the upload gives its PDF (<book folder>.pdf), and the upload sends that file
// instead of making one from the book. Publishers of device-layout books do this so that readers get
// a print-layout PDF. Automates "Read-only PDF Is Used at Upload Instead of a Generated One"
// (Test Case ID 719).
//
// Bloom skips making the PDF when the file at BookUpload.UploadPdfPath is locked, which a read-only
// file is (BookUpload.FullUpload). The case downloads the book's PDF from Bloom Library; the website's
// "Download PDF" link serves <book folder>.pdf from the upload's folder (BloomLibrary2's
// getArtifactUrl), so the test reads that file from the sandbox's bucket and compares its bytes with
// the PDF it supplied.
//
// The upload goes to dev.bloomlibrary.org for real, as the test account; see
// upload-sign-language-only-book.spec.ts for how a real-upload test keeps its books apart from other
// runs'. The account's password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the test
// skips locally and fails on CI.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    deleteBooksUploadedBy,
    fetchUploadedBookPdf,
    findBooksUploadedBy,
    getLatestUploadBaseUrl,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    findBookFolder,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "upload-read-only-pdf",
        languages: ["en"],
    },
});

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Upload Read-only PDF";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

/**
 * A one-page PDF whose page says `text`, small enough to build by hand. Nothing Bloom makes from a
 * book could contain the text, so a PDF with these bytes on the server can only be the supplied one.
 */
function makeSuppliedPdf(text: string): Buffer {
    const content = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((body, index) => {
        offsets.push(pdf.length);
        pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets)
        pdf += `${offset.toString().padStart(10, "0")} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return Buffer.from(pdf, "latin1");
}

test.describe("uploading a book with a read-only PDF to dev.bloomlibrary.org", () => {
    let suppliedPdfPath: string | undefined;

    test.afterAll(async () => {
        // Make the PDF writable again, so that the collection's temp folder can be deleted.
        if (suppliedPdfPath && fs.existsSync(suppliedPdfPath))
            fs.chmodSync(suppliedPdfPath, 0o666);
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("the upload sends the read-only PDF in the book folder rather than one it makes [Test Case ID 719]", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        test.setTimeout(slowed(600000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);

        // A copyright, which an upload needs, through Publish: Web's "Click to fix". Leaving Edit
        // saves the book, which renames its folder after the title.
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");

        // ---- The publisher's PDF, read-only, named after the book's folder -------------------------
        const bookFolder = await findBookFolder(page, BOOK_TITLE);
        suppliedPdfPath = Path.join(
            bookFolder,
            `${Path.basename(bookFolder)}.pdf`,
        );
        const suppliedPdf = makeSuppliedPdf(
            `Supplied for Test Case ID 719, run ${Date.now().toString(36)}`,
        );
        fs.writeFileSync(suppliedPdfPath, suppliedPdf);
        fs.chmodSync(suppliedPdfPath, 0o444);

        await openPublishToWeb(page);
        await acceptAllAgreements(page);
        const sent = await uploadBookForReal(page);
        expect(
            sent,
            `The upload should have sent the book's PDF, ${Path.basename(suppliedPdfPath)}. It sent: ${sent.join(", ")}`,
        ).toContain(Path.basename(suppliedPdfPath));

        // ---- The PDF Bloom Library offers is the one supplied --------------------------------------
        const books = await findBooksUploadedBy(login, BOOK_TITLE);
        expect(
            books.map((book) => book.title),
            "The sandbox should have the one book this run uploaded.",
        ).toEqual([BOOK_TITLE]);
        const uploadedPdf = await fetchUploadedBookPdf(
            await getLatestUploadBaseUrl(books[0]),
        );
        expect(
            uploadedPdf.equals(suppliedPdf),
            `The PDF on Bloom Library should be the read-only one in the book folder (${suppliedPdf.length} bytes), ` +
                `not one Bloom made. It is ${uploadedPdf.length} bytes and starts: ` +
                JSON.stringify(uploadedPdf.subarray(0, 40).toString("latin1")),
        ).toBe(true);
        expect(
            fs.readFileSync(suppliedPdfPath).equals(suppliedPdf),
            "The upload should have left the read-only PDF in the book folder as it was.",
        ).toBe(true);
    });
});
