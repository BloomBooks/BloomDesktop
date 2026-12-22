// Make the pages of a story of the PNG Sign Language series, for a Device16x9Landscape book. The same places
// serve every story: the signer is as large as the page allows, and nothing lies over the signer at any time.
//
//   node makePages.mjs check <rlprez.json> [<rlprez.json> ...]
//        says for each story what does not fit these places, and makes nothing
//   node makePages.mjs make <rlprez.json> <widget folder> <work folder>
//        copies the pictures and videos to <work folder>/media, named for what they show and otherwise untouched,
//        and writes pages.json (for buildPages.mjs) and canvas.json (for buildCanvasPages.mjs). The work folder
//        must hold made.json: { collectionFile, bookInstanceId, insertAfterPageId, language }
//
// The book needs the styles of styles.json (addTextStyles.mjs).
import {
    copyFileSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { readStory } from "./readStory.mjs";

const small = "GameTextSmallCenter-style";

function choicePage(question, name, feedback) {
    const texts = question.choices.map((c) => c.text);
    // Two columns when the answers are short, as in the original; or else three rows.
    const isShort =
        texts.length === 3 && texts[0].length <= 28 && texts[2].length <= 30;
    const places = isShort
        ? [
              [38, 40, 284],
              [38, 78, 628],
              [364, 40, 302],
          ]
        : [
              [38, 40, 628],
              [38, 77, 628],
              [38, 114, 628],
          ];
    const top = isShort ? 116 : 152;
    const width = Math.min(398, Math.round((372 - top) * 1.5));
    const left = width + 14;
    const size = Math.min(672 - left - 116, 328 - 64 - top - 2 - 6);
    const result = (image, imageWidth, words) => ({
        picture: { image, box: [left + size + 8, top + 6, imageWidth, 106] },
        words: {
            text: words.join("\n"),
            boldFirst: true,
            style: small,
            box: [left, top + 4 + size, 666 - left, 62],
        },
    });
    return {
        name,
        template: "Multiple Choice with Text (landscape)",
        title: question.title,
        settings: {
            allowTriesPerTask: question.tries,
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
        },
        videos: [
            {
                video: question.videoFile,
                box: [6, top, width, Math.round(width / 1.5)],
            },
        ],
        pictures: question.pictureFile
            ? [
                  {
                      image: question.pictureFile,
                      box: [left, top + 2, size, size],
                  },
              ]
            : [],
        choices: question.choices.map((c, i) => ({
            text: c.text,
            right: c.right,
            style: "GameTextSmallStart-style",
            box: [...places[i], 28],
        })),
        correct: result("thumb up.jpg", 92, feedback.Correct),
        // The same screen shows after the last try, so it does not say "Try again".
        wrong: result("thumb down.jpg", 83, [
            feedback.Incorrect[0],
            feedback["Try Again"][1],
        ]),
    };
}

function openPage(question, name, after) {
    const isLong = question.title.length > 52;
    return {
        name,
        after,
        items: [
            {
                // A question of two sentences breaks between them.
                text: isLong
                    ? question.title.replace(
                          /^(\d+\. .*?[.?!]) (?=[A-Z])/,
                          "$1\n",
                      )
                    : question.title,
                style: "StoryQuestion-style",
                box: [0, 0, 672, isLong ? 66 : 40],
            },
            {
                video: question.videoFile,
                box: isLong ? [6, 74, 396, 264] : [6, 58, 414, 276],
            },
            ...(question.pictureFile
                ? [
                      {
                          image: question.pictureFile,
                          box: isLong
                              ? [412, 74, 254, 254]
                              : [430, 58, 236, 236],
                      },
                  ]
                : []),
        ],
    };
}

/** The game pages, and the ordinary pages: the start, the open questions and the end. */
function pagesOf(story, insertAfterPageId) {
    const named = story.questions.map((q, i) => [q, `question ${i + 1}`]);
    const games = named
        .filter(([q]) => q.choices)
        .map(([q, name]) => choicePage(q, name, story.feedback));
    let last = games.at(-1)?.name ?? "start";
    const open = named
        .filter(([q]) => !q.choices)
        .map(([q, name]) => {
            const page = openPage(q, name, last);
            last = name;
            return page;
        });
    const picture = (image) => ({ image, box: [340, 39, 300, 300] });
    return {
        games,
        ordinary: [
            {
                name: "start",
                after: insertAfterPageId,
                items: [
                    {
                        text: story.start.title,
                        style: "StoryHeading-style",
                        box: [40, 130, 270, 96],
                    },
                    picture(story.start.pictureFile),
                ],
            },
            ...open,
            {
                name: "end",
                after: last,
                items: [
                    {
                        text: "The End",
                        style: "StoryHeading-style",
                        box: [40, 76, 270, 52],
                    },
                    {
                        image: "replay.png",
                        href: "start",
                        box: [125, 140, 100, 119],
                    },
                    { text: "Replay", style: small, box: [100, 266, 150, 30] },
                    picture(story.end.pictureFile),
                ],
            },
        ],
    };
}

/** What does not fit the places, by the average width of a letter. */
function notesOn(story) {
    const { games, ordinary } = pagesOf(story, "");
    const notes = [...story.odd];
    for (const page of games) {
        if (page.title.length > 62)
            notes.push(
                `${page.name}: its ${page.title.length} letters need two lines in the title bar`,
            );
        for (const c of page.choices) {
            const most = c.box[2] > 500 ? 62 : c.box[2] > 290 ? 30 : 28;
            if (c.text.length > most)
                notes.push(
                    `${page.name}: an answer of ${c.text.length} letters`,
                );
        }
    }
    for (const page of ordinary)
        if (page.name.startsWith("question") && page.items[0].text.length > 110)
            notes.push(
                `${page.name}: its ${page.items[0].text.length} letters need three lines`,
            );
    return notes;
}

const [command, file, ...rest] = process.argv.slice(2);
if (command === "check") {
    for (const f of [file, ...rest]) {
        const notes = notesOn(readStory(f));
        console.log(`${f}: ${notes.join("; ") || "fits"}`);
    }
} else if (command === "make") {
    const [widget, work] = rest.map((p) => path.resolve(p));
    const story = readStory(file);
    const resources = path.join(widget, "resources");
    const files = readdirSync(resources);
    mkdirSync(path.join(work, "media/video"), { recursive: true });
    const taken = {};
    const take = (id, name, folder = "") => {
        if (!id) return undefined;
        const from = files.find((f) => f.startsWith(`res_${id}.`));
        taken[id] ??= name + path.extname(from);
        copyFileSync(
            path.join(resources, from),
            path.join(work, "media", folder, taken[id]),
        );
        return taken[id];
    };
    story.start.pictureFile = take(story.start.picture, "questions start");
    story.end.pictureFile = take(story.end.picture, "questions end");
    story.questions.forEach((q, i) => {
        q.pictureFile = take(q.picture, `question ${i + 1}`);
        q.videoFile = take(q.video, `question-${i + 1}`, "video");
    });
    // The two thumbs are the pictures of the result screens.
    const { feedbacks, slides } = JSON.parse(readFileSync(file, "utf8"));
    const allOf = (list) => (list ?? []).flatMap((o) => [o, ...allOf(o.cc)]);
    const thumbOf = (name) => {
        const screen = feedbacks.find((f) => f.at === `${name} Feedback`);
        return allOf(screen.cc)
            .map((o) => o.s?.[0]?.im?.[0])
            .find((id) => id);
    };
    take(thumbOf("Correct"), "thumb up");
    take(thumbOf("Incorrect"), "thumb down");
    // The button of the end slide that starts again (action 46) is the fill of its object.
    const again = allOf(slides.find((s) => s.i === story.end.slide).cc).find(
        (o) =>
            Array.isArray(o.s?.[0]?.f) &&
            (o.e?.l ?? []).some(([, actions]) =>
                actions.some((a) => a[0] === 46),
            ),
    );
    take(again.s[0].f[1], "replay");

    const made = JSON.parse(readFileSync(path.join(work, "made.json"), "utf8"));
    const { games, ordinary } = pagesOf(story, made.insertAfterPageId);
    const book = {
        collectionFile: made.collectionFile,
        bookId: made.bookInstanceId,
        media: path.join(work, "media"),
        language: made.language,
    };
    const write = (name, value) =>
        writeFileSync(path.join(work, name), JSON.stringify(value, null, 1));
    write("pages.json", {
        ...book,
        insertAfterPageId: made.insertAfterPageId,
        defaults: {
            theme: "game-theme-blue-on-white",
            sounds: ["none", "none"],
        },
        pages: games,
    });
    write("canvas.json", {
        ...book,
        gamePages: path.join(work, "pages.json.ids.json"),
        pages: ordinary,
    });
    console.log(
        `${games.length} game pages and ${ordinary.length} ordinary pages. ${notesOn(story).join("; ") || "Everything fits."}`,
    );
} else throw new Error('say "check" or "make": see the top of this file');
