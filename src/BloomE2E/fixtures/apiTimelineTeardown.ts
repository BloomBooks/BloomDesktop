// The suite's global teardown: for every test of the run that failed, writes the Bloom API calls
// that its trace recorded, in the order they started, as api-timeline.txt beside its trace.zip
// (scripts/apiTimeline.mjs). So the folder that CI uploads for a failed test, and the one a local
// run leaves, already holds that timeline.
//
// This cannot be done in keepEvidenceOnFailure, beside the log and the collection that it keeps:
// Playwright writes trace.zip only after every fixture of the test, the worker's included, has
// been torn down. Global teardown runs after every test of the run, in the runner's own process,
// whichever reporters the command line names.

import type { FullConfig } from "@playwright/test";
import { writeApiTimelines } from "../scripts/apiTimeline.mjs";

export default function apiTimelineTeardown(config: FullConfig): void {
    for (const outputDir of new Set(config.projects.map((p) => p.outputDir)))
        writeApiTimelines(outputDir);
}
