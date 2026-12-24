# Making pictures of pages

A book can be valid and complete and still look wrong, so look at some pages yourself, and show the person before and after. Every
Windows computer has Microsoft Edge, which can photograph a page of a book. Save this as `picture-of-pages.mjs` in your work folder, outside the collection:

```js
// node picture-of-pages.mjs "<book folder>/<book>.htm" out.png 2 3        (numbers printed on the pages, or page ids)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const [htm, outPng, ...wanted] = process.argv.slice(2);
const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
    .map((p) => path.join(p, "Microsoft/Edge/Application/msedge.exe"))
    .find((p) => fs.existsSync(p));
const others = wanted.map((w) => `:not([data-page-number="${w}"]):not([id="${w}"])`).join("");
const extra = `<base href="${pathToFileURL(path.dirname(path.resolve(htm))).href}/"><style>.bloom-page${others}{display:none!important}</style>`;
const work = path.resolve(outPng) + ".work";
fs.mkdirSync(work, { recursive: true });
const copy = path.join(work, "pages.htm");
fs.writeFileSync(copy, fs.readFileSync(htm, "utf8").replace(/<head[^>]*>/, (head) => head + extra));
fs.rmSync(outPng, { force: true });
spawnSync(edge, ["--headless=new", "--hide-scrollbars", "--allow-file-access-from-files",
    `--user-data-dir=${path.join(work, "edge")}`, "--window-size=1200,1700",
    `--screenshot=${path.resolve(outPng)}`, pathToFileURL(copy).href], { timeout: 60000 });
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(fs.existsSync(outPng) ? outPng : "No picture was made");
```

It reads the book and writes nothing in it. The window of 1200 by 1700 holds two A5 pages, one above the other; make it larger for more or
bigger pages.

## Before and after

Take the "before" pictures before you change the book, since they are quicker than getting the old book back. Use the same pages and the same window
size. Put the two side by side in one web page or picture, name the book and page, and open it for the person: `start "" "<file>"`.
Say what to look for: "The gap above the text is smaller. Is that all right?"

Choose the pages: one ordinary page, the one with the most text, one with a layout unlike the others, and each case that you were unsure about.

## What these pictures do not tell you

- **They show the file as it is, and Bloom may show it differently.** Bloom adjusts pages when it opens them, and may move an
  older book to a newer theme. After a layout change, pictures can sit wrong in their frames until Bloom has laid out the book again.
- The fonts must be on this computer. Otherwise the text has another width, and "it fits" means nothing.
- Text that is cut off at the bottom looks like a sentence that ends early. Compare with the text in the file. If it was cut off
  before your change as well, it is not your doing, but tell the person.
- They are not proof of how the printed book or the phone version looks. For that, the person uses the Publish tab.
