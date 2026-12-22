// Take everything that a "read the word, tap its picture" widget holds, for the pages that makeList.mjs makes.
// These widgets are the Click & Learn games Market, Ocean, Transport, Living Room and Kitchen: a word shows, a row
// of pictures stands under a scene, and the scene fills up. A slide with an object "box_group" is one game, and the
// slide before it is its story. Jungles of the World has three such games behind a map, with no story of their own:
// this stops there, and would have to learn the map.
//
//   node takeGame.mjs <folder of the original book> <work folder>          plays the widget and takes it all
//   node takeGame.mjs <folder of the original book> <work folder> plan     only prints what it reads
//
// The work folder must hold rlprez.json (decoders/tojson.py). It plays every game at the same time, each in a
// browser of its own, and photographs the scene before and after each word: what changed is the picture. So it
// needs no rule for tilt, paleness or what stands in front. It writes game.json (words, order, places, sounds and
// their seconds), media/ (pictures, and sounds as .mp3) and shots/ (every state of the original, to compare), and
// prints what it heard at each step. Read that: a word or a sound that it missed shows there.
import { execFile, execFileSync } from "node:child_process";
import {
    copyFileSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { cutOutChange } from "../cutOutChange.mjs";
import { openWidget } from "../playOriginal.mjs";

const [original, work, only] = process.argv.slice(2);
const inWork = (name) => path.join(work, name);
const activities = path.join(original, "activities");
const widget = path.join(activities, readdirSync(activities)[0]);
const resources = path.join(widget, "resources");
const files = readdirSync(resources);
const resource = (id, extensions) =>
    path.join(
        resources,
        files.find((f) => new RegExp(`^res_${id}\\.(${extensions})$`).test(f)),
    );
for (const folder of ["media/audio", "shots", "raw"])
    mkdirSync(inWork(folder), { recursive: true });
const magick = (...words) =>
    execFileSync("magick", words.map(String), { encoding: "utf8" });

// What the widget's file says. In an action, 26 and 35 play a sound, 33 sets a variable, 34 changes a state,
// 7 goes to a slide and 46 starts again; its third part holds the conditions.
const { slides } = JSON.parse(readFileSync(inWork("rlprez.json"), "utf8"));
const rect = (o) => o.s?.[0]?.w?.[0]?.r;
const textOf = (o) =>
    (o.s?.[0]?.t?.[0] ?? "")
        .replace(/<\/p>|<br ?\/?>/g, " ")
        .replace(/<[^>]+>/g, "")
        .replace(/&apos;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
const actions = (o) => (o.e?.l ?? []).flatMap((e) => e[1]);
const flat = (list) => list.flatMap((o) => [o, ...flat(o.cc ?? [])]);
const isSound = (a) => a[0] === 26 || a[0] === 35;
const setsWord = (a) => a[0] === 33 && a[1][1] === "Object";
/** The word on which an action depends. */
const wordOf = (a) =>
    a[2]?.map((c) => c[3]).find((c) => c?.[1] === "Object")?.[0];
const isGame = (slide) => (slide?.cc ?? []).some((o) => o.n === "box_group");

const readGame = (slide) => {
    const play = slide.cc.find((o) => actions(o).some(setsWord));
    const group = slide.cc.find((o) => o.n === "box_group");
    const words = actions(play)
        .filter((a) => setsWord(a) && a[2])
        .map((a) => [Number(a[2][0][3][0]), String(a[1][2])])
        .sort((a, b) => a[0] - b[0])
        .map(([, word]) => word);
    const boxes = [...group.cc]
        .sort((a, b) => rect(a)[0] - rect(b)[0])
        .map((o) => {
            const all = actions(o);
            const named = all.map(wordOf).filter(Boolean);
            const sounds = all
                .filter((a) => isSound(a) && a[2]?.[0]?.[2] === 3 && wordOf(a))
                .map((a) => a[1][0]);
            return {
                // A tap on this one before its turn leaves no mark.
                safe: !all.some((a) => a[0] === 34 && !a[2]),
                label: o.n,
                image: o.s[0].f[1],
                word: words.find((w) => named.includes(w)),
                right: sounds[0],
                says: sounds.at(-1),
                wrong: all.find(
                    (a) => isSound(a) && (!a[2] || a[2][0][2] === 5),
                )?.[1][0],
            };
        });
    const wordBox = slide.cc.find((o) =>
        /playWord_text|BackgroundBox/.test(o.n),
    );
    // The word box, the row, the buttons and what lies under them are not of the scene.
    const notOfTheScene = slide.cc.filter(
        (o) =>
            o === group ||
            o === play ||
            o === wordBox ||
            o.n === "SureToQuit" ||
            (o.k === 0 && o.t === 2) ||
            actions(o).length ||
            rect(o)?.[1] >= 480,
    );
    return {
        id: slide.i,
        play: play.n,
        playImage: play.s[0].im[0],
        words,
        boxes,
        wordBox: rect(wordBox),
        soundOfPlay: actions(play).find((a) => a[0] === 26)[1][0],
        // Where the band under the scene begins.
        bandTop: Math.min(
            ...slide.cc
                .filter((o) => rect(o)?.[2] >= 1270 && rect(o)[1] > 480)
                .map((o) => rect(o)[1]),
        ),
        hide: flat(notOfTheScene).map((o) => o.n),
    };
};
const readStory = (slide) => {
    const says = slide.cc.find((o) => o.k === 0 && textOf(o).length > 30);
    const button = slide.cc.find((o) => actions(o).some((a) => a[0] === 7));
    const [left, top, width, height] = rect(says);
    // The tail of the speech bubble: from its middle, in thousandths of half its size.
    const [tailX, tailY] = says.s[0].a[1] ?? [0, 0];
    const side = says.fh || says.s[0].fh ? -1 : 1;
    return {
        id: slide.i,
        text: textOf(says),
        bubble: rect(says),
        tip: [
            left + width / 2 + (side * tailX * width) / 2000,
            top + height / 2 + (tailY * height) / 2000,
        ],
        button: button.n,
        buttonWord: textOf(button) || "PLAY",
        hide: [says.n, textOf(says), button.n, textOf(button)].filter(Boolean),
    };
};
const games = slides.filter(isGame).map(readGame);
const storySlides = slides.filter(
    (slide, i) => isGame(slides[i + 1]) && !isGame(slide),
);
if (!games.length || storySlides.length !== games.length)
    throw new Error(
        `${games.length} games and ${storySlides.length} stories: this widget is built in another way`,
    );
const stories = storySlides.map(readStory);
const lastSlide = slides.at(-1);
const endText = lastSlide.cc.find((o) => /the end/i.test(textOf(o)));
const again = lastSlide.cc.find((o) => actions(o).some((a) => a[0] === 46));
const end = {
    text: textOf(endText),
    rect: rect(endText),
    again: again.n,
    hide: lastSlide.cc
        .filter((o) => o !== again && (o === endText || actions(o).length))
        .flatMap((o) => [o.n, textOf(o)].filter(Boolean)),
};

if (only === "plan") {
    console.log(JSON.stringify({ games, stories, end }, null, 1));
    process.exit(0);
}
if (only) {
    await playPart(Number(only) - 1);
    process.exit(0);
}

/** Plays the game `part` (from 0) from its story on, and the end slide after the last game. */
async function playPart(part) {
    const [game, story] = [games[part], stories[part]];
    const widgetPage = await openWidget(widget, { seed: 1 });
    const p = widgetPage.page;
    const wait = (ms) => p.waitForTimeout(ms);
    const log = [];
    const name = `game${part + 1}`;
    /** The object on top that has this label, or shows these words. */
    const named = async (label, words) =>
        (await widgetPage.objects())
            .filter(
                (o) =>
                    o.label === label ||
                    o.label.startsWith(label + " ") ||
                    (words && (o.label === words || o.text === words)),
            )
            .pop();
    const shot = (n) => p.screenshot({ path: inWork(`shots/${n}.png`) });
    const photograph = (n, hidden) =>
        widgetPage.photograph(inWork(`raw/${n}.png`), hidden);
    let known = 0;
    const heard = async () => {
        const all = await widgetPage.heard();
        const fresh = all.slice(known);
        known = all.length;
        return fresh.map((x) => x.replace(/^res_|\.\w+$/g, ""));
    };
    const tap = (o) =>
        p.mouse.click(o.left + o.width / 2, o.top + o.height / 2, {
            delay: 90,
        });
    const until = async (check, what, ms = 15000) => {
        for (const start = Date.now(); Date.now() - start < ms; await wait(100))
            if (await check()) return;
        throw new Error(`never came: ${what}`);
    };
    /** A picture of the row, which can have to be scrolled into view. */
    const inRow = async (label) => {
        for (let i = 0; i < 10; i++) {
            const o = await named(label);
            const middle = o.left + o.width / 2;
            if (middle > 215 && middle < 1060) return o;
            await p.mouse.move(640, 620);
            await p.mouse.wheel(middle >= 1060 ? 250 : -250, 0);
            await wait(250);
        }
        return named(label);
    };
    const pressPlay = async () => tap(await named(game.play));
    const result = {};
    try {
        await wait(2500);
        if (part === 0) {
            await shot("title");
            const start = slides[0].cc.find((o) =>
                actions(o).some((a) => a[0] === 7),
            );
            await tap(await named(start.n, textOf(start)));
        } else await widgetPage.goToSlide(story.id);
        await wait(3000);
        await shot(`story${part + 1}`);
        result.storySound = (await heard())
            .filter((s) => s !== String(game.soundOfPlay))
            .pop();
        await photograph(`story${part + 1}`, story.hide);
        await tap(await named(story.button, story.buttonWord));
        await wait(3000);
        await shot(`${name}-1-start`);
        log.push(`${name} opens: ${await heard()}`);
        const hide = [...game.hide, "Press Play Button"];
        await photograph(`${name}-0`, hide);
        const wrongFor = (word) =>
            game.boxes.find((b) => b.safe && b.word !== word).label;
        await tap(await inRow(wrongFor()));
        await wait(700);
        log.push(`${name} a picture before Play: ${await heard()}`);
        for (const [n, word] of game.words.entries()) {
            const shows = async () =>
                (await widgetPage.objects()).some(
                    (o) => o.text.trim() === word,
                );
            // Play hides itself and comes back when a sound has ended, and can miss a press.
            for (let press = 0; !(await shows()); press++) {
                if (press > 4) throw new Error(`"${word}" never showed`);
                await until(() => named(game.play), "the Play button");
                await wait(500);
                await pressPlay();
                await until(shows, word, 4000).catch(() => {});
            }
            await wait(1000);
            if (n === 0) {
                await shot(`${name}-2-word`);
                await tap(await inRow(wrongFor(word)));
                await wait(800);
                await shot(`${name}-3-wrong`);
            }
            const before = await heard();
            await tap(
                await inRow(game.boxes.find((b) => b.word === word).label),
            );
            await wait(1800);
            await shot(`${name}-4-right-${n + 1}`);
            await until(() => named(game.play), `Play after ${word}`);
            await wait(700);
            log.push(
                `${name} ${word}: with the word ${before}; when right ${await heard()}`,
            );
            await photograph(`${name}-${n + 1}`, hide);
        }
        if (part === games.length - 1) {
            await pressPlay();
            await wait(3500);
            await shot("end");
            result.endSound = (await heard()).pop();
            await photograph("end-button", end.hide);
            await photograph("end", [...end.hide, end.again]);
        }
        result.ok = true;
    } catch (e) {
        await shot(`stopped-${name}`);
        log.push(`${name} STOPPED: ${e.message}`);
    }
    await widgetPage.close();
    writeFileSync(
        inWork(`part${part + 1}.json`),
        JSON.stringify({ log, ...result }),
    );
}

await Promise.all(
    games.map(
        (_, i) =>
            new Promise((done) =>
                execFile(
                    process.execPath,
                    [process.argv[1], original, work, String(i + 1)],
                    (error, out, errors) => {
                        if (out + errors) console.log(out + errors);
                        done();
                    },
                ),
            ),
    ),
);
const log = [];
let isWhole = true;
for (const [i] of games.entries()) {
    const part = JSON.parse(readFileSync(inWork(`part${i + 1}.json`), "utf8"));
    log.push(...part.log);
    isWhole &&= part.ok;
    stories[i].sound = part.storySound;
    end.sound = part.endSound ?? end.sound;
}
console.log(log.join("\n"));
if (!isWhole) throw new Error("a game was not played to its end");

// The pictures.
const scale =
    Number(magick("identify", "-format", "%w", inWork("raw/end.png"))) / 1280;
for (const [i, game] of games.entries()) {
    const name = `game${i + 1}`;
    // The scene, with a plain band where the row stood.
    const height = Math.round(game.bandTop * scale);
    const [top, bottom] = [6, 190].map((down) =>
        magick(
            inWork(`shots/${name}-1-start.png`),
            ...["-format", `%[pixel:p{215,${game.bandTop + down}}]`, "info:"],
        ),
    );
    magick(
        inWork(`raw/${name}-0.png`),
        ...["-crop", `${1280 * scale}x${height}+0+0`, "+repage"],
        ...["(", "-size", `${1280 * scale}x${720 * scale - height}`],
        ...[`gradient:${top}-${bottom}`, ")", "-append", "-strip"],
        ...["-quality", 92, inWork(`media/${name} scene.jpg`)],
    );
    // A word can change nothing in the scene.
    game.things = game.words.map(
        (word, n) =>
            cutOutChange(
                inWork(`raw/${name}-${n}.png`),
                inWork(`raw/${name}-${n + 1}.png`),
                inWork(`media/${name} ${word}.png`),
                game.bandTop,
            ) ?? null,
    );
    // The pictures of the row are the widget's own files.
    game.boxes.forEach((b, j) =>
        copyFileSync(
            resource(b.image, "png|jpg"),
            inWork(`media/${name} tap ${j + 1}.png`),
        ),
    );
}
stories.forEach((_, i) =>
    magick(
        inWork(`raw/story${i + 1}.png`),
        ...["-strip", "-quality", 92, inWork(`media/story${i + 1}.jpg`)],
    ),
);
magick(
    inWork("raw/end.png"),
    ...["-strip", "-quality", 92, inWork("media/end.jpg")],
);
end.againRect = cutOutChange(
    inWork("raw/end.png"),
    inWork("raw/end-button.png"),
    inWork("media/start again.png"),
);
copyFileSync(resource(games[0].playImage, "png|jpg"), inWork("media/play.png"));

const seconds = {};
const sounds = [
    ...games.flatMap((g) => [
        g.soundOfPlay,
        ...g.boxes.flatMap((b) => [b.right, b.wrong, b.says]),
    ]),
    ...stories.map((s) => s.sound),
    end.sound,
];
for (const id of new Set(sounds.filter(Boolean).map(String))) {
    const out = inWork(`media/audio/sound-${id}.mp3`);
    execFileSync("ffmpeg", [
        ...["-v", "error", "-y", "-i", resource(id, "m4a|mp3")],
        ...["-b:a", "128k", out],
    ]);
    seconds[id] = Number(
        execFileSync(
            "ffprobe",
            [
                ...["-v", "error", "-show_entries", "format=duration"],
                ...["-of", "csv=p=0", out],
            ],
            { encoding: "utf8" },
        ),
    );
}
writeFileSync(
    inWork("game.json"),
    JSON.stringify({ games, stories, end, seconds }, null, 1),
);
