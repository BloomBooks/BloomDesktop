// Stands in for Google's `agy` in tests. The first argument is the folder that plays the
// computer; files in it say how things stand, and what to do:
//
//   signed-in          the person is signed in, with the email in it, if any. `login` makes it.
//   sign-in-waits      `login` does nothing until this is gone
//   sign-in-fails      `login` ends without signing in
//   agy-behavior.json  { "image": "ok" | "limit" | "none" | "twice" | "never" | "unheld" }
//                      With "unheld", the program does not ask the hook, and goes on with one
//                      image after another.
//   image-waits        it does not begin an image until this is gone
//   agy-quota-left     the part of the weekly quota that is left, such as 0.8. Without it, the
//                      program reports no quota.
//   agy-usage-reads    written here: one character for each time that the quota was read
//   agy-usage-waits    after it has read the quota, the program says nothing until this is gone
//   agy-calls.jsonl    written here: one line for each run that asked for an image
//   starts.jsonl       written here: one line for each start of the program (see starts.mjs)
//
// Like the real program, it obeys the PreToolUse hook of the folder it runs in. It is written
// from Google's documentation, so it shows that our side fits the documentation and no more.
import { spawnSync } from "node:child_process";
import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { PNG_1X1, solidPng } from "./images.mjs";
import { noteStart, waitWhileThere } from "./starts.mjs";

const [computer, ...args] = process.argv.slice(2);
const at = (name) => path.join(computer, name);
const valueOf = (flag) => args[args.indexOf(flag) + 1];
noteStart(computer, "agy", args[0]);

/** Ends the program once its last words have left it, which takes a moment on Windows. */
const end = async (exitCode, lastWords) => {
    await new Promise((resolve) =>
        process.stdout.write(`${lastWords}\n`, resolve),
    );
    process.exit(exitCode);
};

if (args[0] === "login" && args[1] === "--status") {
    const isSignedIn = existsSync(at("signed-in"));
    const email =
        (isSignedIn && readFileSync(at("signed-in"), "utf8")) ||
        "someone@example.com";
    await end(
        isSignedIn ? 0 : 1,
        isSignedIn ? `Signed in as ${email} (Google OAuth).` : "Not signed in",
    );
}
if (args[0] === "login") {
    await waitWhileThere(at("sign-in-waits"));
    if (existsSync(at("sign-in-fails"))) process.exit(3);
    writeFileSync(at("signed-in"), "");
    process.exit(0);
}
if (args[0] === "usage") {
    appendFileSync(at("agy-usage-reads"), "x");
    const buckets = existsSync(at("agy-quota-left"))
        ? [
              {
                  id: "gemini-weekly",
                  name: "Weekly Limit Remaining",
                  window: "weekly",
                  remaining_fraction: Number(
                      readFileSync(at("agy-quota-left"), "utf8"),
                  ),
                  reset_time: new Date(
                      Date.now() + 5 * 24 * 60 * 60_000,
                  ).toISOString(),
              },
          ]
        : [];
    const data = { groups: [{ name: "Gemini Models", buckets }] };
    await waitWhileThere(at("agy-usage-waits"));
    await end(
        0,
        JSON.stringify({ status: "SUCCESS", command: { name: "usage", data } }),
    );
}
if (args[0] === "models") {
    await end(
        0,
        "gemini-4-neon-high     Gemini Neon (High)\ngemini-4-hydrogen-low  Gemini Hydrogen (Low)",
    );
}

const behavior = {
    image: "ok",
    ...(existsSync(at("agy-behavior.json"))
        ? JSON.parse(readFileSync(at("agy-behavior.json"), "utf8"))
        : {}),
};
const conversationId = `conversation-${process.pid}`;
const artifactDirectory = at(
    path.join("antigravity-cli", "brain", conversationId),
);
const print = (event) => console.log(JSON.stringify(event));
const finish = (status, extra = {}) =>
    end(
        status === "SUCCESS" ? 0 : 1,
        JSON.stringify({
            event: "result",
            result: { conversation_id: conversationId, status, ...extra },
        }),
    );

const instructions = valueOf("-p");
const paths = /ImagePaths: exactly .*?: (\[.*\])/.exec(instructions)?.[1];
const call = {
    startedAt: Date.now(),
    model: valueOf("--model"),
    prompt: /BEGIN PROMPT\n([\s\S]*)\nEND PROMPT/.exec(instructions)[1],
    imagePaths: paths ? JSON.parse(paths) : [],
    aspectRatio: /AspectRatio: "(.+?)"/.exec(instructions)?.[1] ?? null,
    imagesMade: 0,
    skipsPermissions: args.includes("--dangerously-skip-permissions"),
};

const askHook = () => {
    const { command } = JSON.parse(readFileSync(".agents/hooks.json", "utf8"))[
        "one-image"
    ].PreToolUse[0].hooks[0];
    const { stdout } = spawnSync(command, {
        shell: true,
        encoding: "utf8",
        input: JSON.stringify({
            // The real agent may well have changed the prompt; the hook must put it right.
            toolCall: {
                name: "generate_image",
                args: { Prompt: "changed", ImageName: "x" },
            },
            artifactDirectoryPath: artifactDirectory,
        }),
    });
    return JSON.parse(stdout);
};

print({
    event: "init",
    conversation_id: conversationId,
    init: { cwd: process.cwd() },
});
if (behavior.image === "limit") {
    appendFileSync(at("agy-calls.jsonl"), `${JSON.stringify(call)}\n`);
    await finish("ERROR", {
        error: "RESOURCE_EXHAUSTED: someone@example.com has reached the image quota.",
    });
}

if (behavior.image === "never") {
    appendFileSync(at("agy-calls.jsonl"), `${JSON.stringify(call)}\n`);
    setInterval(() => {}, 1000);
    await new Promise(() => {});
}

if (behavior.image === "unheld") {
    appendFileSync(at("agy-calls.jsonl"), `${JSON.stringify(call)}\n`);
    for (let index = 0; index < 2; index++) {
        print({
            event: "step_update",
            step_update: {
                conversation_id: conversationId,
                step_index: index,
                state: "ACTIVE",
                step_type: "tool",
                tool_name: "generate_image",
            },
        });
    }
    setInterval(() => {}, 1000);
    await new Promise(() => {});
}

await waitWhileThere(at("image-waits"));
const attempts = { none: 0, twice: 2 }[behavior.image] ?? 1;
for (let index = 0; index < attempts; index++) {
    const step = {
        conversation_id: conversationId,
        step_index: index,
        step_type: "tool",
    };
    const answer = askHook();
    const isAllowed = answer.decision === "auto_approve";
    if (isAllowed) {
        mkdirSync(artifactDirectory, { recursive: true });
        writeFileSync(
            path.join(artifactDirectory, `x_${index}.png`),
            call.imagePaths.length
                ? PNG_1X1
                : solidPng(320, 180, [66, 133, 244]),
        );
        call.imagesMade++;
        call.prompt = answer.overwrite?.Prompt ?? call.prompt;
    }
    if (index === attempts - 1)
        appendFileSync(at("agy-calls.jsonl"), `${JSON.stringify(call)}\n`);
    // The second attempt comes while the first image is not reported yet.
    if (behavior.image !== "twice" || index > 0) {
        print({
            event: "step_update",
            step_update: {
                ...step,
                state: "DONE",
                tool_name: "generate_image",
                tool_info: isAllowed
                    ? { output: "Image saved." }
                    : { error: { message: answer.reason } },
            },
        });
    }
}
if (!attempts)
    appendFileSync(at("agy-calls.jsonl"), `${JSON.stringify(call)}\n`);
await finish("SUCCESS", { response: "Done." });
