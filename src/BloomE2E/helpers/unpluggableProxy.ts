// A web proxy that carries a launched Bloom's internet traffic to the real servers, slowly, and
// whose "cable" a test can pull and plug in again. Restart Bloom with IRelaunchChanges.proxy set to
// its url, and every request that Bloom's own code makes to the internet (its update check and
// Velopack's download among them) goes through it, while Bloom's server and its browser, which
// talk over localhost, keep working.
//
// It slows what the servers send to `bytesPerSecond`, so that a download that takes a second on a
// fast network lasts long enough for a test to pull the cable partway through it. Pulling the
// cable resets every connection that it carries, and refuses each new one with 502 Bad Gateway, as
// helpers/refusingProxy.ts does, until the test plugs it in again. To Bloom, that is a network
// that went away in the middle of a transfer.

import * as http from "node:http";
import * as net from "node:net";
import type { AddressInfo, Socket } from "node:net";

/** What startUnpluggableProxy() returns. */
export interface IUnpluggableProxy {
    /** The proxy's address, for IRelaunchChanges.proxy, e.g. "http://127.0.0.1:5123". */
    url: string;
    /** How many bytes the servers have sent through the proxy since it started. */
    bytesReceived: () => number;
    /**
     * Reset every connection that the proxy carries now, and refuse every new one, until
     * plugIn(). Returns how many sockets to or from a server it reset, 0 when it carried none.
     */
    pullCable: () => number;
    /** Carry connections to the servers again. */
    plugIn: () => void;
    /** Stop listening and drop every connection. */
    close: () => Promise<void>;
}

/**
 * Start a proxy on a free port of 127.0.0.1 that carries HTTPS tunnels (CONNECT) and plain HTTP
 * requests to the servers that they name, passing on at most `bytesPerSecond` of what each
 * server sends.
 */
export async function startUnpluggableProxy(
    bytesPerSecond: number,
): Promise<IUnpluggableProxy> {
    let received = 0;
    let unplugged = false;
    // Every socket that carries traffic to or from a server, both ends of each connection.
    const carried = new Set<Socket>();
    const listening = new Set<Socket>();

    const carry = (socket: Socket) => {
        carried.add(socket);
        socket.on("close", () => carried.delete(socket));
        // A reset from the other end is what pulling the cable does; it is no error of the proxy.
        socket.on("error", () => socket.destroy());
    };

    // Pass what `from` sends on to `to`, no faster than bytesPerSecond.
    const throttle = (from: Socket, to: Socket) => {
        from.on("data", (chunk: Buffer) => {
            received += chunk.length;
            to.write(chunk);
            from.pause();
            setTimeout(
                () => {
                    if (!from.destroyed) from.resume();
                },
                (chunk.length * 1000) / bytesPerSecond,
            );
        });
        from.on("end", () => to.end());
    };

    const server = http.createServer((request, response) => {
        if (unplugged) {
            response.writeHead(502, { Connection: "close" });
            response.end();
            return;
        }
        // A plain HTTP request through a proxy names its whole URL.
        let target: URL;
        try {
            target = new URL(request.url ?? "");
        } catch {
            response.writeHead(400, { Connection: "close" });
            response.end();
            return;
        }
        const upstream = http.request(target, {
            method: request.method,
            headers: request.headers,
        });
        upstream.on("socket", carry);
        upstream.on("response", (answer) => {
            response.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.on("data", (chunk: Buffer) => {
                received += chunk.length;
                response.write(chunk);
                answer.pause();
                setTimeout(
                    () => answer.resume(),
                    (chunk.length * 1000) / bytesPerSecond,
                );
            });
            answer.on("end", () => response.end());
        });
        upstream.on("error", () => {
            if (!response.headersSent)
                response.writeHead(502, { Connection: "close" });
            response.destroy();
        });
        request.pipe(upstream);
    });

    server.on("connect", (request, client: Socket, head: Buffer) => {
        if (unplugged) {
            client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
            return;
        }
        const [host, port] = (request.url ?? "").split(":");
        carry(client);
        const upstream = net.connect(Number(port) || 443, host, () => {
            client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            if (head.length) upstream.write(head);
            client.pipe(upstream);
            throttle(upstream, client);
        });
        carry(upstream);
        upstream.on("error", () => {
            if (!client.destroyed)
                client.end(
                    "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n",
                );
        });
    });

    server.on("connection", (socket: Socket) => {
        listening.add(socket);
        socket.on("close", () => listening.delete(socket));
    });

    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve());
    });
    const { port } = server.address() as AddressInfo;

    const resetAll = (sockets: Set<Socket>) => {
        const count = sockets.size;
        for (const socket of [...sockets]) socket.resetAndDestroy();
        return count;
    };

    return {
        url: `http://127.0.0.1:${port}`,
        bytesReceived: () => received,
        pullCable: () => {
            unplugged = true;
            // The connections to the servers, and Bloom's connections to the proxy, which a
            // plain HTTP request keeps open between requests.
            const count = resetAll(carried);
            resetAll(listening);
            return count;
        },
        plugIn: () => {
            unplugged = false;
        },
        close: () =>
            new Promise<void>((resolve) => {
                resetAll(carried);
                resetAll(listening);
                server.close(() => resolve());
            }),
    };
}
