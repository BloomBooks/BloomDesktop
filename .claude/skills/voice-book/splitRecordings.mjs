/* eslint-env node */
/* global console, process */
// Splits recordings that a book already has, so that Bloom highlights one sentence at a time while a
// text box plays, and not the whole box. It records nothing and changes no sound file: it finds the
// pauses in each recording, and writes the times and the highlighting markup that the Talking Book tool's
// own Split writes (see voiceBook.mjs).
//
// Usage: node splitRecordings.mjs <book folder> [--dry-run]
// It needs ffmpeg and ffprobe on the PATH. Close the book in Bloom first.
//
// It takes every text box that was recorded as a whole, holds more than one sentence, and is not split
// yet. To split a long sentence into phrases, put "|" between them in the text first, as in Bloom.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
    JSDOM,
    findBookHtm,
    formatSeconds,
    loadBloomTextFunctions,
    planTextBox,
    writeSegmentSpans,
} from "./voiceBook.mjs";

/** Runs a program and returns what it printed; throws when it fails. */
function run(program, args) {
    const result = spawnSync(program, args, { encoding: "utf8" });
    if (result.error || result.status !== 0)
        throw new Error(
            `${program} failed: ${result.error?.message ?? result.stderr}`,
        );
    return result.stdout + result.stderr;
}

/** The length of the recording, and the pauses inside it (not the silence before or after the speech). */
function measureRecording(file) {
    const duration = Number(
        run("ffprobe", [
            ...["-v", "error", "-show_entries", "format=duration"],
            ...["-of", "csv=p=0", file],
        ]),
    );
    const report = run("ffmpeg", [
        ...["-hide_banner", "-i", file],
        ...["-af", "silencedetect=noise=-35dB:d=0.03", "-f", "null", "-"],
    ]);
    // A click in the middle of a pause makes ffmpeg report two short silences, so join those.
    const joined = [];
    for (const [, start, end] of report.matchAll(
        /silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/g,
    )) {
        const previous = joined.at(-1);
        if (previous && Number(start) - previous.end < 0.02)
            previous.end = Number(end);
        else joined.push({ start: Number(start), end: Number(end) });
    }
    const silences = joined.filter((s) => s.end - s.start >= 0.1);
    const isAtEdge = ({ start, end }) => start < 0.05 || end > duration - 0.05;
    const speechStart = silences.find((s) => s.start < 0.05)?.end ?? 0;
    const speechEnd =
        silences.find((s) => s.end > duration - 0.05)?.start ?? duration;
    return {
        duration,
        speechStart,
        speechEnd,
        pauses: silences.filter((s) => !isAtEdge(s)),
    };
}

/**
 * Chooses the pause that ends each sentence but the last: long ones, near where the length of the text
 * says that the sentence should end. Undefined when the recording has too few pauses.
 */
export function choosePauses(sentenceLengths, recording) {
    const { pauses, speechStart, speechEnd } = recording;
    const total = sentenceLengths.reduce((sum, length) => sum + length, 0);
    const speech = speechEnd - speechStart;
    let read = 0;
    const expected = sentenceLengths
        .slice(0, -1)
        .map((length) => speechStart + ((read += length) / total) * speech);
    // best[p] is the cheapest choice so far whose last pause is number p.
    let best = [{ cost: 0, chosen: [], last: -1 }];
    for (const time of expected) {
        const next = [];
        pauses.forEach((pause, p) => {
            const middle = (pause.start + pause.end) / 2;
            const cost =
                Math.abs(middle - time) / speech - (pause.end - pause.start);
            const before = best
                .filter((choice) => choice.last < p)
                .sort((a, b) => a.cost - b.cost)[0];
            if (before)
                next.push({
                    cost: before.cost + cost,
                    chosen: [...before.chosen, pause],
                    last: p,
                });
        });
        best = next;
    }
    return best.sort((a, b) => a.cost - b.cost)[0]?.chosen;
}

async function main() {
    const [bookFolder, ...options] = process.argv.slice(2);
    if (!bookFolder)
        throw new Error(
            "Usage: node splitRecordings.mjs <book folder> [--dry-run]",
        );
    const isDryRun = options.includes("--dry-run");
    const htmPath = findBookHtm(bookFolder);
    let html = fs.readFileSync(htmPath, "utf8");
    const bloom = await loadBloomTextFunctions();
    const doc = new JSDOM(html.replace(/^\uFEFF/, "")).window.document;

    let changed = 0;
    for (const box of doc.querySelectorAll(
        '.bloom-page .bloom-editable.audio-sentence[data-audiorecordingmode="TextBox"]:not([data-book])',
    )) {
        const times = box.getAttribute("data-audiorecordingendtimes") ?? "";
        if (times.trim().includes(" ")) continue; // already split
        const file = path.join(bookFolder, "audio", box.id + ".mp3");
        if (!fs.existsSync(file)) continue;
        for (const span of box.querySelectorAll("span.bloom-highlightSegment"))
            span.replaceWith(...span.childNodes);
        const plan = planTextBox(doc, box, bloom);
        if (plan.sentences.length < 2) continue;

        const recording = measureRecording(file);
        const chosen = choosePauses(
            plan.sentences.map((s) => s.end - s.start),
            recording,
        );
        if (!chosen) {
            console.log(
                `NOT SPLIT ${box.id}: ${plan.sentences.length} sentences, but only ${recording.pauses.length} pauses`,
            );
            continue;
        }
        const ends = [
            ...chosen.map((pause) => (pause.start + pause.end) / 2),
            recording.duration,
        ].map(formatSeconds);
        console.log(`${box.id}: ends ${ends.join(" ")}`);
        plan.sentences.forEach((s, i) =>
            console.log(`   ${ends[i]}  ${plan.speech.slice(s.start, s.end)}`),
        );
        writeSegmentSpans(doc, plan);

        // Change only this box in the file, so that the rest of the book stays byte for byte the same.
        const start = html.search(
            new RegExp(`<div\\b[^>]*\\sid="${box.id}"[^>]*>`),
        );
        const tag = html.slice(start, html.indexOf(">", start) + 1);
        const end = html.indexOf("</div>", start);
        const newTag = tag
            .replace(
                / (data-audiorecordingendtimes|data-duration)="[^"]*"/g,
                "",
            )
            .replace(/class="([^"]*)"/, (whole, classes) =>
                classes.includes("bloom-postAudioSplit")
                    ? whole
                    : `class="${classes} bloom-postAudioSplit"`,
            )
            .replace(
                />$/,
                ` data-duration="${ends.at(-1)}" data-audiorecordingendtimes="${ends.join(" ")}">`,
            );
        html = html.slice(0, start) + newTag + box.innerHTML + html.slice(end);
        changed++;
    }
    if (changed && !isDryRun) fs.writeFileSync(htmPath, html, "utf8");
    console.log(
        `${changed} text boxes split${isDryRun ? " (dry run, nothing saved)" : ""}`,
    );
}

await main();
