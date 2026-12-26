// What happens when a person presses Report in the notice that Bloom shows when the .bloomCollection
// file of a collection is damaged. For a registered person, Bloom sends the report itself, with the
// .bloomCollection file attached (Program.ReportErrorOpeningProjectWindow, ProblemReportApi
// .SendReportWithoutUI). Nothing may reach Bloom's real issue tracker from a test, so this Bloom runs
// behind a proxy that refuses everything (refusingProxy.ts): it tries the tracker, fails, says so,
// and leaves the report as a zip in its temp folder for the person to email.
//
// The notices at startup are plain WinForms windows, so the test reads them and presses their
// buttons over UI Automation (winformsProblemBox.ts).

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "@playwright/test";
import {
    findBloomExe,
    LAUNCH_DEADLINE_MS,
    launchBloomIntoChooser,
    launchWithDontDisturb,
    writeNewCollection,
    type ILaunchedChooserBloom,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { readZip } from "../helpers/bulkBloomPub";
import { kYouTrackHost } from "../helpers/offlineProblemReport";
import { startRefusingProxy } from "../helpers/refusingProxy";
import { kTestUser } from "../helpers/teamCollection";
import {
    killBloomsWithCommandLine,
    readAndCloseBloomProblemBox,
} from "../helpers/winformsProblemBox";

// Under --e2e Bloom quits where it would show the notice, so this Bloom runs without it, and its
// notices and its Choose Collection dialog take the developer's keyboard. It runs where Bloom
// behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
test.skip(
    launchWithDontDisturb(),
    "The notice would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
);

test("Report in the notice about a collection that failed to load tries the issue tracker and leaves the report as a zip [Test Case ID 757]", async () => {
    // A Debug build of Bloom asserts on the way to sending the report (UrlLookup.LookupUrl, and
    // offline ProblemReportApi.SubmitToYouTrack), and without --e2e each assert waits for a person
    // in a "Debug.Assert failed" box (BloomAssertListener.cs). Windows shows that box in a process of
    // its own, one such box at a time, so a test can neither tie it to its Bloom nor count on it
    // showing. A Release build, which the nightly runs, has no asserts.
    test.skip(
        /[\\/]output[\\/]Debug[\\/]/i.test(findBloomExe()),
        "A Debug Bloom stops at a Debug.Assert box on the way to sending the report; build Release to run it.",
    );
    test.setTimeout(LAUNCH_DEADLINE_MS + slowed(300000));
    const tempRoot = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-load-report-"),
    );
    // A name of its own, so that the notices can only be about this collection, and so that the
    // command line that holds it picks out this test's Bloom.
    const name = `load-report-${randomUUID()}`;
    const collectionFile = Path.join(
        writeNewCollection(tempRoot, { name, languages: ["en"] }),
        `${name}.bloomCollection`,
    );
    // Cut the file off half way, as a full disk or an interrupted sync leaves one.
    const whole = fs.readFileSync(collectionFile, "utf8");
    fs.writeFileSync(collectionFile, whole.slice(0, whole.length / 2), "utf8");

    const message = `Bloom had a problem loading the ${name} collection.`;
    // Program.ReportErrorOpeningProjectWindow and SendReportWithoutUI write these in English only.
    const couldNotSend =
        "Failed to report issue. Please email Bloom team manually.";

    const proxy = await startRefusingProxy();
    let launched: ILaunchedChooserBloom | undefined;
    const launching = launchBloomIntoChooser(
        { name: "unused", languages: ["en"] },
        {
            startOnUnloadableCollection: collectionFile,
            // Only a registered person's report is sent by Bloom itself, with the collection file.
            registeredAs: kTestUser,
            // Every request that Bloom's own code makes to the internet goes to the proxy, which
            // refuses it. The report goes out on an HttpClient with .NET's default proxy, which
            // takes HTTPS_PROXY from the environment (see offlineProblemReport.ts).
            proxy: proxy.url,
            // So that the zip of the report that Bloom cannot send lands where the test finds it.
            privateTempFolder: true,
        },
    ).then((bloom) => (launched = bloom));

    const pressReportThenReadTheOutcome = async () => {
        const notice = await readAndCloseBloomProblemBox(
            [name],
            LAUNCH_DEADLINE_MS,
            "other",
        );
        expect(
            notice,
            "Bloom should say at startup that the collection did not load",
        ).toBeDefined();
        expect(notice!.texts.join(" ")).toContain(message);
        expect(
            notice!.buttons,
            "The notice at startup should offer to report the problem",
        ).toContain("Report");

        const outcome = await readAndCloseBloomProblemBox(
            [name],
            slowed(180000),
        );
        expect(
            outcome,
            "After Report, Bloom should say whether it sent the report",
        ).toBeDefined();
        expect(
            outcome!.texts.join(" "),
            "Offline, Bloom should say that it could not send the report",
        ).toContain(couldNotSend);
    };

    try {
        // Both at once: the launch is over only after the notices are closed, since Bloom goes on to
        // the Choose Collection dialog only then. The first to fail ends the test, so a Bloom that
        // quits in place of showing a notice says why.
        await Promise.all([launching, pressReportThenReadTheOutcome()]);

        expect(
            proxy.hostsAsked(),
            "Bloom should have tried to send the report to the issue tracker, and been refused",
        ).toContain(kYouTrackHost);

        const tempDir = launched!.tempDir!;
        const zips = fs
            .readdirSync(tempDir)
            .filter((file) => /^Report .*\.zip$/.test(file));
        expect(
            zips,
            `Bloom should leave the report that it could not send as one zip in its temp folder, ${tempDir}`,
        ).toHaveLength(1);
        const entries = readZip(fs.readFileSync(Path.join(tempDir, zips[0])));
        const reportText = entries.find((entry) => entry.name === "report.txt");
        expect(
            reportText,
            `The zip should hold report.txt; it holds ${entries.map((entry) => entry.name).join(", ")}`,
        ).toBeDefined();
        expect(
            reportText!.content.toString("utf8"),
            "The report should be about the collection that failed to load",
        ).toContain(message);
    } finally {
        try {
            await launched?.stop();
        } finally {
            killBloomsWithCommandLine([name]);
            // With its Bloom gone, a launch still under way fails at once.
            await launching.catch(() => undefined);
            await proxy.close();
            fs.rmSync(tempRoot, { recursive: true, force: true });
        }
    }
});
