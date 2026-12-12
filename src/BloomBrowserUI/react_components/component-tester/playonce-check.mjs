import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
const dir = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 220, height: 220 } });
await page.goto(pathToFileURL(dir + "/page.html").href);
const wait = (ms) => page.waitForTimeout(ms);
const shot = async () => (await page.screenshot()).toString("base64");
const reveal = async (label) => {
    await page.evaluate(
        () => (document.getElementById("item").style.display = "block"),
    );
    await wait(100);
    const a = await shot();
    await wait(500);
    const b = await shot();
    await wait(4000);
    const c = await shot();
    await wait(500);
    const d = await shot();
    return `${label}: moving right after showing=${a !== b}; still after 4.5s=${c === d}`;
};
await wait(4000); // hidden for longer than the whole animation
const out = [await reveal("first showing")];
await page.evaluate(
    () => (document.getElementById("item").style.display = "none"),
);
await wait(1000);
out.push(await reveal("second showing"));
await page.evaluate(
    () => (document.getElementById("item").style.display = "none"),
);
await wait(1000);
await page.evaluate(
    () =>
        (document.getElementById("item").style.backgroundImage =
            "url('loop1.gif#3')"),
);
out.push(await reveal("third showing, URL given a new #fragment"));
console.log(out.join("\n"));
await browser.close();
