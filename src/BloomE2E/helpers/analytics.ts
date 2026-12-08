// The analytics events of the Bloom under test, as Bloom writes them to its log.
//
// No Bloom the suite launches sends analytics (environmentForBloom in fixtures/launchBloom.ts turns
// them off), but Bloom writes every event to its log whether or not its tracking is on, and says
// which (BloomAnalytics.FormatForLog). So a test reads the events there. The log does not say
// whether an event that Bloom tried to send arrived.

import type { IBloomApp } from "../fixtures/bloomTest";
import { readBloomLogLines } from "./bloomLog";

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
// What BloomAnalytics.Track writes as well when sending an event threw. The event's own line
// follows it, so this one is not an event of its own.
const kFailedToSendLine = /\[analytics\] FAILED to send "/;

/**
 * The analytics events that the Bloom of `bloomApp` has written to its log so far, oldest first.
 * Bloom writes an event a moment after the action that causes it, so poll for the one you expect.
 */
export function getAnalyticsEvents(bloomApp: IBloomApp): IAnalyticsEvent[] {
    const events: IAnalyticsEvent[] = [];
    for (const line of readBloomLogLines(bloomApp)) {
        if (kFailedToSendLine.test(line)) continue;
        const match = kEventLine.exec(line);
        if (match) events.push({ name: match[2], sendAttempted: !match[1] });
    }
    return events;
}
