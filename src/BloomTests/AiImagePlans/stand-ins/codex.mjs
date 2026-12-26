// Stands in for `codex app-server` in tests. The first argument is the folder that plays the
// computer; files in it say how things stand:
//
//   codex-plan           the plan of the person who is signed in ("plus", "free"). Signing in
//                        makes it.
//   codex-sign-in-waits  signing in does not end until this is gone
//   codex-workspace      the name of that person's workspace, if any
//   codex-used-percent   how much of the 5-hour limit is used; 28 without it
//   codex-sign-in-url    the page to sign in on, in place of OpenAI's
//   codex-lingers        the program does not end when it is told to
//   codex-limits-hang    it never answers how much of the limits is used
//   codex-limits-asked   written here: when it was asked that
//   image-waits          it does not begin an image until this is gone
//   codex-behavior.json  { "image": "ok" | "file" | "limit" | "no-image" | "never" | "exits" }
//                        With "exits", the program ends in the middle of the turn.
//                        With "file", the image is in `generated/image.png`, as the real program
//                        leaves it in a folder of its own, and not in the message.
//   codex-calls.jsonl    written here: one line for each image that was asked for
//   starts.jsonl         written here: one line for each start of the program (see starts.mjs)
import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { solidPng } from "./images.mjs";
import { noteStart, waitWhileThere } from "./starts.mjs";

const computer = process.argv[2];
const at = (name) => path.join(computer, name);
const read = (name) =>
    existsSync(at(name)) ? readFileSync(at(name), "utf8") : null;
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const threadId = "thread-1";
noteStart(computer, "codex", process.argv[3]);
let instructions = "";

const answers = {
    initialize: () => ({}),
    "account/read": () => {
        const planType = read("codex-plan");
        const workspaceName = read("codex-workspace");
        return {
            account: planType
                ? {
                      type: "chatgpt",
                      email: "name@example.com",
                      planType,
                      workspaceName,
                  }
                : null,
        };
    },
    // The limits reset in the year 2100, because the app passes over one that has reset already.
    "account/rateLimits/read": () => ({
        rateLimits: {
            primary: {
                usedPercent: Number(read("codex-used-percent") ?? 28),
                windowDurationMins: 300,
                resetsAt: 4102300000,
            },
            secondary: {
                usedPercent:
                    JSON.parse(read("codex-behavior.json") ?? "{}").image ===
                    "limit"
                        ? 100
                        : 9,
                windowDurationMins: 10080,
                resetsAt: 4102600000,
            },
        },
    }),
    "account/login/start": () => {
        void waitWhileThere(at("codex-sign-in-waits")).then(() => {
            writeFileSync(at("codex-plan"), "plus");
            send({
                method: "account/login/completed",
                params: { loginId: "login-1", success: true },
            });
        });
        return {
            type: "chatgpt",
            loginId: "login-1",
            authUrl:
                read("codex-sign-in-url") ?? "https://auth.openai.com/stand-in",
        };
    },
    "model/list": () => ({ data: [{ id: "gpt-6-luna" }] }),
    "thread/start": (params) => {
        instructions = params.developerInstructions;
        return { thread: { id: threadId } };
    },
    "turn/interrupt": () => {
        send({
            method: "turn/completed",
            params: { threadId, turn: { error: null } },
        });
        return {};
    },
    "turn/start": (params) => {
        const paths = /exactly this JSON array, in this order: (.*)$/m.exec(
            instructions,
        )?.[1];
        const images = (paths ? JSON.parse(paths) : []).map((file) => ({
            path: file,
            base64: readFileSync(file, "base64"),
        }));
        appendFileSync(
            at("codex-calls.jsonl"),
            `${JSON.stringify({ prompt: params.input[0].text, images })}\n`,
        );
        void waitWhileThere(at("image-waits")).then(() => {
            const { image = "ok" } = JSON.parse(
                read("codex-behavior.json") ?? "{}",
            );
            if (image === "never") return;
            if (image === "exits") {
                console.error("panicked for name@example.com");
                process.exitCode = 3;
                process.stdin.destroy();
                return;
            }
            if (image === "ok" || image === "file") {
                const png = solidPng(300, 200, [16, 163, 127]);
                const savedPath = at(path.join("generated", "image.png"));
                if (image === "file") {
                    mkdirSync(path.dirname(savedPath), { recursive: true });
                    writeFileSync(savedPath, png);
                }
                const item = {
                    type: "imageGeneration",
                    status: "completed",
                    ...(image === "file"
                        ? { savedPath }
                        : { result: png.toString("base64") }),
                };
                send({
                    method: "item/completed",
                    params: { threadId, turnId: "turn-1", item },
                });
                return;
            }
            const error =
                image === "limit"
                    ? {
                          message: "Usage limit",
                          codexErrorInfo: "usageLimitExceeded",
                      }
                    : {
                          message:
                              "The request was refused. Account: name@example.com",
                          codexErrorInfo: "other",
                      };
            send({
                method: "turn/completed",
                params: { threadId, turn: { error } },
            });
        });
        return {};
    },
};

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
    const { id, method, params } = JSON.parse(line);
    if (method === "account/rateLimits/read") {
        writeFileSync(at("codex-limits-asked"), "");
        if (existsSync(at("codex-limits-hang"))) return;
    }
    if (id !== undefined) send({ id, result: answers[method](params) });
});
lines.on("close", () => {
    if (existsSync(at("codex-lingers"))) setInterval(() => {}, 1000);
    else process.exit(0);
});
