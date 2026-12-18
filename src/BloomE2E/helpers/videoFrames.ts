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
