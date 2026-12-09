import { execFileSync } from "child_process";
import * as fs from "fs";
import * as Path from "path";
import { runPowerShell } from "./fileExplorer";
import { slowed } from "../fixtures/slowMode";

/** A folder of this computer that a test reaches through a network drive letter. */
export interface IMappedNetworkDrive {
    /** The drive letter, such as "N". */
    letter: string;
    /** The root of the drive, such as "N:\\", which is the mapped folder. */
    root: string;
    /** The share path the letter is mapped to, such as "\\\\localhost\\C$\\Users\\me\\x". */
    sharePath: string;
    /** Remove the mapping. Safe to call twice. */
    unmap: () => void;
}

/**
 * Map a free drive letter to `localFolder` through this computer's own administrative share of
 * its drive (\\localhost\C$\...), as `net use N: \\<this computer>\...` does for a person. Windows
 * then treats the letter as a network drive: every file Bloom opens there goes through SMB, as it
 * would on a server. The mapping lasts for this logon session only (/persistent:no), so a run
 * that dies leaves nothing for the next logon.
 *
 * Reading an administrative share needs an administrator's account, which a developer's machine
 * and the CI runner both have. Throws, with what `net use` said, when the mapping fails.
 */
export function mapFolderAsNetworkDrive(
    localFolder: string,
): IMappedNetworkDrive {
    const full = Path.resolve(localFolder);
    const match = /^([A-Za-z]):\\(.*)$/.exec(full);
    if (!match)
        throw new Error(
            `${full} is not on a local drive, so it cannot be shared through an administrative share.`,
        );
    const sharePath = `\\\\localhost\\${match[1].toUpperCase()}$\\${match[2]}`;
    const letter = findFreeDriveLetter();
    try {
        execFileSync(
            "net",
            ["use", `${letter}:`, sharePath, "/persistent:no"],
            { encoding: "utf8", stdio: "pipe", timeout: slowed(60000) },
        );
    } catch (error) {
        const failure = error as { stdout?: string; stderr?: string };
        throw new Error(
            `Could not map ${letter}: to ${sharePath}: ` +
                `${(failure.stderr || failure.stdout || String(error)).trim()}`,
            { cause: error },
        );
    }
    let mapped = true;
    return {
        letter,
        root: `${letter}:\\`,
        sharePath,
        unmap: () => {
            if (!mapped) return;
            mapped = false;
            execFileSync("net", ["use", `${letter}:`, "/delete", "/y"], {
                encoding: "utf8",
                stdio: "pipe",
                timeout: slowed(60000),
            });
        },
    };
}

/**
 * The drive type that Windows reports for a drive letter, as .NET names it: "Network" for a
 * mapped network drive, "Fixed" for a local disk.
 */
export async function getDriveType(letter: string): Promise<string> {
    return runPowerShell(
        `[System.IO.DriveInfo]::new('${letter}').DriveType.ToString()`,
        {},
        slowed(30000),
    );
}

/** A drive letter that nothing uses, from the end of the alphabet, where mappings usually go. */
function findFreeDriveLetter(): string {
    for (let code = "Z".charCodeAt(0); code >= "H".charCodeAt(0); code--) {
        const letter = String.fromCharCode(code);
        if (!fs.existsSync(`${letter}:\\`)) return letter;
    }
    throw new Error("No drive letter from H to Z is free to map.");
}
