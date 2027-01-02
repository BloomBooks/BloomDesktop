import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { restartOnInstallPlugin } from "../restartOnInstall.mjs";

const pollIntervalMs = 20;
const runningViteVersion = "7.3.8";

function makeFakeServer(root: string) {
    return {
        config: { root, logger: { info: vi.fn(), warn: vi.fn() } },
        restart: vi.fn(() => Promise.resolve()),
        httpServer: new EventEmitter(),
    };
}

// fs.watchFile takes its first look at the file in the background, and a change made
// before that look is part of what it starts from, not a change. So each helper below makes
// its change again, with a later modification time, on every retry of vi.waitFor, until a
// poll has seen one.

let secondsAhead = 0;

// Writes the content with a modification time later than any before it.
function writeWithNewTime(filePath: string, content: string) {
    fs.writeFileSync(filePath, content);
    secondsAhead += 5;
    const later = new Date(Date.now() + secondsAhead * 1000);
    fs.utimesSync(filePath, later, later);
}

// Makes the change until fs.watchFile reports one. Node calls every listener on one file
// from the same poll, in the order that they were added, so once this resolves, the
// plugin's listener (added earlier, when it is still watching) has seen the change too.
async function changeUntilPolled(filePath: string, change: () => void) {
    let polled = false;
    const listener = () => {
        polled = true;
    };
    fs.watchFile(filePath, { interval: pollIntervalMs }, listener);
    try {
        await vi.waitFor(() => {
            if (!polled) {
                change();
            }
            expect(polled).toBe(true);
        });
    } finally {
        fs.unwatchFile(filePath, listener);
    }
}

describe("restartOnInstallPlugin", () => {
    let root: string;
    let lockfilePath: string;
    let server: ReturnType<typeof makeFakeServer>;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), "restart-on-install-"));
        fs.mkdirSync(path.join(root, "node_modules", ".pnpm"), {
            recursive: true,
        });
        lockfilePath = path.join(root, "node_modules", ".pnpm", "lock.yaml");
        fs.writeFileSync(lockfilePath, "config-r: 1.0.0-alpha.41\n");
        installVite(runningViteVersion);
        server = makeFakeServer(root);
    });

    afterEach(() => {
        server.httpServer.emit("close");
        fs.rmSync(root, { recursive: true, force: true });
    });

    function startPlugin() {
        const plugin = restartOnInstallPlugin({ pollIntervalMs });
        // Vite calls the hook with a context that names the version of the running Vite.
        (plugin.configureServer as (this: unknown, s: unknown) => void).call(
            { meta: { viteVersion: runningViteVersion } },
            server,
        );
    }

    function installVite(version: string) {
        const vitePackagePath = path.join(
            root,
            "node_modules",
            "vite",
            "package.json",
        );
        fs.mkdirSync(path.dirname(vitePackagePath), { recursive: true });
        fs.writeFileSync(vitePackagePath, JSON.stringify({ version }));
    }

    function rewriteLockfile(content: string) {
        return changeUntilPolled(lockfilePath, () =>
            writeWithNewTime(lockfilePath, content),
        );
    }

    it("applies only to the dev server", () => {
        expect(restartOnInstallPlugin().apply).toBe("serve");
    });

    it("restarts the server, re-bundling, when an install changes the lock file", async () => {
        startPlugin();

        await rewriteLockfile("config-r: 1.0.0-alpha.42\n");

        expect(server.restart).toHaveBeenCalledTimes(1);
        expect(server.restart).toHaveBeenCalledWith(true);
        expect(server.config.logger.info).toHaveBeenCalled();
    });

    it("restarts again on a later install while the server is still running", async () => {
        startPlugin();
        await rewriteLockfile("config-r: 1.0.0-alpha.42\n");

        await rewriteLockfile("config-r: 1.0.0-alpha.43\n");

        expect(server.restart).toHaveBeenCalledTimes(2);
    });

    it("does not restart when the lock file is rewritten with the same content", async () => {
        startPlugin();

        await rewriteLockfile("config-r: 1.0.0-alpha.41\n");

        expect(server.restart).not.toHaveBeenCalled();
    });

    it("does not restart while the lock file is missing", async () => {
        startPlugin();

        await changeUntilPolled(lockfilePath, () =>
            fs.rmSync(lockfilePath, { force: true }),
        );

        expect(server.restart).not.toHaveBeenCalled();
    });

    it("does not restart, and says to restart the whole stack, when the install changes Vite itself", async () => {
        startPlugin();

        installVite("7.4.0");
        await rewriteLockfile("vite: 7.4.0\n");

        expect(server.restart).not.toHaveBeenCalled();
        expect(server.config.logger.warn).toHaveBeenCalledWith(
            expect.stringContaining("7.3.8 to 7.4.0"),
            expect.anything(),
        );
    });

    it("stops watching when the server closes", async () => {
        startPlugin();
        server.httpServer.emit("close");

        await rewriteLockfile("config-r: 1.0.0-alpha.42\n");

        expect(server.restart).not.toHaveBeenCalled();
    });
});
