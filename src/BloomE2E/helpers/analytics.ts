// The analytics events of the Bloom under test, as Bloom writes them to its log.
//
// No Bloom the suite launches sends analytics (environmentForBloom in fixtures/launchBloom.ts turns
// them off), but Bloom writes every event to its log whether or not its tracking is on, and says
// which (BloomAnalytics.FormatForLog). So a test reads the events there. The log does not say
// whether an event that Bloom tried to send arrived.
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
    /**
     * Whether Bloom's tracking was on for the event, so that Bloom tried to send it to its
     * analytics service. False for an event that Bloom only wrote to its log.
     */
    sendAttempted: boolean;
}

// What BloomAnalytics.FormatForLog puts before an event's name: "[analytics]" when tracking is on,
// and "[analytics NOT SENT: <why>]" when it is off. The name ends at the " -- " that starts the
// event's properties, or at the end of the line.
const kEventLine = /\[analytics( NOT SENT[^\]]*)?\] (.*?)(?: -- .*)?$/;
// What BloomAnalytics.Track writes as well when sending an event threw.
const kFailedToSendLine = /\[analytics\] FAILED to send "(.*?)": /;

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
        const failed = kFailedToSendLine.exec(line);
        if (failed) {
            events.push({ name: failed[1], sendAttempted: true });
            continue;
        }
        const match = kEventLine.exec(line);
        if (match) events.push({ name: match[2], sendAttempted: !match[1] });
    }
    return events;
}
