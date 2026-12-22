// Make the pages of a "read the word, tap its picture" book from what takeGame.mjs took.
//
//   node makeList.mjs <work folder>
//
// It reads, from the work folder:
//   game.json       from takeGame.mjs
//   words.txt       what each sound says, a line for each: <number of the sound>|<its words>. Transcribe them on this
//                   machine, and correct them by the pictures
//   made.json       { collectionFile, bookInstanceId, insertAfterPageId, language } of the new book
//   by-hand.json    what this guesses wrong, if anything:
//                     words: { "<sound>": "..." }, buttonColor
//                     game1, game2: wordBox, play, sentenceBox (boxes on the page), wordBoxWidth, wordBoxColor
//                       ("transparent" for a word that stands on the scene itself), wordBoxBorder
//                     story1, story2: box, tip         end: box, style
// It writes pages.json, the list for buildPages.mjs; looks.json, for dressGamePages.mjs; and canvas.json, the list for
// buildCanvasPages.mjs, with the stories and the end. It says what does not fit. The book needs the styles of styles.json (addTextStyles.mjs), and bloom-player's page of 672 x 378.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const work = path.resolve(process.argv[2]);
const inWork = (name) => path.join(work, name);
const json = (name) => JSON.parse(readFileSync(inWork(name), "utf8"));
const game = json("game.json");
const made = json("made.json");
const hand = existsSync(inWork("by-hand.json")) ? json("by-hand.json") : {};
const said = {
    ...Object.fromEntries(
        readFileSync(inWork("words.txt"), "utf8")
            .trim()
            .split("\n")
            .map((line) => line.trim().split("|")),
    ),
    ...hand.words,
};
const problems = [];

const toPage = (place) => place.map((v) => Math.round(v * 0.525));
const recording = (id) => ({
    file: `sound-${id}.mp3`,
    seconds: game.seconds[id],
});
const role = (name, value) => ({
    "data-game-role": name,
    ...(value === undefined ? {} : { "data-game-value": String(value) }),
});
/** The color of a point of a screenshot, as rgb(r, g, b). */
const colorAt = (file, x, y) => {
    const [r, g, b] = execFileSync(
        "magick",
        [
            file,
            ...["-format", `%[pixel:p{${Math.round(x)},${Math.round(y)}}]`],
            "info:",
        ],
        { encoding: "utf8" },
    ).match(/[\d.]+/g);
    return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
};
const brightness = (color) =>
    color.match(/\d+/g).reduce((sum, v) => sum + Number(v), 0);
/** How many lines a text takes in a box, by the average width of a letter of 13 pt. */
const countLines = (text, width, letter) => {
    let [lines, x] = [1, 0];
    for (const word of text.split(" ")) {
        const w = (word.length + 1) * letter;
        if (x + w > width - 8 + letter) {
            lines++;
            x = 0;
        }
        x += w;
    }
    return lines;
};
const lineHeight = 22.5;

const looks = []; // of each game's word box
const pages = game.games.map((g, i) => {
    const name = `game${i + 1}`;
    const own = hand[name] ?? {};
    const start = inWork(`shots/${name}-1-start.png`);
    const says = (word) => g.boxes.find((b) => b.word === word).says;
    const [left, top, width, height] = toPage(g.wordBox);
    const wordWidth = Math.max(width, own.wordBoxWidth ?? 270);
    const wordBox = own.wordBox ?? [
        Math.max(
            6,
            Math.min(
                616 - wordWidth - 12,
                Math.round(left + width / 2 - wordWidth / 2),
            ),
        ),
        Math.max(4, Math.round(top + height / 2 - 20)),
        wordWidth,
        40,
    ];
    const middle = g.wordBox[1] + g.wordBox[3] / 2;
    looks.push({
        color: own.wordBoxColor ?? colorAt(start, g.wordBox[0] + 12, middle),
        // The darkest point at the left side of the box.
        border:
            own.wordBoxBorder ??
            Array.from({ length: 9 }, (_, n) =>
                colorAt(start, g.wordBox[0] - 3 + n, middle),
            ).sort((a, b) => brightness(a) - brightness(b))[0],
    });

    // The words and their sentences stand on the Correct tab as a list over the lower part of the scene, in the order
    // of play. In play each sentence shows in the sentence box.
    const column = Math.max(
        100,
        ...g.words.map((word) => Math.round(word.length * 8.9 + 14)),
    );
    const rows = g.words.map((word) => {
        const text = said[says(word)] ?? "";
        const lines = countLines(text, 656 - column, 8.4);
        return {
            word,
            text,
            height: Math.round(lines > 1 ? 4 + lines * lineHeight : 28),
        };
    });
    const total = rows.reduce((sum, row) => sum + row.height + 3, 0);
    if (total > 264)
        problems.push(`${name}: the list of sentences is ${total} high`);
    let y = Math.max(4, 268 - total);
    for (const row of rows) {
        row.top = y;
        y += row.height + 3;
    }
    const sentenceBox = own.sentenceBox ?? [4, 332, 482, 45];
    for (const row of rows)
        if (
            countLines(row.text, sentenceBox[2], 8.4) * lineHeight >
            sentenceBox[3] + 1
        )
            problems.push(`${name}: the sentence of "${row.word}" is too long`);

    return {
        name,
        template: "Custom Game",
        theme: "game-theme-blue-on-white",
        settings: {
            offerShowAnswer: false,
            showCheckButton: false,
            showResultScreens: false,
        },
        sounds: [
            `sound-${g.boxes.find((b) => b.word).right}.mp3`,
            `sound-${g.boxes[0].wrong}.mp3`,
        ],
        rectangles: [{ box: sentenceBox, attributes: role("sentence-box") }],
        pictures: [
            { image: `${name} scene.jpg`, box: [0, 0, 672, 378] },
            ...g.things.flatMap((place, n) =>
                place
                    ? {
                          image: `${name} ${g.words[n]}.png`,
                          box: toPage(place),
                          attributes: role(`scene-${n + 1}`),
                      }
                    : [],
            ),
            ...g.boxes.map((b, n) => ({
                image: `${name} tap ${n + 1}.png`,
                box: [26 + n * 90, toPage([g.bandTop])[0] + 2, 80, 53],
                attributes: role(
                    "choice",
                    b.word ? g.words.indexOf(b.word) + 1 : 0,
                ),
            })),
            {
                image: "play.png",
                box: own.play ?? [
                    wordBox[0] + wordBox[2] + 6,
                    wordBox[1] - 4,
                    46,
                    47,
                ],
                attributes: {
                    ...role("play"),
                    "data-sound": `sound-${g.soundOfPlay}.mp3`,
                },
            },
        ],
        labels: [
            {
                text: "Press Play Button",
                style: "WordToRead-style",
                box: wordBox,
                attributes: role("word-box"),
            },
            ...rows.map((row, n) => ({
                text: row.word,
                style: "SpokenWords-style",
                box: [4, row.top, column, row.height],
                attributes: role(`word-${n + 1}`),
            })),
            ...rows.map((row, n) => ({
                text: row.text,
                style: "SpokenWords-style",
                box: [column + 8, row.top, 660 - column, row.height],
                recording: recording(says(row.word)),
                attributes: role(`sentence-${n + 1}`),
            })),
        ],
        correct: {},
        wrong: {},
        attributes: {
            "data-game-script": "tapPictureOfWord.js",
            "data-game-tasks": JSON.stringify(
                g.words.map((_, n) => ({ values: { word: n + 1 } })),
            ),
        },
    };
});

// A story's text box: the one whose bubble (1.28 times as wide, 1.4 times as high) comes nearest to the original's.
const stories = game.stories.map((story, i) => {
    const own = hand[`story${i + 1}`] ?? {};
    const [left, top, width, height] = toPage(story.bubble);
    let w = width / 1.28;
    let h = 0;
    for (; ; w += 6) {
        h = 6 + countLines(story.text, w, 8.7) * lineHeight;
        if (
            h * 1.4 <= Math.max(height, 90) ||
            w * 1.28 > Math.max(width * 1.15, 300)
        )
            break;
    }
    const x = Math.min(
        668 - w * 0.64,
        Math.max(4 + w * 0.64, left + width / 2),
    );
    const y = Math.max(4 + h * 0.7, top + height / 2);
    return {
        name: `story${i + 1}`,
        after: i ? `game${i}` : made.insertAfterPageId,
        background: `story${i + 1}.jpg`,
        items: [
            {
                text: story.text,
                style: "SpokenWords-style",
                box: own.box ?? [x - w / 2, y - h / 2, w, h].map(Math.round),
                bubble: { tip: own.tip ?? toPage(story.tip) },
                recording: story.sound && recording(story.sound),
            },
            {
                text: story.buttonWord,
                style: "ButtonWords-style",
                box: [554, 322, 106, 46],
                href: `game${i + 1}`,
                look: `background-color: ${hand.buttonColor ?? "rgb(20, 90, 140)"}; border-radius: 12px;`,
            },
        ],
    };
});
const [endLeft, endTop, endWidth, endHeight] = toPage(game.end.rect);
const isOnlyPlaySound = game.games.some(
    (g) => String(g.soundOfPlay) === String(game.end.sound),
);
const end = {
    name: "end",
    after: `game${pages.length}`,
    background: "end.jpg",
    items: [
        {
            text: game.end.text,
            style: hand.end?.style ?? "WordToRead-style",
            box:
                hand.end?.box ??
                [
                    endLeft + endWidth / 2 - 65,
                    endTop + endHeight / 2 - 20,
                    130,
                    40,
                ].map(Math.round),
            recording:
                game.seconds[game.end.sound] && !isOnlyPlaySound
                    ? recording(game.end.sound)
                    : undefined,
        },
        {
            image: "start again.png",
            box: toPage(game.end.againRect),
            href: "story1",
            plain: true,
        },
    ],
};

copyFileSync(
    fileURLToPath(
        new URL(
            "../../make-bloom-game/example-tapPictureOfWord.js",
            import.meta.url,
        ),
    ),
    inWork("media/tapPictureOfWord.js"),
);
const book = {
    collectionFile: made.collectionFile,
    bookId: made.bookInstanceId,
    media: inWork("media"),
    language: made.language,
};
const write = (name, value) =>
    writeFileSync(inWork(name), JSON.stringify(value, null, 1));
write("pages.json", {
    ...book,
    insertAfterPageId: made.insertAfterPageId,
    pages,
});
write("canvas.json", {
    ...book,
    gamePages: inWork("pages.json.ids.json"),
    pages: [...stories, end],
});
write("looks.json", looks);
console.log(problems.join("\n") || "everything fits");
