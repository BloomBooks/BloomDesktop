// Generate a picture with OpenRouter from a prompt and reference pictures (for the style).
//
//   node .claude/skills/make-bloom-game/genImage.mjs <out.png> "<prompt>" [ref1.jpg ref2.png ...]
//
// The key is read from the Windows User environment (OPENROUTER_IMAGES) through PowerShell at call
// time, because a Git Bash or Node process started before the key was set does not inherit it. The
// key is never printed. The request carries a generic client title and nothing about the user.
// Set OPENROUTER_IMAGE_MODEL to try another model.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const [out, prompt, ...refs] = process.argv.slice(2);
if (!out || !prompt) {
    console.error('usage: genImage.mjs <out.png> "<prompt>" [refs...]');
    process.exit(1);
}
const model =
    process.env.OPENROUTER_IMAGE_MODEL || "google/gemini-nano-banana-3";
const key = execFileSync(
    "powershell",
    [
        "-NoProfile",
        "-Command",
        "[Environment]::GetEnvironmentVariable('OPENROUTER_IMAGES','User')",
    ],
    { encoding: "utf8" },
).trim();
if (!key)
    throw new Error(
        "OPENROUTER_IMAGES is not set in the Windows User environment",
    );

const mime = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
};
const content = [{ type: "text", text: prompt }];
for (const r of refs) {
    const type = mime[path.extname(r).toLowerCase()];
    content.push({
        type: "image_url",
        image_url: {
            url: `data:${type};base64,${readFileSync(r).toString("base64")}`,
        },
    });
}
const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "X-Title": "picture generator",
    },
    body: JSON.stringify({
        model,
        modalities: ["image", "text"],
        messages: [{ role: "user", content }],
    }),
});
const json = await res.json();
if (!res.ok)
    throw new Error(`${res.status} ${JSON.stringify(json).slice(0, 500)}`);
const msg = json.choices?.[0]?.message;
const url = msg?.images?.[0]?.image_url?.url;
if (!url)
    throw new Error(
        "no image in the answer: " + JSON.stringify(msg ?? json).slice(0, 500),
    );
writeFileSync(out, Buffer.from(url.split(",")[1], "base64"));
console.log(
    "wrote",
    out,
    "cost",
    json.usage?.cost ?? "?",
    msg.content ? "text: " + msg.content.slice(0, 200) : "",
);
