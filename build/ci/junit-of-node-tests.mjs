// Node's junit reporter writes the tests that are in no describe() outside of any <testsuite>, and the nightly report
// counts by <testsuite>. This puts all tests of a results file into one suite.
//
//   node build/ci/junit-of-node-tests.mjs <file> <name of the suite>

import fs from "node:fs";

const [, , file, name] = process.argv;
const xml = fs.readFileSync(file, "utf8");
// An attribute may have a ">" in it.
const tests =
    xml.match(
        /<testcase(?:\s+[\w-]+="[^"]*")*\s*(?:\/>|>[\s\S]*?<\/testcase>)/g,
    ) ?? [];
if (tests.length !== xml.split("<testcase ").length - 1)
    throw new Error(`Not all tests of ${file} could be read`);
if (!tests.length) throw new Error(`${file} has no tests`);
const count = (element) =>
    tests.filter((test) => test.includes(`<${element}`)).length;
fs.writeFileSync(
    file,
    `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
<testsuite name="${name}" tests="${tests.length}" failures="${count("failure")}" errors="0" skipped="${count("skipped")}">
${tests.join("\n")}
</testsuite>
</testsuites>
`,
);
