// Publish > BloomPUB > Share over Wi-Fi: Bloom advertises the book on the local network, and when a
// Bloom Reader asks for it, Bloom sends it the book as a BloomPUB. A fake Bloom Reader
// (helpers/fakeBloomReader.ts) plays the phone's part over the same ports and messages, on this
// machine.
//
// Automates the Wi-Fi half of the manual test "Publish To BR USB WiFi" (Test Case ID 190).
//
// Not checked:
// - Sending over a USB cable. Bloom finds the phone through Windows Portable Devices (MTP), so it
//   needs a real Android phone plugged in.
// - That the book shows in Bloom Reader's library on a phone. The test checks instead that Bloom
//   sends the fake reader a whole BloomPUB of the book, and then advertises the version that the
//   reader now has, which is what Bloom Reader compares with its own copy's version.txt to decide
//   that it need not ask again (NewBookListenerService.IsBookUpToDate).

import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { readZip, type IArchiveEntry } from "../helpers/bulkBloomPub";
import {
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    FakeBloomReader,
    type IBloomReaderAdvert,
} from "../helpers/fakeBloomReader";
import {
    publishProgressMessages,
    selectPublishDestination,
} from "../helpers/publish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "bloompub-share-over-wifi",
        languages: ["en"],
    },
});

const kTitle = "TC190 Wi-Fi Book";
const kDeviceName = "TC190 fake Bloom Reader";

/**
 * The adverts that came from the Bloom under test, and not from another computer on the network
 * that shares a book too. An advert's sender is Environment.MachineName, the NetBIOS name that
 * Windows also gives as COMPUTERNAME.
 */
function advertsFromThisComputer(
    reader: FakeBloomReader,
): IBloomReaderAdvert[] {
    const name = (process.env.COMPUTERNAME ?? os.hostname()).toLowerCase();
    return reader.adverts.filter(
        (advert) => advert.sender?.toLowerCase() === name,
    );
}

test("Share over Wi-Fi advertises the book and sends it to a Bloom Reader that asks for it [Test Case ID 190]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));

    // selectPublishDestination finds the BloomPUB tab by its English label, and the progress
    // messages checked below are Bloom's English ones.
    await setUiStateViaApi(bloomApp, "en", false);
    // Changing the UI language can replace the shell page.
    const page = bloomApp.page;
    const progressLog = publishProgressMessages(page);

    await step("Make a Basic Book with a title", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await goToPage(page, (await getPages(page))[0].id);
        await typeInGroup(page, ".bookTitle", "en", kTitle);
    });

    await step(
        "Open Publish > BloomPUB and choose Share over Wi-Fi",
        async () => {
            await selectPublishDestination(page, "BloomPUB");
            await page.locator('input[type="radio"][value="wifi"]').check();
            await expect(
                page.getByTestId("PublishTab.Android.Wifi.Start"),
                "The BloomPUB screen's Share button should be enabled.",
            ).toBeEnabled({ timeout: slowed(180000) });
        },
    );

    const reader = await FakeBloomReader.start();
    try {
        let firstAdvert: IBloomReaderAdvert | undefined;
        await step(
            "Click Share: Bloom says that it is advertising, and the book's adverts reach the network",
            async () => {
                await page.getByTestId("PublishTab.Android.Wifi.Start").click();
                await expect(
                    progressLog,
                    "The progress box should say that Bloom advertises the book.",
                ).toContainText(
                    "Advertising book to Bloom Readers on local network",
                    { timeout: slowed(120000) },
                );
                await expect
                    .poll(() => advertsFromThisComputer(reader).length, {
                        timeout: slowed(30000),
                        message: `The fake Bloom Reader heard no advert from this computer on UDP port 5913. Adverts heard: ${JSON.stringify(reader.adverts)}. Unreadable adverts: ${JSON.stringify(reader.unreadableAdverts)}`,
                    })
                    .toBeGreaterThan(0);
                firstAdvert = advertsFromThisComputer(reader)[0];
                expect(
                    firstAdvert.title,
                    "The advert should name the book by its title.",
                ).toBe(kTitle);
                expect(
                    firstAdvert.protocolVersion,
                    "The advert should give the protocol version that Bloom Reader expects.",
                ).toBe("2.0");
                expect(
                    firstAdvert.senderIP,
                    "The advert should say where Bloom is, so that a reader can ask it for the book.",
                ).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
            },
        );

        let entries: IArchiveEntry[] = [];
        let requestedAt = 0;
        await step(
            "The fake Bloom Reader asks for the book: Bloom sends it a BloomPUB of it",
            async () => {
                requestedAt = Date.now();
                // Bloom Reader asks at the address that the advert gives, and gives its own address.
                // The fake reader is on this computer, and takes books only on the loopback address.
                await reader.requestBook(
                    firstAdvert!.senderIP,
                    "127.0.0.1",
                    kDeviceName,
                );
                await expect
                    .poll(() => reader.books.length, {
                        timeout: slowed(120000),
                        message:
                            "Bloom never sent the book to the fake Bloom Reader on TCP port 5914.",
                    })
                    .toBe(1);
                await expect(
                    progressLog,
                    "The progress box should say that Bloom sends the book to the device.",
                ).toContainText(`Sending "${kTitle}" to device ${kDeviceName}`);
                await expect(
                    progressLog,
                    "The progress box should say that the book reached Bloom Reader.",
                ).toContainText(
                    `You can now read "${kTitle}" in Bloom Reader!`,
                );

                const book = reader.books[0];
                expect(book.method, "Bloom should post the book.").toBe("POST");
                expect(
                    book.path,
                    "Bloom should post the book where Bloom Reader takes files.",
                ).toBe("/putfile");
                expect(
                    Path.extname(book.fileName),
                    `Bloom should send the book as a .bloompub file; it named it "${book.fileName}".`,
                ).toBe(".bloompub");
                expect(
                    Path.basename(book.fileName, ".bloompub"),
                    "The file should be named after the book's title.",
                ).toBe(kTitle);
                expect(book.contentType).toBe("application/octet-stream");
                entries = readZip(book.body);
            },
        );

        await step(
            "The BloomPUB holds the book, its title and its version",
            async () => {
                const names = entries.map((entry) => entry.name);
                expect(
                    names,
                    "The BloomPUB should hold the book's page file, index.htm.",
                ).toContain("index.htm");
                const html = entries
                    .find((entry) => entry.name === "index.htm")!
                    .content.toString("utf8");
                expect(
                    html,
                    "The BloomPUB's book should carry the title typed.",
                ).toContain(kTitle);
                const meta = entries.find(
                    (entry) => entry.name === "meta.json",
                );
                expect(
                    meta,
                    "The BloomPUB should hold meta.json",
                ).toBeDefined();
                expect(
                    JSON.parse(meta!.content.toString("utf8")).title,
                    "The BloomPUB's meta.json should give the title.",
                ).toBe(kTitle);
                expect(
                    names,
                    "The BloomPUB should hold version.txt, which Bloom Reader compares with the adverts.",
                ).toContain("version.txt");
            },
        );

        await step(
            "After the send, Bloom advertises the version that the reader now has",
            async () => {
                const sentVersion = entries
                    .find((entry) => entry.name === "version.txt")!
                    .content.toString("utf8");
                expect(
                    sentVersion,
                    "version.txt should not be empty.",
                ).not.toBe("");
                await expect
                    .poll(
                        () =>
                            advertsFromThisComputer(reader)
                                .filter(
                                    (advert) => advert.heardAt > requestedAt,
                                )
                                .map((advert) => advert.version)
                                .at(-1),
                        {
                            timeout: slowed(30000),
                            message:
                                "Bloom should go on advertising the book, with the version it sent, once the send is over.",
                        },
                    )
                    .toBe(sentVersion);
            },
        );

        await step(
            "Stop Publishing: the dialog offers its Close button, which closes it",
            async () => {
                const dialog = page.locator(".MuiDialog-root.progress-dialog");
                const stop = dialog.getByTestId(
                    "PublishTab.Common.StopPublishing",
                );
                await stop.click();
                await expect(
                    stop,
                    "Stop Publishing should go once the sharing has stopped.",
                ).toHaveCount(0, { timeout: slowed(30000) });
                // Close is the dialog's only filled button once it is done
                // (PublishProgressDialogInner.tsx); its label is localized.
                const close = dialog.locator(
                    ".MuiDialogActions-root button.MuiButton-contained",
                );
                await expect(
                    close,
                    "The dialog should offer its Close button after Stop Publishing.",
                ).toBeVisible({ timeout: slowed(30000) });
                await close.click();
                await expect(
                    dialog,
                    "The Publishing dialog should close.",
                ).toHaveCount(0, { timeout: slowed(30000) });
            },
        );
    } finally {
        await reader.stop();
    }

    // Under --e2e Bloom reports a problem with NonFatalProblem only on stderr.
    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom should have shared and sent the book without reporting a problem.",
    ).toEqual([]);
});
