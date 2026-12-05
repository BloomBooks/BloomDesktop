// Bloom keeps the user's registration in Registration.json in the account's own application data
// folder (Registration.cs: ProjectContext.AppDataPath), which the launch fixture does not give each
// Bloom a copy of, as it does for user.config. A test that registers a user (a Team Collection
// needs one) therefore changes the registration of whoever runs the suite, and of every Bloom on
// the computer. The bloomTest fixture keeps the file's bytes before each test, and puts them back
// afterwards when the test changed the registration (noteTestChangesRegistration). A test that
// left it alone leaves the file alone too, so a registration that the developer saves in their own
// Bloom meanwhile is kept.

import * as fs from "node:fs";
import * as Path from "node:path";

/** Bloom's registration file. */
export const kRegistrationFile = Path.join(
    process.env.LOCALAPPDATA ?? "",
    "SIL",
    "Bloom",
    "Registration.json",
);

let changedByTest = false;

/**
 * Say that the running test changes Bloom's registration, so that the bloomTest fixture puts the
 * registration file back after it. Whatever registers a user calls this before it does.
 */
export function noteTestChangesRegistration(): void {
    changedByTest = true;
}

/**
 * Whether the running test said that it changes the registration, since
 * startWatchingRegistration(); called by the bloomTest fixture.
 */
export function testChangedRegistration(): boolean {
    return changedByTest;
}

/** Called by the bloomTest fixture as each test starts. */
export function startWatchingRegistration(): void {
    changedByTest = false;
}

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
