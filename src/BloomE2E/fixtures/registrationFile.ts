// Bloom keeps the user's registration in Registration.json in the account's own application data
// folder (Registration.cs: ProjectContext.AppDataPath), which the launch fixture does not give each
// Bloom a copy of, as it does for user.config. A test that registers a user (a Team Collection
// needs one) therefore changes the registration of whoever runs the suite, and of every Bloom on
// the computer. The bloomTest fixture keeps the file's bytes before each test and puts them back
// afterwards.

import * as fs from "node:fs";
import * as Path from "node:path";

/** Bloom's registration file. */
export const kRegistrationFile = Path.join(
    process.env.LOCALAPPDATA ?? "",
    "SIL",
    "Bloom",
    "Registration.json",
);

/** The registration file's bytes, or undefined when there is none. */
export function readRegistrationFile(): Buffer | undefined {
    return fs.existsSync(kRegistrationFile)
        ? fs.readFileSync(kRegistrationFile)
        : undefined;
}

/** Put the registration file back as readRegistrationFile() found it. */
export function restoreRegistrationFile(saved: Buffer | undefined): void {
    const now = readRegistrationFile();
    if (saved === undefined) {
        if (now !== undefined) fs.rmSync(kRegistrationFile);
    } else if (now === undefined || !now.equals(saved)) {
        fs.writeFileSync(kRegistrationFile, saved);
    }
}
