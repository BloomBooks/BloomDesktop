// Download a book of Bloom Library, of any size, with every widget complete.
//
//   node fetchBook.mjs <book id> <new folder> [--code]
//
// It puts the book in <new folder>/<title>, 12 files at a time, and checks the size of every file. Run it again
// after a failure: it fetches only what is missing. With --code it fetches only the book's .htm and the rlprez.js of
// each widget, which is enough to decode them: use it to look at a book, or at a whole series, before you choose.
// It reads public files, and needs no sign-in. The `book` command of bloom-services stops at 300 MB; John lifted
// that limit for conversions.
import {
    existsSync,
    mkdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [id, out, option] = process.argv.slice(2);
if (!/^\w+$/.test(id ?? "") || !out)
    throw new Error("usage: fetchBook.mjs <book id> <new folder> [--code]");

const sources = path.join(
    homedir(),
    ".claude/skills/bloom-services/sources.mjs",
);
const { s3Listing, bookFolderName } = await import(pathToFileURL(sources).href);
// The address and the public id of Bloom Library's database, which that file uses but does not export.
const constant = (name) => {
    const found = new RegExp(`const ${name} = "([^"]+)"`).exec(
        readFileSync(sources, "utf8"),
    );
    if (!found) throw new Error(`${sources} no longer has ${name}`);
    return found[1];
};
const get = async (url, headers) => {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    return response;
};

const book = await (
    await get(`${constant("PARSE")}/classes/books/${id}?keys=title,baseUrl`, {
        "X-Parse-Application-Id": constant("PARSE_APP_ID"),
    })
).json();
const [, bucket, encoded] =
    /^https:\/\/s3\.amazonaws\.com\/([^/]+)\/(.+)$/.exec(book.baseUrl);
const prefix = decodeURIComponent(encoded.replaceAll("+", " "));

const files = [];
for (let token, more = true; more; more = !!token) {
    const query = new URLSearchParams({ "list-type": "2", prefix });
    if (token) query.set("continuation-token", token);
    const listing = s3Listing(
        await (await get(`https://s3.amazonaws.com/${bucket}?${query}`)).text(),
    );
    files.push(...listing.files);
    token = listing.nextToken;
}

const folder = path.resolve(out, bookFolderName(book.title));
const todo = files
    .filter((f) => f.key.startsWith(prefix) && !f.key.endsWith("/"))
    .filter(
        (f) =>
            option !== "--code" ||
            /\/rlprez\.js$|^[^/]*\.htm$/.test(f.key.slice(prefix.length)),
    )
    .map((f) => ({
        ...f,
        to: path.resolve(folder, f.key.slice(prefix.length)),
    }))
    // Never write outside the book's folder, whatever a file is called.
    .filter((f) => f.to.startsWith(folder + path.sep))
    .filter((f) => !existsSync(f.to) || statSync(f.to).size !== f.size);
const megabytes = files.reduce((sum, f) => sum + f.size, 0) / 1e6;
console.log(
    `${book.title}: ${files.length} files, ${megabytes.toFixed(1)} MB; ${todo.length} to fetch`,
);

const missing = [];
const fetchOne = async (f) => {
    const url = `https://s3.amazonaws.com/${bucket}/${f.key.split("/").map(encodeURIComponent).join("/")}`;
    const bytes = Buffer.from(await (await get(url)).arrayBuffer());
    if (bytes.length !== f.size)
        throw new Error(`${bytes.length} of ${f.size} bytes`);
    mkdirSync(path.dirname(f.to), { recursive: true });
    writeFileSync(f.to, bytes);
};
const work = async () => {
    for (let f; (f = todo.shift()); )
        for (let attempt = 1; ; attempt++) {
            try {
                await fetchOne(f);
                break;
            } catch (e) {
                if (attempt < 3) continue;
                missing.push(`${f.to}: ${e.message}`);
                break;
            }
        }
};
await Promise.all(Array.from({ length: 12 }, work));
if (missing.length) {
    console.error("MISSING\n" + missing.join("\n"));
    process.exitCode = 1;
} else console.log(`all there, in ${folder}`);
