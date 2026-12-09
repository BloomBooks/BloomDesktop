// A stand-in for Bloom Reader on the local network, for tests of Publish > BloomPUB > Share over
// Wi-Fi. It does what Bloom Reader's NewBookListenerService and SyncServer do, on the same ports:
//
// - listens for the adverts that Bloom broadcasts on UDP port 5913 (WiFiAdvertiser), each a JSON
//   object naming the book and where Bloom is;
// - asks for the book by sending its own address and name to UDP port 5915 (BloomReaderUDPListener);
// - takes the BloomPUB that Bloom then posts to http://<its address>:5914/putfile?path=<file name>
//   (WiFiPublisher.UploadToDevice).
//
// The ports are fixed by Bloom and Bloom Reader, so only one of these can run on a machine at a time.
// It takes books only on the loopback address, so a reader of Bloom's must give 127.0.0.1 as its
// address, and nothing else on the network can send it anything.

import * as dgram from "node:dgram";
import * as http from "node:http";

/** Bloom's advertising port (WiFiAdvertiser._portForBroadcast). */
const kAdvertPort = 5913;
/** The port Bloom Reader takes books on (WiFiPublisher.UploadToDevice, Bloom Reader's SyncServer). */
const kBookPort = 5914;
/** The port Bloom listens on for requests for the book (BloomReaderUDPListener._portToListen). */
const kRequestPort = 5915;
/** The largest book the fake reader takes; a test's book is far smaller. */
const kMaxBookBytes = 100 * 1024 * 1024;

/** One advert, as WiFiAdvertiser.UpdateAdvertisementBasedOnCurrentIpAddress writes it. */
export interface IBloomReaderAdvert {
    title: string;
    version: string;
    language: string;
    protocolVersion: string;
    sender: string;
    senderIP: string;
    /** When the fake reader heard it (Date.now()). */
    heardAt: number;
}

/** One book that Bloom posted to the fake reader. */
export interface IReceivedBook {
    method: string;
    /** The request's path, such as "/putfile". */
    path: string;
    /** The `path` query parameter: the file name Bloom gives the book. */
    fileName: string;
    contentType: string | undefined;
    body: Buffer;
}

export class FakeBloomReader {
    public readonly adverts: IBloomReaderAdvert[] = [];
    public readonly books: IReceivedBook[] = [];
    /** Adverts that were not JSON, kept so that a failure can show them. */
    public readonly unreadableAdverts: string[] = [];

    private constructor(
        private readonly advertSocket: dgram.Socket,
        private readonly bookServer: http.Server,
    ) {
        advertSocket.on("message", (data) => {
            const text = data.toString("utf8");
            try {
                this.adverts.push({ ...JSON.parse(text), heardAt: Date.now() });
            } catch {
                this.unreadableAdverts.push(text);
            }
        });
        bookServer.on("request", (request, response) => {
            const chunks: Buffer[] = [];
            let size = 0;
            request.on("data", (chunk: Buffer) => {
                size += chunk.length;
                if (size > kMaxBookBytes) {
                    response.writeHead(413);
                    response.end();
                    request.destroy();
                    return;
                }
                chunks.push(chunk);
            });
            request.on("end", () => {
                if (size > kMaxBookBytes) return;
                const url = new URL(request.url ?? "/", "http://fake-reader");
                this.books.push({
                    method: request.method ?? "",
                    path: url.pathname,
                    fileName: url.searchParams.get("path") ?? "",
                    contentType: request.headers["content-type"],
                    body: Buffer.concat(chunks),
                });
                response.writeHead(200);
                response.end();
            });
        });
    }

    /**
     * Start listening for adverts and for books. Fails with a message that names the port when
     * something else on this machine already has one of them, such as a second run of a test that
     * uses this.
     */
    public static async start(): Promise<FakeBloomReader> {
        const advertSocket = dgram.createSocket({
            type: "udp4",
            reuseAddr: true,
        });
        await new Promise<void>((resolve, reject) => {
            advertSocket.once("error", (error) =>
                reject(
                    new Error(
                        `The fake Bloom Reader could not listen for adverts on UDP port ${kAdvertPort}: ${error.message}`,
                    ),
                ),
            );
            advertSocket.bind(kAdvertPort, () => resolve());
        });
        const bookServer = http.createServer();
        try {
            await new Promise<void>((resolve, reject) => {
                bookServer.once("error", (error) =>
                    reject(
                        new Error(
                            `The fake Bloom Reader could not take books on TCP port ${kBookPort}: ${error.message}`,
                        ),
                    ),
                );
                bookServer.listen(kBookPort, "127.0.0.1", () => resolve());
            });
        } catch (error) {
            advertSocket.close();
            throw error;
        }
        return new FakeBloomReader(advertSocket, bookServer);
    }

    /**
     * Ask Bloom for the book it advertises, as Bloom Reader does when a person taps an advertised
     * book: send this device's address and name to Bloom's request port at `desktopAddress`.
     */
    public async requestBook(
        desktopAddress: string,
        deviceAddress: string,
        deviceName: string,
    ): Promise<void> {
        const socket = dgram.createSocket("udp4");
        try {
            const message = Buffer.from(
                JSON.stringify({ deviceAddress, deviceName }),
                "utf8",
            );
            await new Promise<void>((resolve, reject) =>
                socket.send(message, kRequestPort, desktopAddress, (error) =>
                    error ? reject(error) : resolve(),
                ),
            );
        } finally {
            socket.close();
        }
    }

    /** Stop listening. */
    public async stop(): Promise<void> {
        await Promise.all([
            new Promise<void>((resolve) =>
                this.advertSocket.close(() => resolve()),
            ),
            new Promise<void>((resolve) => {
                this.bookServer.closeAllConnections();
                this.bookServer.close(() => resolve());
            }),
        ]);
    }
}
