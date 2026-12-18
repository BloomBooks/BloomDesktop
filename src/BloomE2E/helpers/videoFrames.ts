// Read the pictures of a video that Bloom made, to check what a person would see when they play it:
// that no frame is black, that the picture never stands still while something moves, and where the
// highlight of the sentence being read shows.
//
// The video is decoded with the ffmpeg.exe that Bloom ships beside Bloom.exe, so the test needs
// nothing installed. That ffmpeg is built with only the filters Bloom uses (no freezedetect,
// blackdetect, mpdecimate or ssim), so it only shrinks each frame and hands over its pixels, and
// the measures are made here.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as Path from "node:path";
import { findBloomExe } from "../fixtures/launchBloom";
import { getMp4VideoFrameTimes, getMp4VideoSize } from "./videos";
import { slowed } from "../fixtures/slowMode";

/** The frames of a video, shrunk to `width` x `height`, each as RGB bytes, 3 to a pixel. */
export interface IVideoFrames {
    width: number;
    height: number;
    /** When each frame is shown, in seconds from the start (getMp4VideoFrameTimes). */
    times: number[];
    frames: Buffer[];
}

/** The color in which Bloom Player paints the sentence being read (@audioHighlighting, #febf00). */
export const kAudioHighlightColor = { r: 254, g: 191, b: 0 };

/**
 * Decode every frame of the MP4 video at `mp4Path`, shrunk to `width` pixels across (enough to
 * see a page's layout and a highlighted line, small enough to hold every frame in memory), and
 * return each with the time at which it is shown. Each frame decoded is one that the file holds,
 * none repeated or dropped to make a steady rate (-fps_mode passthrough), so the frames and the
 * times line up.
 */
export async function readVideoFrames(
    mp4Path: string,
    width = 128,
): Promise<IVideoFrames> {
    const mp4 = fs.readFileSync(mp4Path);
    const times = getMp4VideoFrameTimes(mp4);
    const size = getMp4VideoSize(mp4);
    // ffmpeg's scaler wants an even height for this pixel format's source.
    const height = Math.max(
        2,
        Math.round((width * size.height) / size.width / 2) * 2,
    );
    const ffmpeg = Path.join(Path.dirname(findBloomExe()), "ffmpeg.exe");
    const frameBytes = width * height * 3;
    const raw = await new Promise<Buffer>((resolve, reject) =>
        execFile(
            ffmpeg,
            [
                "-v",
                "error",
                "-i",
                mp4Path,
                "-an",
                "-vf",
                `scale=${width}:${height}:flags=area,format=rgb24`,
                "-fps_mode",
                "passthrough",
                "-f",
                "rawvideo",
                "pipe:1",
            ],
            {
                encoding: "buffer",
                maxBuffer: frameBytes * (times.length + 1),
                timeout: slowed(120000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(
                          new Error(
                              `${ffmpeg} could not decode ${mp4Path}: ${error.message}\n${stderr.toString()}`,
                          ),
                      )
                    : resolve(stdout),
        ),
    );
    if (raw.length !== frameBytes * times.length)
        throw new Error(
            `ffmpeg decoded ${raw.length / frameBytes} frames of ${mp4Path}, whose video track lists ${times.length}.`,
        );
    const frames = times.map((_, i) =>
        raw.subarray(i * frameBytes, (i + 1) * frameBytes),
    );
    return { width, height, times, frames };
}

/** How bright a frame is on average, from 0 (black) to 255 (white), as the eye weighs colors. */
export function meanBrightness(frame: Buffer): number {
    let sum = 0;
    for (let i = 0; i < frame.length; i += 3)
        sum += 0.299 * frame[i] + 0.587 * frame[i + 1] + 0.114 * frame[i + 2];
    return sum / (frame.length / 3);
}

/**
 * How much two frames of the same size differ: the mean difference of their color values, from
 * 0 (the same picture) to 255. The noise of compression alone stays under 0.05.
 */
export function frameChange(a: Buffer, b: Buffer): number {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
}

/**
 * The share (0 to 1) of a frame's pixels that have the color `color`, within `tolerance` of each
 * of its red, green and blue values. Compression blurs a color's edges, so a thin band of color
 * keeps only part of its pixels; a tolerance of 40 still tells Bloom Player's highlight from the
 * picture and the text of the test's books.
 */
export function shareOfColor(
    frame: Buffer,
    color: { r: number; g: number; b: number },
    tolerance = 40,
): number {
    let count = 0;
    for (let i = 0; i < frame.length; i += 3)
        if (
            Math.abs(frame[i] - color.r) < tolerance &&
            Math.abs(frame[i + 1] - color.g) < tolerance &&
            Math.abs(frame[i + 2] - color.b) < tolerance
        )
            count++;
    return count / (frame.length / 3);
}

/** The indexes of the frames of `video` shown from `from` up to `to` seconds. */
export function framesBetween(
    video: IVideoFrames,
    from: number,
    to: number,
): number[] {
    return video.times
        .map((time, index) => ({ time, index }))
        .filter(({ time }) => time >= from && time < to)
        .map(({ index }) => index);
}

/** One page turn of a video, as findPageTurns measures it. */
export interface IPageTurn {
    /** When the frame that changes most in the turn is shown, in seconds from the start. */
    at: number;
    /** The largest change from one frame to the next in the turn (frameChange). */
    largestStep: number;
    /** The change from the frame before the turn to the frame after it (frameChange). */
    whole: number;
    /** The mean brightness (meanBrightness) of the frame before the turn and the frame after it. */
    endsBrightness: [number, number];
    /** The mean brightness of the darkest frame of the turn, its two ends included. */
    darkest: number;
    /** The longest time between two frames of the turn, in seconds. */
    longestGap: number;
    /**
     * The longest time, in seconds, that the picture stands still in the middle of the turn: from
     * its first change to its last, how long one picture shows before it changes again.
     */
    longestHold: number;
}

/**
 * Find the page turns of a video of a book: each stretch in which one frame differs from the one
 * before it by more than `minStep`, which a page sliding over another does and a picture that the
 * Motion tool moves does not. A turn is measured from `margin` seconds before its largest step to
 * `margin` seconds after it; Bloom Player slides a page in over about 0.3 s. Steps closer together
 * than `margin` belong to one turn.
 */
export function findPageTurns(
    video: IVideoFrames,
    minStep = 20,
    margin = 0.3,
): IPageTurn[] {
    const steps = video.frames.map((frame, i) =>
        i === 0 ? 0 : frameChange(video.frames[i - 1], frame),
    );
    // The frame of each turn that changes most.
    const peaks: number[] = [];
    steps.forEach((step, i) => {
        if (step <= minStep) return;
        const last = peaks.at(-1);
        if (last !== undefined && video.times[i] - video.times[last] < margin) {
            if (step > steps[last]) peaks[peaks.length - 1] = i;
        } else peaks.push(i);
    });
    return peaks.map((peak) => {
        const at = video.times[peak];
        const first = Math.max(
            0,
            video.times.findIndex((time) => time >= at - margin),
        );
        let last = video.times.findIndex((time) => time > at + margin);
        last = last < 0 ? video.times.length - 1 : last - 1;
        const range = Array.from(
            { length: last - first + 1 },
            (_, k) => first + k,
        );
        return {
            at,
            largestStep: Math.max(...range.slice(1).map((i) => steps[i])),
            whole: frameChange(video.frames[first], video.frames[last]),
            endsBrightness: [
                meanBrightness(video.frames[first]),
                meanBrightness(video.frames[last]),
            ],
            darkest: Math.min(
                ...range.map((i) => meanBrightness(video.frames[i])),
            ),
            longestHold: longestHoldWithin(video, steps, range),
            longestGap: Math.max(
                ...range
                    .slice(1)
                    .map((i) => video.times[i] - video.times[i - 1]),
            ),
        };
    });
}

/**
 * A copy of `video` without the frames shown from `from` up to `to` seconds, the frames after
 * them moved up to fill the gap at the same rate: a video that cuts from the picture before the
 * stretch to the picture after it. A test uses it to show that its measures catch a cut.
 */
export function withoutFramesBetween(
    video: IVideoFrames,
    from: number,
    to: number,
): IVideoFrames {
    const keep = video.times
        .map((time, index) => ({ time, index }))
        .filter(({ time }) => time < from || time >= to)
        .map(({ index }) => index);
    return {
        ...video,
        times: video.times.slice(0, keep.length),
        frames: keep.map((i) => video.frames[i]),
    };
}

/** The change under which two frames show the same picture: the noise of compression alone. */
const kSamePicture = 0.05;

/**
 * The longest time that the frames `range` of `video` hold one picture, between the first frame
 * that changes it by more than 1 (`steps`, from the frame before) and the last.
 */
function longestHoldWithin(
    video: IVideoFrames,
    steps: number[],
    range: number[],
): number {
    const moving = range.filter((i) => steps[i] > 1);
    if (moving.length < 2) return 0;
    const changes = range.filter(
        (i) =>
            i >= moving[0] && i <= moving.at(-1)! && steps[i] >= kSamePicture,
    );
    return Math.max(
        ...changes
            .slice(1)
            .map((i, k) => video.times[i] - video.times[changes[k]]),
    );
}

/**
 * Where a page stops in the middle of its slide: each time that `video` holds one picture for
 * longer than `longestHold` seconds right after a frame that changed the picture by more than
 * `minStep`, as only a sliding page does (findPageTurns). A slide eases to its end over several
 * frames, so a page that has finished sliding is not held right after such a step. Found over the
 * whole video, so a stall that findPageTurns splits into two turns is found too. Each is
 * described as "<ms> ms at <s> s".
 */
export function findStallsMidSlide(
    video: IVideoFrames,
    minStep = 20,
    longestHold = 0.2,
): string[] {
    const stalls: string[] = [];
    for (let i = 1; i < video.frames.length - 1; i++) {
        if (frameChange(video.frames[i - 1], video.frames[i]) <= minStep)
            continue;
        let next = i + 1;
        while (
            next < video.frames.length &&
            frameChange(video.frames[i], video.frames[next]) < kSamePicture
        )
            next++;
        if (next === video.frames.length) continue;
        const held = video.times[next] - video.times[i];
        if (held > longestHold)
            stalls.push(
                `${(held * 1000).toFixed(0)} ms at ${video.times[i].toFixed(2)} s`,
            );
    }
    return stalls;
}
