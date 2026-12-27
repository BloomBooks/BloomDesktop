// Puts the two programs that the Assistant needs where Bloom looks for them (AssistantPrograms.cs), the folder that
// DistFiles/assistant-programs.json names, in %LOCALAPPDATA%\SIL\Bloom:
//   node/     runs the Assistant's tools (assistant-skills/tools)
//   git/      keeps the copies of the person's books (assistant-skills/tools/snapshot)
// init.sh and the nightly tests run it. It downloads nothing when they are there already.
//
// A person's Bloom gets the same folder as one zip from our own server. To make that zip:
//   node build/get-assistant-programs.mjs --zip <where to write it>
// Then put what this prints into DistFiles/assistant-programs.json, and the zip at the address in there.
//
// Of Git we take only git.exe and the libraries that it loads, 8 MB of 120. That is enough for the commands
// that snapshot.mjs uses, which all work on local files. It cannot reach a server.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

// To change a version, change its url and its hash here, and the folder and the address in assistant-programs.json. Make a
// new zip, and run the tests of assistant-skills/tools/snapshot with BLOOM_ASSISTANT_GIT set to the new git.exe.
const kNode = {
    version: "node-24.20.0",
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
// instead of 7.7; and it is one program less to download. We did not measure its speed. The JavaScript ones
// (isomorphic-git, es-git) save too little to matter.
const kGit = {
    version: "git-2.56.1.2",
    url: "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip",
    sha256: "e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28",
};

// files: what must be there for the programs to work. The licenses come on top of these.
const { folder: folderName, files } = JSON.parse(
    fs.readFileSync(
        new URL("../DistFiles/assistant-programs.json", import.meta.url),
        "utf8",
    ),
);
const target = path.join(process.env.LOCALAPPDATA, "SIL", "Bloom", folderName);

// Windows brings a tar that reads and writes zip files. Git Bash has another one, which does not.
function runTar(args) {
    const tar = path.join(process.env.SystemRoot, "System32", "tar.exe");
    const { status, stderr } = spawnSync(tar, args);
    if (status !== 0) throw new Error(`tar failed: ${stderr}`);
}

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

async function getGit(folder) {
    fs.mkdirSync(folder, { recursive: true });
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mingit-"));
    try {
        const zip = path.join(temp, "git.zip");
        fs.writeFileSync(zip, await downloadChecked(kGit));
        runTar(["-xf", zip, "-C", temp]);
        for (const name of files
            .filter((file) => file.startsWith("git/"))
            .map((file) => path.basename(file)))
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
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
        path.join(folder, "node.exe"),
        await downloadChecked(kNode),
    );
    fs.writeFileSync(
        path.join(folder, "LICENSE"),
        await download(kNode.license),
    );
}

const isComplete = () =>
    files.every((file) => fs.existsSync(path.join(target, file)));

/** Makes the folder beside its place and then moves it, so that an interrupted run leaves nothing half done. */
async function getPrograms() {
    console.log(`Getting Node and Git for ${target}`);
    const partial = `${target}.${process.pid}.partial`;
    try {
        await Promise.all([
            getNode(path.join(partial, "node")),
            getGit(path.join(partial, "git")),
        ]);
        // Another run, or a Bloom, can have put them there in the meantime.
        if (isComplete()) return;
        fs.rmSync(target, { recursive: true, force: true });
        fs.renameSync(partial, target);
    } finally {
        fs.rmSync(partial, { recursive: true, force: true });
    }
}

function writeZip(zip) {
    fs.rmSync(zip, { force: true });
    runTar(["-a", "-cf", zip, "-C", target, "node", "git"]);
    const bytes = fs.readFileSync(zip);
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    console.log(`"sha256": "${sha256}",\n"size": ${bytes.length}`);
}

// Bloom never replaces a folder that is complete, so another version must have another name.
for (const { version } of [kNode, kGit])
    if (!folderName.includes(version))
        throw new Error(
            `The folder in assistant-programs.json must name version ${version}`,
        );
if (!isComplete()) await getPrograms();
const { values } = parseArgs({ options: { zip: { type: "string" } } });
if (values.zip) writeZip(path.resolve(values.zip));
