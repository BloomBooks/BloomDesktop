// Temporary probe for BL-17507. Not to be merged.
import { test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    restartWithCollectionSettings,
    setBranding,
} from "../helpers/collectionSettings";
import { openToolboxWithTalkingBook } from "../helpers/talkingBook";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({ collectionSpec: { name: "cold-load-probe", languages: ["en"] } });

test("cold load probe", async ({ page, bloomApp }) => {
    test.setTimeout(slowed(900000));
    await setBranding(page, "Sample-Pro");
    const book = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    await setContentLanguages(page, ["en"]);
    const [content] = await getContentPages(page);
    await goToPage(page, content.id);
    await typeInGroup(page, ".bloom-translationGroup", "en", "Some text.");
    await openToolboxWithTalkingBook(page);
    await switchTab(page, "collection");
    for (let i = 0; i < 8; i++) {
        const p = await restartWithCollectionSettings(bloomApp, {
            languages: ["fr", "en"],
        });
        const start = Date.now();
        const open = new Map<unknown, { url: string; at: number }>();
        const slow: string[] = [];
        p.on("request", (r) => {
            open.set(r, {
                url: r.url().replace(/^.*?\/bloom\//, ""),
                at: Date.now() - start,
            });
        });
        const ended = (r: unknown) => {
            const x = open.get(r);
            open.delete(r);
            const took = Date.now() - start - (x?.at ?? 0);
            if (x && (took > 2000 || /audio\/devices/.test(x.url)))
                slow.push(`${x.at}+${took} ${x.url.slice(0, 110)}`);
        };
        p.on("requestfinished", ended);
        p.on("requestfailed", ended);
        await makeBookFromBookInCollection(p, book);
        const made = Date.now() - start;
        const [page1] = await getContentPages(p);
        const result = await goToPage(p, page1.id).then(
            () => "ok",
            (e) => String(e).slice(0, 120),
        );
        console.log(
            `PROBE ${i}: made ${made} left ${Date.now() - start - made} ${result}` +
                `\nPROBE   slow: ${slow.slice(0, 25).join(" | ")}` +
                (made > 12000 || result !== "ok"
                    ? `\nPROBE   open: ${[...open.values()].map((x) => `${x.at} ${x.url.slice(0, 110)}`).join(" | ")}`
                    : ""),
        );
        await switchTab(p, "collection").catch(() => undefined);
    }
});
