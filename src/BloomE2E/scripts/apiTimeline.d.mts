// Types for apiTimeline.mjs, so the suite's TypeScript can use it.

export interface IApiCall {
    startedAt: Date;
    /** Playwright's clock, which the trace's other events use too; breaks ties in startedAt. */
    monotonicTime: number;
    method: string;
    /** The HTTP status, or -1 when the request never got a response. */
    status: number;
    /** Why a request that got no response failed, such as "net::ERR_ABORTED". */
    failure?: string;
    durationMs: number;
    /** The URL after `/bloom/api/`, with its query. */
    path: string;
    body?: string;
}

export const timelineFileName: string;
export function readApiTimeline(traceZip: string): IApiCall[];
export function formatApiTimeline(calls: IApiCall[], source: string): string;
export function writeApiTimelines(outputDir: string): string[];
