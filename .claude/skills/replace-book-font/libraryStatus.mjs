// After an upload: prints each book's uploader, last upload time and harvester result, and fails
// (exit 1) if a book's uploader is not the one recorded by survey.mjs.
//
// Usage: node libraryStatus.mjs <survey.json> <objectId> [objectId ...]
import { readFileSync } from "node:fs";
import { getBookRecords } from "./library.mjs";

const [surveyPath, ...ids] = process.argv.slice(2);
const survey = Object.fromEntries(
    JSON.parse(readFileSync(surveyPath, "utf8")).map((r) => [r.id, r]),
);
const records = await getBookRecords(
    ids,
    "uploader.username,lastUploaded,harvestState,harvestLog,updatedAt",
);
let uploaderChanged = false;
for (const r of records) {
    const before = survey[r.objectId];
    const same = r.uploader?.objectId === before?.uploaderId;
    if (!same) uploaderChanged = true;
    console.log(
        `${r.objectId}  uploader=${r.uploader?.username} ${same ? "(unchanged)" : `(WAS ${before?.uploader})`}  lastUploaded=${r.lastUploaded?.iso}  harvestState=${r.harvestState}`,
    );
    for (const line of r.harvestLog ?? []) console.log("    " + line);
}
process.exitCode = uploaderChanged ? 1 : 0;
