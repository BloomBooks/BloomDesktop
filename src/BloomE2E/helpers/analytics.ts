// The analytics events of the Bloom under test, as Bloom writes them to its log.
//
// No Bloom the suite launches sends analytics (environmentForBloom in fixtures/launchBloom.ts turns
// them off), but Bloom writes every event to its log whether or not it sends it, and says which
// (BloomAnalytics.FormatForLog). So a test reads the events there.
//
// Bloom logs to %TEMP%\SIL\Bloom\Log.txt, which every Bloom on the machine shares, so a test that
// reads events gives its Bloom a temp folder of its own with test.use({ tempFolderName }).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { IBloomApp } from "../fixtures/bloomTest";

/** One analytics event from Bloom's log. */
export interface IAnalyticsEvent {
    /** The event's name, such as "Create Book". */
    name: string;
    /** Whether Bloom sent the event to its analytics service, or only wrote it to the log. */
    sent: boolean;
}

// What BloomAnalytics.FormatForLog puts before an event's name: "[analytics]" for one that is
// sent, and "[analytics NOT SENT: <why>]" for one that is not. The name ends at the " -- " that
// starts the event's properties, or at the end of the line.
const kEventLine = /\[analytics( NOT SENT[^\]]*)?\] (.*?)(?: -- .*)?$/;

/**
 * The analytics events that the Bloom of `bloomApp` has written to its log so far, oldest first.
 * Bloom writes an event a moment after the action that causes it, so poll for the one you expect.
 */
export function getAnalyticsEvents(bloomApp: IBloomApp): IAnalyticsEvent[] {
    if (!bloomApp.tempDir)
        throw new Error(
            "Reading analytics events needs test.use({ tempFolderName }): without a temp folder " +
                "of its own, this Bloom shares its log with every other Bloom on the machine.",
        );
    const logPath = Path.join(bloomApp.tempDir, "SIL", "Bloom", "Log.txt");
    if (!fs.existsSync(logPath)) return [];
    const events: IAnalyticsEvent[] = [];
    for (const line of fs.readFileSync(logPath, "utf8").split(/\r?\n/)) {
        const match = kEventLine.exec(line);
        if (match) events.push({ name: match[2], sent: !match[1] });
    }
    return events;
}
