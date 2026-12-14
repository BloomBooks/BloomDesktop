// A dev-server plugin (vite.config.mts) that restarts the Vite dev server after a package
// install. Vite compares its pre-bundled dependencies (node_modules/.vite/deps) with the
// install's lock file only when the server starts, so a server that keeps running through a
// `pnpm install` goes on serving the old copy of every pre-bundled package. A page that
// imports something that only the new version exports then fails to load, and Bloom stays on
// its loading spinner; reloading the page or restarting Bloom does not help.
// The restart covers what Vite serves. The files that dev.mjs copies from node_modules into
// output/browser when the stack starts (jQuery, the ePUB reader) are copied again only when
// the whole stack restarts.

import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";

/**
 * @param {string} filePath
 * @returns {string | undefined} a hash of the file's content, or undefined when it cannot be read
 */
function hashOfFile(filePath) {
    try {
        return createHash("sha1")
            .update(fs.readFileSync(filePath))
            .digest("hex");
    } catch {
        return undefined;
    }
}

/**
 * @param {{ pollIntervalMs?: number }} [options]
 *   pollIntervalMs: how often to check the lock file.
 * @returns {import("vite").Plugin}
 */
export function restartOnInstallPlugin(options = {}) {
    return {
        name: "restart-on-install",
        apply: "serve",
        configureServer(server) {
            // The file that pnpm rewrites at the end of an install, and the one whose hash
            // Vite keeps with its pre-bundled dependencies.
            const lockfilePath = path.join(
                server.config.root,
                "node_modules/.pnpm/lock.yaml",
            );
            let lastHash = hashOfFile(lockfilePath);

            const onLockfileTouched = () => {
                const hash = hashOfFile(lockfilePath);
                // A lock file that is missing or rewritten with the same content means
                // nothing new to bundle.
                if (hash === undefined || hash === lastHash) {
                    return;
                }
                lastHash = hash;
                server.config.logger.info(
                    "Packages changed (node_modules/.pnpm/lock.yaml); restarting the dev server so that it pre-bundles the new versions.",
                    { timestamp: true },
                );
                void server.restart(true);
            };

            fs.watchFile(
                lockfilePath,
                { interval: options.pollIntervalMs ?? 1000, persistent: false },
                onLockfileTouched,
            );
            // A restart closes this server's httpServer, and the new server makes a new
            // instance of this plugin, which watches the file itself. A restart that fails
            // leaves this server running, so this instance keeps watching until then.
            server.httpServer?.once("close", () =>
                fs.unwatchFile(lockfilePath, onLockfileTouched),
            );
        },
    };
}
