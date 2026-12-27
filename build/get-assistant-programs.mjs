// Puts the two programs that the Assistant needs into DistFiles, from where they go into the installer:
//   DistFiles/node/     runs the Assistant's tools (assistant-skills/tools)
//   DistFiles/git/      keeps the copies of the person's books (assistant-skills/tools/snapshot)
// init.sh and the installer build run it. It downloads nothing when the right versions are there already.
//
// Of Git we take only git.exe and the libraries that it loads, 8 MB of 120. That is enough for the commands
// that snapshot.mjs uses, which all work on local files. It cannot reach a server.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// To change a version, change its url and its hash, and run the tests of assistant-skills/tools/snapshot with
// BLOOM_ASSISTANT_GIT set to the new git.exe.
const kNode = {
    url: "https://nodejs.org/dist/v24.20.0/win-x64/node.exe",
    license: "https://raw.githubusercontent.com/nodejs/node/v24.20.0/LICENSE",
    sha256: "5c976096e04e5c2c1f091938926234cc9fbebfe9787ddd149351b3b0ecc707b5",
};
// Why the real Git, and not LibGit2Sharp, for the copies that Undo needs: the snapshot tool must also
// work for an AI that runs outside of Bloom, in its own window, when no Bloom is running. LibGit2Sharp
// can be used only from Bloom's own code. If we ever support only the Assistant, or give Bloom.exe a
// snapshot command that is quick enough to start for each save, LibGit2Sharp is the better choice: the
// snapshots need only basic operations, which it has; it runs no programs named in a repository's
// settings, which with Git we have to prevent (see writeGitSettings in snapshot.mjs); it is about 2 MB
// instead of 7.7; and it is one program less to ship. We did not measure its speed. The JavaScript ones
// (isomorphic-git, es-git) save too little to matter.
const kGit = {
    url: "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip",
    sha256: "e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28",
};
const kGitFiles = [
    "git.exe",
    "libiconv-2.dll",
    "libintl-8.dll",
    "libpcre2-8-0.dll",
    "libz-1.dll",
];

const distFiles = fileURLToPath(new URL("../DistFiles/", import.meta.url));

async function download(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

async function downloadChecked({ url, sha256 }) {
    const bytes = await download(url);
    const found = crypto.createHash("sha256").update(bytes).digest("hex");
    if (found !== sha256)
        throw new Error(`${url} has the hash ${found}, and not ${sha256}`);
    return bytes;
}

/**
 * Makes `target` with `make(folder)`, unless it was made from the same download already. It is made beside its
 * place and then moved, so that an interrupted run leaves nothing half done.
 */
async function ensure(target, { url }, make) {
    const stamp = path.join(target, "source.txt");
    if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === url) return;
    console.log(`Getting ${url}`);
    const partial = `${target}.partial`;
    fs.rmSync(partial, { recursive: true, force: true });
    fs.mkdirSync(partial, { recursive: true });
    await make(partial);
    fs.writeFileSync(path.join(partial, "source.txt"), url);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(partial, target);
}

async function getGit(folder) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mingit-"));
    try {
        const zip = path.join(temp, "git.zip");
        fs.writeFileSync(zip, await downloadChecked(kGit));
        // Windows brings a tar that reads zip files. Git Bash has another one, which does not.
        const tar = path.join(process.env.SystemRoot, "System32", "tar.exe");
        const { status, stderr } = spawnSync(tar, ["-xf", zip, "-C", temp]);
        if (status !== 0) throw new Error(`tar failed: ${stderr}`);
        for (const name of kGitFiles)
            fs.copyFileSync(
                path.join(temp, "ucrt64", "bin", name),
                path.join(folder, name),
            );
        fs.copyFileSync(
            path.join(temp, "LICENSE.txt"),
            path.join(folder, "LICENSE.txt"),
        );
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
    // It must run without any other Git on the PATH.
    const { stdout, error } = spawnSync(
        path.join(folder, "git.exe"),
        ["--version"],
        { env: { SystemRoot: process.env.SystemRoot }, encoding: "utf8" },
    );
    if (!/^git version/.test(stdout ?? ""))
        throw new Error(`git.exe does not run by itself. ${error ?? ""}`);
}

async function getNode(folder) {
    fs.writeFileSync(
        path.join(folder, "node.exe"),
        await downloadChecked(kNode),
    );
    fs.writeFileSync(
        path.join(folder, "LICENSE"),
        await download(kNode.license),
    );
}

await Promise.all([
    ensure(path.join(distFiles, "git"), kGit, getGit),
    ensure(path.join(distFiles, "node"), kNode, getNode),
]);
