// A Bloom that the launch fixture starts keeps the user's registration in Registration.json in its
// own user-settings folder (helpers/registration.ts, registrationFileOf), never in the registration
// of whoever runs the suite. The worker's Bloom keeps that folder from test to test, so a test that
// registers a user (a Team Collection needs one) would leave that user registered for the next
// test in the worker. So whatever registers a user first calls noteTestChangesRegistration with the
// file it changes, and the bloomTest fixture puts each file noted during a test back as it was when
// it was first noted. A test that noted nothing leaves every registration file alone.

import * as fs from "node:fs";
import * as Path from "node:path";

/** Each registration file noted since startWatchingRegistration(), with its bytes then. */
const noted = new Map<string, Buffer | undefined>();

/**
 * Say that the running test is about to change the registration in `file`, so that the bloomTest
 * fixture puts the file back after the test. Whatever registers a user calls this before it does.
 */
export function noteTestChangesRegistration(file: string): void {
    if (!noted.has(file)) noted.set(file, readRegistrationFile(file));
}

/** Called by the bloomTest fixture as each test starts. */
export function startWatchingRegistration(): void {
    noted.clear();
}

/**
 * Put back each registration file that the running test noted; called by the bloomTest fixture as
 * each test ends. A file whose folder is gone (a teammate's Bloom that the test has cleaned up)
 * has nothing to put back.
 */
export function restoreNotedRegistrations(): void {
    for (const [file, saved] of noted)
        if (fs.existsSync(Path.dirname(file)))
            restoreRegistrationFile(file, saved);
}

/** The bytes of the registration file `file`, or undefined when there is none. */
export function readRegistrationFile(file: string): Buffer | undefined {
    return fs.existsSync(file) ? fs.readFileSync(file) : undefined;
}

/** Put the registration file `file` back as readRegistrationFile() found it. */
export function restoreRegistrationFile(
    file: string,
    saved: Buffer | undefined,
): void {
    const now = readRegistrationFile(file);
    if (saved === undefined) {
        if (now !== undefined) fs.rmSync(file);
    } else if (now === undefined || !now.equals(saved)) {
        fs.writeFileSync(file, saved);
    }
}
