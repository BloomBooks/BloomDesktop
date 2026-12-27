// A stand-in for the person's own AI program, for tests of Bloom's Assistant. No real AI runs, so a
// test costs nothing.
//
// Bloom starts the AI program of its Assistant by itself. When BLOOM_E2E_AI_PROGRAMS names a folder, a Bloom
// under --e2e takes only a program from there (AiProgram.FindExe), never one that is installed. There we
// put a claude.exe of our own. It does nothing but pass on what Bloom writes to it, through a pipe, to the
// StandInAi in the test's process, and what the StandInAi answers back to Bloom. So the test itself is the
// AI: it reads what Bloom asked, says something, changes books, and ends its turn, whenever it wants to.
// The lines are those of Claude Code that Bloom reads (ClaudeAssistant.cs).

import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as net from "node:net";
import * as Path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import type { IBloomApp } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { lockBook } from "./externalProgram";

const kSnapshotTool = fileURLToPath(
    new URL(
        "../../../assistant-skills/tools/snapshot/snapshot.mjs",
        import.meta.url,
    ),
);

// The source of claude.exe. Its first line to us says who it is: its arguments and its conversation's name.
const kProgram = `
using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;

static class StandIn
{
    static int Main(string[] args)
    {
        var pipe = new NamedPipeClientStream(".", Environment.GetEnvironmentVariable("BLOOM_E2E_AI_PIPE"),
            PipeDirection.InOut, PipeOptions.Asynchronous);
        pipe.Connect(30000);
        var about = string.Join("\\u001f", args) + "\\u001e" + Environment.GetEnvironmentVariable("BLOOM_ASSISTANT_CHAT") + "\\n";
        var bytes = new UTF8Encoding(false).GetBytes(about);
        pipe.Write(bytes, 0, bytes.Length);
        pipe.Flush();
        if (Array.IndexOf(args, "stream-json") >= 0)
        {
            var input = new Thread(() =>
            {
                Copy(Console.OpenStandardInput(), pipe);
                // Bloom is gone.
                Environment.Exit(0);
            });
            input.IsBackground = true;
            input.Start();
        }
        Copy(pipe, Console.OpenStandardOutput());
        return 0;
    }

    static void Copy(Stream from, Stream to)
    {
        var buffer = new byte[65536];
        int count;
        while ((count = from.Read(buffer, 0, buffer.Length)) > 0)
        {
            to.Write(buffer, 0, count);
            to.Flush();
        }
    }
}
`;

/** A claude.exe that Bloom started for a conversation. */
interface IProgram {
    arguments: string[];
    /** What Bloom calls the conversation (BookLock.ChatId). */
    chat: string;
    socket: net.Socket;
    hasEnded: boolean;
}

/** One line that Bloom writes to Claude Code. */
interface ILineFromBloom {
    type: string;
    request_id?: string;
    request?: { subtype: string };
    message?: { content: { type: string; text?: string }[] };
}

export class StandInAi {
    /** Every claude.exe that Bloom has started for a conversation, the latest last. */
    public readonly programs: IProgram[] = [];
    /** How many times Bloom has asked the program who is signed in. */
    public timesAskedForAccount = 0;
    /** The text of each request that Bloom has sent and waitForRequest has not returned yet. */
    public readonly requests: string[] = [];
    /** How many times Bloom has told the AI to stop. */
    public timesStopped = 0;

    private readonly folder: string;
    private readonly pipeName = `bloom-e2e-ai-${randomUUID()}`;
    private readonly sessionId = randomUUID();

    /** @param folder a folder for this AI's files, which is not there yet */
    public constructor(folder: string) {
        this.folder = folder;
        for (const name of ["programs", "account"])
            fs.mkdirSync(Path.join(folder, name), { recursive: true });
        const source = Path.join(folder, "standIn.cs");
        fs.writeFileSync(source, kProgram);
        // The compiler that is a part of Windows. Bloom starts only a real .exe.
        execFileSync(
            Path.join(
                process.env.SystemRoot!,
                "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
            ),
            [
                "/nologo",
                `/out:${Path.join(folder, "programs", "claude.exe")}`,
                source,
            ],
        );
        net.createServer((socket) => this.connect(socket))
            .listen(`\\\\.\\pipe\\${this.pipeName}`)
            .unref();
    }

    /** What the Bloom that is to use this AI needs in its environment. */
    public get environment(): Record<string, string> {
        return {
            BLOOM_E2E_AI_PROGRAMS: Path.join(this.folder, "programs"),
            BLOOM_E2E_AI_PIPE: this.pipeName,
            CLAUDE_CONFIG_DIR: Path.join(this.folder, "account"),
            BLOOM_ASSISTANT_SNAPSHOTS: this.snapshotsFolder,
        };
    }

    // Not among the developer's own.
    private get snapshotsFolder(): string {
        return Path.join(this.folder, "snapshots");
    }

    /** The program that has the conversation now. */
    public get program(): IProgram {
        const program = this.programs.at(-1);
        if (!program) throw new Error("Bloom has not started the AI program");
        return program;
    }

    private connect(socket: net.Socket): void {
        let program: IProgram | undefined;
        // Bloom ended the program.
        socket.on("error", () => undefined);
        socket.on("close", () => {
            if (program) program.hasEnded = true;
        });
        createInterface({ input: socket }).on("line", (line) => {
            if (program) {
                this.handle(JSON.parse(line) as ILineFromBloom);
                return;
            }
            const [args, chat] = line.split("\x1e");
            if (args.startsWith("auth\x1fstatus")) {
                this.timesAskedForAccount++;
                socket.end(
                    JSON.stringify({
                        email: "stand-in@example.com",
                        subscriptionType: "max",
                    }),
                );
                return;
            }
            program = {
                arguments: args.split("\x1f"),
                chat,
                socket,
                hasEnded: false,
            };
            this.programs.push(program);
        });
    }

    private handle(line: ILineFromBloom): void {
        if (line.type === "user") {
            this.requests.push(
                line
                    .message!.content.filter((c) => c.type === "text")
                    .map((c) => c.text)
                    .join("\n"),
            );
            return;
        }
        if (line.type !== "control_request") return;
        const answers: Record<string, unknown> = {
            initialize: {
                account: { subscriptionType: "max" },
                models: [
                    {
                        value: "opus",
                        resolvedModel: "claude-opus-5-6",
                        displayName: "Opus",
                        description: "A stand-in",
                        supportedEffortLevels: ["low", "medium", "high"],
                    },
                ],
            },
            get_usage: { rate_limits: null },
        };
        const subtype = line.request!.subtype;
        if (subtype === "interrupt") this.timesStopped++;
        this.write({
            type: "control_response",
            response: {
                subtype: "success",
                request_id: line.request_id,
                response: answers[subtype] ?? {},
            },
        });
    }

    private write(line: Record<string, unknown>): void {
        this.program.socket.write(
            JSON.stringify({ ...line, session_id: this.sessionId }) + "\n",
        );
    }

    /** Wait until Bloom sends a request, and return its text: Bloom's own words, and what the person typed. */
    public async waitForRequest(): Promise<string> {
        await expect
            .poll(() => this.requests.length, {
                message: "Bloom sent the AI no request",
            })
            .toBeGreaterThan(0);
        return this.requests.shift()!;
    }

    /** Say something to the person. */
    public say(text: string): void {
        // Claude Code keeps the conversation in a file, and Bloom goes on with one only when it is there.
        const conversations = Path.join(
            this.folder,
            "account",
            "projects",
            "books",
        );
        fs.mkdirSync(conversations, { recursive: true });
        fs.writeFileSync(
            Path.join(conversations, `${this.sessionId}.jsonl`),
            "{}\n",
        );
        this.write({
            type: "assistant",
            message: { content: [{ type: "text", text }] },
        });
    }

    /** End the work on the person's request. */
    public endTurn(): void {
        this.write({ type: "result", subtype: "success", is_error: false });
    }

    /** Lock a book, as assistant-skills tells an AI to do before it changes one. Returns the folder that it has then. */
    public async lock(page: Page, bookFolder: string): Promise<string> {
        return lockBook(page, bookFolder, this.program.chat);
    }

    /** Record the state of the collection before a job ("take") or after it ("done"), as assistant-skills tells an AI to do. */
    public async recordSnapshot(
        when: "take" | "done",
        collectionDir: string,
    ): Promise<void> {
        await promisify(execFile)(
            process.execPath,
            [kSnapshotTool, when, collectionDir, "the job"],
            {
                env: {
                    ...process.env,
                    BLOOM_ASSISTANT_SNAPSHOTS: this.snapshotsFolder,
                    BLOOM_ASSISTANT_CHAT: this.program.chat,
                },
                timeout: slowed(60000),
            },
        );
    }
}

/**
 * Start Bloom again with a stand-in in the place of the person's AI programs, and with these experimental features.
 * What the stand-in keeps goes into the run's temp folder, which is deleted with it.
 * @param environment what this Bloom needs in its environment besides what the stand-in needs
 */
export async function restartWithStandInAi(
    bloomApp: IBloomApp,
    experimentalFeatures: string[],
    environment: Record<string, string> = {},
): Promise<StandInAi> {
    const ai = new StandInAi(
        Path.join(Path.dirname(bloomApp.userSettingsDir), `ai-${randomUUID()}`),
    );
    await bloomApp.restart(undefined, {
        experimentalFeatures,
        environment: { ...ai.environment, ...environment },
    });
    return ai;
}
