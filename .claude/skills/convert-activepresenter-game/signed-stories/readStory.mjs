// Read a story of the PNG Sign Language series (Aunty's Eyes and 15 others) from its widget's file. All of them
// come from one ActivePresenter template: a start slide, choose-one questions with three answers, open questions,
// each with a signed video and a picture, and an end slide.
//
//   node readStory.mjs <rlprez.json>        (decoders/tojson.py makes it)
//
// It prints { start, questions, end, feedback, odd }. Pictures and videos are resource numbers, as in res_<n>. `odd`
// lists what the usual story does not have: look at each of these by eye, and play it.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kind = { text: 0, media: 4, group: 21, radioButton: 18 };
const usualKinds = [0, 2, 4, 10, 18, 21];

const rectOf = (o) => {
    const r = o.s?.[0]?.w?.[0]?.r;
    return Array.isArray(r) ? r.map(Number) : [0, 0, 0, 0];
};
const areaOf = (o) => rectOf(o)[2] * rectOf(o)[3];
const textOf = (o) =>
    String(o.s?.[0]?.t?.[0] ?? "")
        .replace(/<[^>]+>/g, "")
        .replace(/&apos;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
const pictureOf = (o) => o.s?.[0]?.im?.[0];
const flat = (list) => (list ?? []).flatMap((o) => [o, ...flat(o.cc)]);
const isNumbered = (text) => /^\d+\s*\./.test(text);

export function readStory(file) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    const odd = [];
    const story = { questions: [], feedback: {} };
    for (const f of data.feedbacks ?? [])
        story.feedback[f.at.replace(" Feedback", "")] = flat(f.cc)
            .filter((o) => o.k === kind.text && textOf(o))
            .sort((a, b) => rectOf(a)[1] - rectOf(b)[1])
            .map(textOf);
    for (const slide of data.slides) {
        const objects = flat(slide.cc);
        const note = (what) => odd.push(`slide ${slide.i}: ${what}`);
        const pictures = objects
            .filter((o) => pictureOf(o) && areaOf(o) > 40000)
            .sort((a, b) => areaOf(b) - areaOf(a));
        const videos = objects
            .filter((o) => o.k === kind.media)
            .map((o) => o.mi);
        const words = objects
            .filter((o) => o.k === kind.text && textOf(o))
            .sort((a, b) => rectOf(a)[1] - rectOf(b)[1]);
        // The question is the text with a number in front, or else the highest text of the slide.
        const title = words.find((o) => isNumbered(textOf(o))) ?? words[0];
        const radios = objects.filter((o) => o.k === kind.radioButton);
        const read = {
            slide: slide.i,
            title: title && textOf(title),
            video: videos[0],
            picture: pictures[0] && pictureOf(pictures[0]),
        };
        if (radios.length || (title && isNumbered(textOf(title)))) {
            if (radios.length) {
                const question = objects.find(
                    (o) => o.k === kind.group && o.e?.v,
                );
                read.choices = radios
                    .map((o) => ({
                        text: textOf(o),
                        right: question.e.v.includes(o.i),
                    }))
                    .sort((a, b) => (a.text < b.text ? -1 : 1));
                read.tries = question.e.a;
                const right = read.choices.filter((c) => c.right).length;
                if (right !== 1) note(`${right} right answers`);
                if (radios.length !== 3) note(`${radios.length} answers`);
            }
            if (!videos.length) note("no video");
            if (videos.length > 1)
                note(`${videos.length} videos: play it to see which one shows`);
            if (!pictures.length) note("no picture");
            if (pictures.length > 1) note(`${pictures.length} large pictures`);
            const more = words
                .filter((o) => o !== title)
                .map(textOf)
                .filter((text) => !/^(Next|Check)$/.test(text));
            if (more.length) note(`more words: ${more.join(" / ")}`);
            story.questions.push(read);
        } else if (!story.start) story.start = read;
        else if (words.some((o) => /End/i.test(textOf(o)))) story.end = read;
        else note(`no question and no end: ${words.map(textOf).join(" / ")}`);
        for (const o of objects)
            if (!usualKinds.includes(o.k)) note(`an object of kind ${o.k}`);
    }
    story.odd = odd;
    return story;
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
    console.log(JSON.stringify(readStory(process.argv[2]), null, 1));
