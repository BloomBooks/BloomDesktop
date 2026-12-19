// What openBloom.mjs and doInBloom.mjs share: where an open Bloom keeps its files, how to tell that
// it is still the Bloom that was opened, and how plain Node loads the e2e suite's TypeScript.
//
// Each open Bloom has a folder of its own, %TEMP%\bloom-open\<worktree key>\<name>, which holds its
// copy of the collection, its user settings, its log, and session.json. The worktree key keeps two
// worktrees from ever seeing, replacing or stopping each other's Blooms.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getDefaultRepoRoot } from "./bloomProcessCommon.mjs";

export const repoRoot = getDefaultRepoRoot();
export const e2eRoot = path.join(repoRoot, "src", "BloomE2E");

/** The folder that holds every worktree's open Blooms, and the problem books downloaded for them. */
export const openBloomRoot = () =>
    // Windows can give the temp folder in its 8.3 form, while Bloom reports long paths.
    path.join(fs.realpathSync.native(os.tmpdir()), "bloom-open");

/** The folder that holds the open Blooms of one worktree. */
export const sessionsFolder = (root = repoRoot) =>
    path.join(
        openBloomRoot(),
        createHash("sha1")
            .update(path.resolve(root).toLowerCase())
            .digest("hex")
            .slice(0, 8),
    );

/** A name that is safe as a folder name, made from a card id or a collection's name. */
export const toSessionName = (text) =>
    text
        .normalize("NFC")
        .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-")
        .slice(0, 40)
        .replace(/^[-.]+|[-.]+$/g, "");

/** Whether two session names mean one session: Windows gives names that differ only in case one folder. */
export const isSameSessionName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** What is recorded about every Bloom opened in `folder`, including any that has since gone. */
export const readSessions = (folder = sessionsFolder()) =>
    (fs.existsSync(folder) ? fs.readdirSync(folder) : [])
        .map((name) => path.join(folder, name, "session.json"))
        .filter((file) => fs.existsSync(file))
        .map((file) => JSON.parse(fs.readFileSync(file, "utf8")));

/**
 * The session called `name`, or the only one when no name is given. Throws, listing what is open,
 * when that does not settle it.
 */
export const chooseSession = (sessions, name) => {
    const open = sessions.map((s) => s.name).join(", ") || "none";
    if (name) {
        const found = sessions.find((s) => isSameSessionName(s.name, name));
        if (!found)
            throw new Error(
                `This worktree has no open Bloom called "${name}". Open: ${open}.`,
            );
        return found;
    }
    if (sessions.length === 1) return sessions[0];
    throw new Error(
        sessions.length === 0
            ? "This worktree has no open Bloom. Open one with openBloom.mjs."
            : `Several Blooms are open; say which with --name. Open: ${open}.`,
    );
};

/**
 * Whether `info`, what the Bloom on a session's port says about itself, is that session's Bloom. The
 * settings folder belongs to one session alone, so it settles this where a port or a process id,
 * which Windows gives out again, would not.
 */
export const isSessionsBloom = (session, info) =>
    !!info?.userSettingsFolder &&
    path.resolve(info.userSettingsFolder).toLowerCase() ===
        path.resolve(session.settingsDir).toLowerCase();

/** What the Bloom of `session` says about itself, or undefined when it no longer answers. */
export const askSessionsBloom = async (session) => {
    try {
        // Bloom's server accepts only "localhost" as the host.
        const response = await fetch(
            `http://localhost:${session.httpPort}/bloom/api/common/instanceInfo`,
            { signal: AbortSignal.timeout(10000) },
        );
        const info = await response.json();
        return isSessionsBloom(session, info) ? info : undefined;
    } catch {
        return undefined;
    }
};

/** The sessions of this worktree whose Bloom is running. */
export const liveSessions = async () => {
    const sessions = readSessions();
    const answers = await Promise.all(sessions.map(askSessionsBloom));
    return sessions.filter((_, i) => answers[i]);
};

let hooksRegistered = false;

/**
 * Import a module of src/BloomE2E, such as "helpers/collection.ts", into plain Node, which runs
 * TypeScript but does not supply the extension that the suite's imports leave out.
 */
export const importE2e = async (relativePath) => {
    if (!hooksRegistered) {
        try {
            createRequire(path.join(e2eRoot, "package.json")).resolve(
                "@playwright/test",
            );
        } catch {
            throw new Error(
                "src/BloomE2E has no packages yet. Run: pnpm -C src/BloomE2E install --frozen-lockfile",
            );
        }
        hooksRegistered = true;
        const standIn = new URL(
            "./playwrightOutsideRunner.mjs",
            import.meta.url,
        ).href;
        registerHooks({
            resolve(specifier, context, next) {
                if (
                    specifier === "@playwright/test" &&
                    !context.parentURL?.includes("node_modules")
                )
                    return { url: standIn, shortCircuit: true };
                try {
                    return next(specifier, context);
                } catch (error) {
                    if (!specifier.startsWith(".")) throw error;
                    return next(`${specifier}.ts`, context);
                }
            },
        });
    }
    return import(pathToFileURL(path.join(e2eRoot, relativePath)).href);
};
