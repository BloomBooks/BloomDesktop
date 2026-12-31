// Makes the plan of Bloom's pages (see plan.md) from an H5P activity, as Lumi and others save it for the web: one .html file with everything in it,
// or a folder with h5p.json and content/content.json. H5P has no places for most of what it shows, so the places here are ours.

import fs from "node:fs";
import path from "node:path";
import { readText } from "../../tools/lib/books.mjs";
import { unescapeXml } from "../../tools/lib/command.mjs";

const kWhat = {
    MultiChoice: "choose an answer",
    MultiMediaChoice: "choose an answer",
    TrueFalse: "choose an answer",
    SingleChoiceSet: "choose an answer",
    Summary: "choose an answer",
    DragQuestion: "drag to places",
    DragText: "drag words to the gaps",
    Blanks: "type the missing words",
};
const kTitle = { size: 38, color: "#000000", bold: true };
const kWords = { size: 32, color: "#000000" };
const kPiece = { size: 32, align: "center" };

/** Words without their marks. */
const plain = (html) =>
    unescapeXml(
        String(html ?? "")
            .replace(/<\/(p|div|li|h\d)>|<br\b[^>]*>/gi, " ")
            .replace(/<[^>]+>/g, "")
            .replace(/&nbsp;/g, " "),
    )
        .replace(/\s+/g, " ")
        .trim();
const nameOf = (library) => /^H5P\.(\w+)/.exec(library ?? "")?.[1] ?? "";

/** What stands in a page's script after `H5PIntegration =`, or undefined. */
function findIntegration(html) {
    const start = /H5PIntegration\s*=\s*(?=\{)/.exec(html);
    if (!start) return undefined;
    const from = start.index + start[0].length;
    let depth = 0;
    let inWords = false;
    for (let i = from; i < html.length; i++) {
        const c = html[i];
        if (inWords) {
            if (c === "\\") i++;
            else if (c === '"') inWords = false;
        } else if (c === '"') inWords = true;
        else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) {
            try {
                return JSON.parse(html.slice(from, i + 1));
            } catch {
                return undefined;
            }
        }
    }
    return undefined;
}

/** The questions in an activity, also those in its parts: [{ library, params }]. */
function partsOf({ library, params }) {
    const kind = nameOf(library);
    const inside = {
        QuestionSet: () => params.questions,
        Column: () => params.content.map((c) => c.content),
        InteractiveBook: () => params.chapters,
        CoursePresentation: () =>
            params.presentation.slides.flatMap((s) =>
                (s.elements ?? []).map((e) => e.action),
            ),
    }[kind];
    if (inside)
        return inside()
            .filter((part) => part?.library)
            .flatMap(partsOf);
    // Only to look at.
    if (/^(AdvancedText|Text|Image|Link|Table)$/.test(kind))
        return [{ library, params, isOnlyShown: true }];
    return [{ library, params }];
}

/** An H5P activity: { name, parts, folder }, or undefined if this is none. */
export function readH5p(file) {
    // Beside the page, or in a folder of its own.
    const folder =
        [
            path.dirname(file),
            ...fs
                .readdirSync(path.dirname(file), { withFileTypes: true })
                .filter((e) => e.isDirectory())
                .map((e) => path.join(path.dirname(file), e.name)),
        ].find((f) => fs.existsSync(path.join(f, "h5p.json"))) ??
        path.dirname(file);
    let library;
    let params;
    let title;
    let content = path.join(folder, "content");
    const settings = path.join(folder, "h5p.json");
    if (
        fs.existsSync(settings) &&
        fs.existsSync(path.join(content, "content.json"))
    ) {
        const about = JSON.parse(readText(settings));
        library = about.mainLibrary;
        title = about.title;
        params = JSON.parse(readText(path.join(content, "content.json")));
    } else {
        const found = Object.values(
            findIntegration(readText(file))?.contents ?? {},
        )[0];
        if (!found) return undefined;
        library = found.library;
        title = found.title ?? found.metadata?.title;
        params = JSON.parse(found.jsonContent);
        if (!fs.existsSync(content)) content = folder;
    }
    const parts = partsOf({ library, params: params.params ?? params }).map(
        (part, i) => {
            const kind = nameOf(part.library);
            return {
                ...part,
                kind,
                name: `question ${i + 1}`,
                isKnown: kind in kWhat && !part.isOnlyShown,
                what:
                    kWhat[kind] ??
                    (part.isOnlyShown
                        ? "words or a picture to look at"
                        : `${kind || "something"} of H5P`),
            };
        },
    );
    return { name: title || nameOf(library), parts, folder: content };
}

/** The plan of an H5P activity: { plan, problems }. Pictures that stand in the .html file itself are written to the folder `work`. */
export function planH5p({ parts, folder }, work) {
    const problems = [];
    const pages = [];
    const fileOf = (picture) => {
        const from = picture?.path;
        if (!from) return undefined;
        const data = /^data:image\/([\w+]+);base64,(.*)$/s.exec(from);
        if (data) {
            const name = path.join(
                work,
                `picture-${pages.length + 1}-${Math.abs(hash(data[2]))}.${data[1].replace("jpeg", "jpg").replace("svg+xml", "svg")}`,
            );
            fs.writeFileSync(name, Buffer.from(data[2], "base64"));
            return name;
        }
        const found = path.join(folder, from.replace(/#.*$/, ""));
        return fs.existsSync(found) ? found : undefined;
    };
    for (const part of parts) {
        const { kind, params, name } = part;
        if (!part.isKnown) {
            const words = plain(
                params.text ?? params.question ?? params.taskDescription,
            ).slice(0, 120);
            problems.push(
                `${name} HAS NO NEW PAGE: ${part.what}${words && `. Its words: ${words}`}`,
            );
            continue;
        }
        const add = (page) => {
            const wished = page.name ?? name;
            const isTaken = (one) => pages.some((p) => p.name === one);
            let own = wished;
            for (let n = pages.length; isTaken(own); n++)
                own = `${wished}-${n}`;
            pages.push({
                settings: settingsOf(params),
                sounds: { right: "none", wrong: "none" },
                ...page,
                name: own,
            });
        };
        const addIfItPlays = (page) =>
            page.whyNot
                ? problems.push(`${name} HAS NO NEW PAGE: ${page.whyNot}`)
                : add(page);
        const picture = fileOf(params.media?.type?.params?.file);
        if (params.media?.type?.library && !picture)
            problems.push(
                `${name}: its ${nameOf(params.media.type.library).toLowerCase() || "picture"} is not on the new page`,
            );
        const choose = (title, answers, more = {}) =>
            add({
                kind: "choose",
                ...more,
                items: layChoices(title, answers, picture),
            });
        if (kind === "MultiChoice") {
            const rights = params.answers.filter((a) => a.correct).length;
            const type = params.behaviour?.type;
            choose(
                plain(params.question),
                params.answers.map((a) => ({
                    text: plain(a.text),
                    isRight: !!a.correct,
                })),
                {
                    mode:
                        type === "multi" || (type !== "single" && rights > 1)
                            ? "multiple"
                            : "single",
                },
            );
            if (type === "single" && rights > 1)
                problems.push(
                    `${name}: any of ${rights} answers is right there, and the new page wants just one of them`,
                );
            if (
                params.answers.some((a) =>
                    plain(a.tipsAndFeedback?.chosenFeedback),
                )
            )
                problems.push(
                    `${name}: what it says about each chosen answer is not on the new page`,
                );
        } else if (kind === "MultiMediaChoice") {
            const rights = params.options.filter((o) => o.correct).length;
            choose(
                plain(params.question),
                params.options.map((o) => ({
                    image: fileOf((o.media ?? o.image)?.params?.file),
                    isRight: !!o.correct,
                })),
                {
                    mode:
                        rights > 1 && !params.behaviour?.singleAnswer
                            ? "multiple"
                            : "single",
                },
            );
        } else if (kind === "TrueFalse")
            choose(
                plain(params.question),
                [
                    {
                        text: plain(params.l10n?.trueText) || "True",
                        isRight: String(params.correct) === "true",
                    },
                    {
                        text: plain(params.l10n?.falseText) || "False",
                        isRight: String(params.correct) !== "true",
                    },
                ],
                { mode: "single" },
            );
        else if (kind === "SingleChoiceSet" || kind === "Summary")
            // The first answer is the right one there.
            for (const one of params.choices ?? params.summaries)
                choose(
                    plain(one.question ?? params.intro),
                    (one.answers ?? one.summary).map((a, i) => ({
                        text: plain(a),
                        isRight: i === 0,
                    })),
                    { mode: "single" },
                );
        else if (kind === "DragQuestion")
            addIfItPlays(
                layDragQuestion(params, fileOf, (text) =>
                    problems.push(`${name}: ${text}`),
                ),
            );
        else
            addIfItPlays(
                layGaps(kind, params, picture, (text) =>
                    problems.push(`${name}: ${text}`),
                ),
            );
    }
    return { plan: { from: [1280, 720], pages }, problems };
}

const hash = (text) =>
    [...text.slice(0, 5000)].reduce(
        (sum, c) => (sum * 31 + c.charCodeAt(0)) | 0,
        7,
    );

const settingsOf = ({ behaviour = {} }) => ({
    ...(behaviour.enableSolutionsButton === false && {
        offerShowAnswer: false,
    }),
    ...(behaviour.enableRetry === false && { allowTriesPerTask: 1 }),
    ...(behaviour.randomAnswers !== false && { shuffleOptions: true }),
});

/** How high words are in a box of this width, in lines of 1.35. */
const heightOf = (text, look, width) =>
    Math.max(1, Math.ceil((text.length * look.size * 0.5) / width)) *
    look.size *
    1.35;

function layChoices(title, answers, picture) {
    const wide = picture ? 700 : 1200;
    const top = 30 + heightOf(title, kTitle, 1200) + 30;
    const items = title
        ? [
              {
                  text: title,
                  look: kTitle,
                  box: [40, 30, 1200, heightOf(title, kTitle, 1200)],
              },
          ]
        : [];
    if (picture) items.push({ image: picture, box: [780, top, 460, 420] });
    if (answers.some((a) => a.image)) {
        const across = Math.min(4, answers.length);
        const down = Math.ceil(answers.length / across);
        const size = Math.min(1180 / across - 20, (620 - top) / down - 20);
        const left = (1280 - across * (size + 20)) / 2;
        answers.forEach((a, i) =>
            items.push({
                image: a.image,
                answer: a.isRight,
                box: [
                    left + (i % across) * (size + 20),
                    top + Math.floor(i / across) * (size + 20),
                    size,
                    size,
                ],
            }),
        );
        return items;
    }
    const room = Math.min(90, (620 - top) / answers.length);
    answers.forEach((a, i) =>
        items.push({
            text: a.text,
            look: kWords,
            answer: a.isRight,
            box: [60, top + i * room, wide - 60, room - 14],
        }),
    );
    return items;
}

/** One box around these. */
function boxAround(boxes) {
    const [left, top] = [0, 1].map((i) => Math.min(...boxes.map((b) => b[i])));
    const [right, bottom] = [0, 1].map((i) =>
        Math.max(...boxes.map((b) => b[i] + b[i + 2])),
    );
    return [left, top, right - left, bottom - top];
}
const doOverlap = (a, b) =>
    [0, 1].every((i) => a[i] < b[i] + b[i + 2] && b[i] < a[i] + a[i + 2]);

/** The words of a gap or a distractor, without the tip and what H5P says after an answer: "word:tip\+Good\-No". */
const answerIn = (inside) => inside.split(/:|\\[+-]/)[0].trim();

/** Things to drag onto a picture, which H5P places itself: in percent of the picture, and in letters of 16 of its pixels. Returns { whyNot } when it would not play right. */
function layDragQuestion({ question }, fileOf, say) {
    const { width, height } = question.settings.size;
    const title = plain(question.settings.questionTitle);
    const scale = Math.min(1240 / width, 610 / height);
    const [left, top] = [(1280 - width * scale) / 2, 20];
    const box = (e) => [
        left + (e.x / 100) * width * scale,
        top + (e.y / 100) * height * scale,
        e.width * 16 * scale,
        e.height * 16 * scale,
    ];
    const background = fileOf(question.settings.background);
    const items = background
        ? [
              {
                  image: background,
                  box: [left, top, width * scale, height * scale],
              },
          ]
        : [];
    const { elements, dropZones } = question.task;
    const kinds = elements.map((_, i) => `p${i}`);
    const rightsOf = (zone) =>
        (zone.correctElements ?? []).map(Number).sort((a, b) => a - b);
    // A piece that is right in any of more places than there are pieces gets one large place for all of them.
    const largePlaces = new Map();
    for (const zone of dropZones) {
        const rights = rightsOf(zone);
        for (const i of rights) kinds[i] = `p${rights[0]}`;
        const sharing = dropZones.filter((z) =>
            rightsOf(z).some((i) => rights.includes(i)),
        );
        if (sharing.length < 2) continue;
        if (sharing.some((z) => rightsOf(z).join() !== rights.join()))
            return {
                whyNot: "some of its places take a part of the same pieces, and Bloom cannot tell which are right",
            };
        if (rights.some((i) => elements[i]?.multiple))
            return {
                whyNot: "one of its pieces belongs in several places at once",
            };
        if (sharing.length <= rights.length) continue;
        const whole = boxAround(sharing.map(box));
        if (
            dropZones.some(
                (z) => !sharing.includes(z) && doOverlap(box(z), whole),
            )
        )
            return {
                whyNot: "one of its pieces is right in any of several places, and another place is between them",
            };
        largePlaces.set(zone, zone === sharing[0] && whole);
    }
    elements.forEach((e, i) => {
        const isPiece = e.dropZones?.length;
        const file = fileOf(e.type.params.file);
        const words = plain(e.type.params.text);
        const base = { box: box(e), ...(isPiece && { piece: kinds[i] }) };
        if (file) items.push({ ...base, image: file });
        else if (words)
            items.push({
                ...base,
                text: words,
                look: isPiece ? kPiece : kWords,
            });
    });
    dropZones.forEach((zone) => {
        const rights = rightsOf(zone);
        const large = largePlaces.get(zone);
        const label = plain(zone.label);
        if (zone.showLabel && label)
            items.push({
                text: label,
                look: { ...kWords, size: 26 },
                box: [box(zone)[0], box(zone)[1] - 40, box(zone)[2], 36],
            });
        if (!rights.length)
            return say(
                `nothing belongs to the place "${label}", which the new page does not have`,
            );
        if (large === false) return;
        items.push({
            box: large ?? box(zone),
            place: kinds[rights[0]],
            isOutlined: true,
            ...((large || rights.length > 1) && { holds: "any" }),
        });
    });
    return { kind: "drag", name: title || undefined, items };
}

/** Sentences with gaps. Each stays whole, so that it can be translated, and the places for its words stand at its end. Returns { whyNot } when there is no room. */
function layGaps(kind, params, picture, say) {
    const isTyped = kind === "Blanks";
    const lines = (
        isTyped
            ? params.questions
            : String(params.textField).split(/\n|<\/p>|<br\b[^>]*>/i)
    )
        .map(plain)
        .filter(Boolean);
    const title = plain(isTyped ? params.text : params.taskDescription);
    const items = title
        ? [
              {
                  text: title,
                  look: kTitle,
                  box: [40, 24, 1200, heightOf(title, kTitle, 1200)],
              },
          ]
        : [];
    const top = 24 + heightOf(title, kTitle, 1200) + 24;
    const words = [];
    const each = /\*([^*]+)\*/g;
    const most = Math.max(
        ...lines.map((line) => [...line.matchAll(each)].length),
    );
    if (most > 5)
        return {
            whyNot: `a paragraph has ${most} gaps, and the new page has room for 5 beside it`,
        };
    const wide = 190;
    const first = 1240 - most * (wide + 16);
    const room = Math.min(
        110,
        (isTyped ? 600 - top : 500 - top) / lines.length,
    );
    lines.forEach((line, i) => {
        let n = 0;
        const gaps = [...line.matchAll(each)];
        const text = line.replace(each, () =>
            gaps.length > 1 ? `(${++n}) ______` : "______",
        );
        const look = { ...kWords, size: Math.min(32, room * 0.4) };
        items.push({
            text,
            look,
            box: [40, top + i * room, first - 60, room - 10],
        });
        gaps.forEach(([, inside], g) => {
            const [right, ...others] = answerIn(inside)
                .split("/")
                .map((a) => a.trim());
            const box = [
                first + g * (wide + 16),
                top + i * room,
                wide,
                Math.min(56, room - 10),
            ];
            if (isTyped) {
                items.push({
                    rectangle: "#ffffff",
                    box,
                    role: "answer",
                    value: [right, ...others].join("|"),
                });
            } else {
                const same = words.find((w) => w.text === right);
                const piece = same?.piece ?? `w${words.length + 1}`;
                words.push({ text: right, piece });
                items.push({ box, place: piece, isOutlined: true });
            }
        });
    });
    for (const [, extra] of String(params.distractors ?? "").matchAll(each))
        words.push({
            text: plain(answerIn(extra)),
            piece: `x${words.length + 1}`,
        });
    if (words.length > 15)
        return {
            whyNot: `it has ${words.length} words to drag, and the new page has room for 15`,
        };
    if (picture) say("its picture has no room on the new page");
    if (lines.some((line) => /\\[+-]/.test(line)))
        say("what it says about each answer is not on the new page");
    if (isTyped) return { kind: "type", items };
    const across = Math.min(5, words.length);
    // In another order than the gaps stand in.
    const mixed = [...words].sort((a, b) => a.text.localeCompare(b.text));
    mixed.forEach(({ text, piece }, i) =>
        items.push({
            text,
            piece,
            look: kPiece,
            box: [
                40 + (i % across) * (wide + 16),
                530 + Math.floor(i / across) * 66,
                wide,
                56,
            ],
        }),
    );
    return { kind: "drag", items };
}
