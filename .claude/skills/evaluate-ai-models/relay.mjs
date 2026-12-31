// Stands between Codex and OpenRouter, on this computer only: passes each request on, and notes which model answered at
// which thinking level and what that cost. For OpenRouter's routers it adds settings that Codex cannot send, such as the
// models that may be chosen. run.mjs starts it: node relay.mjs <file for the notes> <dollars> <"plugins" as JSON, or nothing>
// It lets nothing more through when so many dollars are spent.
// It prints its port. The person's key passes through, and is never written anywhere.

import fs from "node:fs";
import http from "node:http";

const [notes, limit, plugins] = process.argv.slice(2);
let spent = 0;

/** What came of a request, from the last event of the answer. */
function readAnswer(text) {
    const last = text
        .split("\n")
        .findLast(
            (line) =>
                line.startsWith("data: {") &&
                line.includes('"response.completed"'),
        );
    if (!last) return { error: text.slice(0, 500) };
    const event = JSON.parse(last.slice("data: ".length));
    const { model, usage, openrouter_metadata } = event.response;
    const router = (
        openrouter_metadata ?? event.openrouter_metadata
    )?.pipeline?.find((stage) => stage.data?.candidates)?.data;
    return {
        model,
        dollars: usage.cost,
        // A router can choose another level than the one that it was asked for.
        level: router?.candidates.find(
            // The router names a model with its date, such as openai/gpt-6.2-sol-20261118.
            (candidate) =>
                candidate.model.replace(/-\d{8}$/, "") ===
                model.replace(/-\d{4,8}$/, ""),
        )?.effort,
        why: router?.reason,
    };
}

const server = http.createServer(async (request, response) => {
    const parts = [];
    for await (const part of request) parts.push(part);
    let body = Buffer.concat(parts);
    let asked;
    if (request.method === "POST") {
        const data = JSON.parse(body);
        asked = data.reasoning?.effort;
        if (plugins) data.plugins = JSON.parse(plugins);
        // OpenRouter sets aside what the longest possible answer would cost, and with little credit left it refuses the
        // request or has Codex wait for minutes. No step of these jobs needs a longer answer than this.
        data.max_output_tokens = 16000;
        body = JSON.stringify(data);
    }
    if (spent >= Number(limit)) {
        response.writeHead(402, { "content-type": "text/plain" });
        response.end("The trial has spent what it may. No credit left.");
        return;
    }
    const headers = { ...request.headers, "x-openrouter-metadata": "enabled" };
    for (const name of [
        "host",
        "connection",
        "content-length",
        "accept-encoding",
    ])
        delete headers[name];
    const started = Date.now();
    const reply = await fetch(`https://openrouter.ai${request.url}`, {
        method: request.method,
        headers,
        body: body.length ? body : undefined,
    });
    response.writeHead(reply.status, {
        "content-type": reply.headers.get("content-type") ?? "text/plain",
        ...(reply.headers.has("retry-after") && {
            "retry-after": reply.headers.get("retry-after"),
        }),
    });
    const decoder = new TextDecoder();
    let text = "";
    for await (const part of reply.body ?? []) {
        response.write(part);
        text += decoder.decode(part, { stream: true });
    }
    response.end();
    if (request.method !== "POST") return;
    const answer = readAnswer(text);
    spent += answer.dollars ?? 0;
    const note = {
        started,
        seconds: (Date.now() - started) / 1000,
        status: reply.status,
        ...answer,
        level: answer.level ?? asked,
    };
    fs.appendFileSync(notes, JSON.stringify(note) + "\n");
});
server.listen(0, "127.0.0.1", () => console.log(server.address().port));
