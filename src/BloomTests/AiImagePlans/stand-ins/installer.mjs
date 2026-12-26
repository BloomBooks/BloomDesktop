// Stands in for Google's installer in tests. Files in the folder that plays the computer say what it
// does:
//
//   installer-waits    after its first words, it does nothing until this is gone
//   installer-fails    it fails; otherwise it "installs" agy, by making `installed-agy`
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { noteStart, waitWhileThere } from "./starts.mjs";

const at = (name) => path.join(process.argv[2], name);
noteStart(process.argv[2], "installer");
console.log("Downloading the stand-in for Antigravity");
await waitWhileThere(at("installer-waits"));
if (existsSync(at("installer-fails"))) {
    console.error(
        "Fatal: Failed to download binary. Network or DNS issue? ya29.secret-token-value",
    );
    process.exit(1);
}
writeFileSync(at("installed-agy"), "");
console.log("Installed");
