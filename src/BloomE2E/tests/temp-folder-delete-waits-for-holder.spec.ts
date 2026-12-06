// The teardown's delete of a Bloom's temp folder (fixtures/deleteTempFolder.ts
// deleteFolderOnceLetGo) waits out a process that holds a file in it for a moment, and still fails,
// naming the file, when the hold lasts. No Bloom runs here.
//
// BL-17100: after epub-screen-links.spec.ts, three files in its Bloom's TEMP folder were held for
// a moment after that Bloom exited, by a process outside Bloom that let go of them within two
// seconds. Node 24's rmSync failed at once, whatever its maxRetries said, and so did the run.

import { expect, test } from "@playwright/test";
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { deleteFolderOnceLetGo } from "../fixtures/deleteTempFolder";
import { slowed } from "../fixtures/slowMode";

/**
 * Make a folder holding one file, named as Chromium names its temp files, and have another
 * process open that file, sharing nothing, for `holdMs`, or until cleanUp stops it when `holdMs`
 * is "until stopped". Resolves once the file is held.
 */
async function makeFolderWithHeldFile(
    holdMs: number | "until stopped",
): Promise<{
    folder: string;
    file: string;
    holder: ChildProcess;
}> {
    const folder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-held-folder-"),
    );
    const file = Path.join(
        folder,
        "some-temp",
        "16d45065-10b6-4c5f-a0e3-ff85adb2cf90.tmp",
    );
    fs.mkdirSync(Path.dirname(file));
    fs.writeFileSync(file, "held");
    const wait =
        holdMs === "until stopped"
            ? "while ($true) { Start-Sleep -Seconds 1 }"
            : `Start-Sleep -Milliseconds ${holdMs}`;
    // The path goes in through the environment, so no character in it can break the command.
    const holder = spawn(
        "powershell",
        [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `$f = [IO.File]::Open($env:BLOOM_E2E_HELD_FILE, 'Open', 'Read', 'None'); ` +
                `[Console]::Out.WriteLine('held'); [Console]::Out.Flush(); ` +
                `${wait}; $f.Close()`,
        ],
        { env: { ...process.env, BLOOM_E2E_HELD_FILE: file } },
    );
    await new Promise<void>((resolve, reject) => {
        let output = "";
        holder.stdout!.on("data", (chunk) => {
            output += String(chunk);
            if (output.includes("held")) resolve();
        });
        holder.on("exit", (code) =>
            reject(
                new Error(
                    `The process that was to hold ${file} exited (${code}) before it held it.`,
                ),
            ),
        );
    });
    return { folder, file, holder };
}

/** Let the holder go and delete what is left. */
async function cleanUp(folder: string, holder: ChildProcess): Promise<void> {
    if (holder.exitCode === null) {
        const exited = new Promise((resolve) => holder.once("exit", resolve));
        holder.kill();
        await exited;
    }
    fs.rmSync(folder, { recursive: true, force: true });
}

test.skip(
    process.platform !== "win32",
    "Holding a file so that it cannot be deleted is Windows behavior.",
);

test("the temp folder's delete waits for a process that holds a file in it for a moment", async () => {
    // Long enough that the plain delete below still meets the hold on a busy machine, and well
    // inside the 15 s that the teardown waits.
    const { folder, holder } = await makeFolderWithHeldFile(4000);
    try {
        expect(
            () => fs.rmSync(folder, { recursive: true, force: true }),
            "a plain delete fails while the file is held, so the test holds it as Windows " +
                "would for the process outside Bloom",
        ).toThrow();
        await deleteFolderOnceLetGo(folder, slowed(15000));
        expect(
            fs.existsSync(folder),
            "the folder is gone once the holder let go",
        ).toBe(false);
    } finally {
        await cleanUp(folder, holder);
    }
});

test("the temp folder's delete fails, naming the held file and its holder, when the hold outlasts the wait", async () => {
    const { folder, file, holder } =
        await makeFolderWithHeldFile("until stopped");
    try {
        const started = Date.now();
        const failure = await deleteFolderOnceLetGo(folder, slowed(1000)).then(
            () => undefined,
            (error: Error) => error,
        );
        expect(
            failure,
            "the delete of a folder still held after the wait fails",
        ).toBeInstanceOf(Error);
        expect(
            Date.now() - started,
            "the delete kept trying for the whole wait before it failed",
        ).toBeGreaterThanOrEqual(1000);
        expect(failure!.message, "the failure names the held file").toContain(
            `${file} (file, EBUSY)`,
        );
        expect(
            failure!.message,
            "the failure names the process that holds the file",
        ).toContain(`${file} is open in: powershell.exe (pid ${holder.pid})`);
        expect(fs.existsSync(file), "the held file is still there").toBe(true);
    } finally {
        await cleanUp(folder, holder);
    }
});
