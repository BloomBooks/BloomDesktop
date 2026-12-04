// TEMP (BL-17282 preflight): the normal config, but each Bloom gets a temp folder of its own, so
// its log is its own and is the one attached to a failure. Not committed; delete after use.
import base from "./playwright.config";

export default {
    ...base,
    use: { ...base.use, tempFolderName: "bloom-temp" },
};
