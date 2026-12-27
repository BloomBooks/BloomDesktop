// What is different when the app that runs us shuts us in (a "sandbox"), as Codex and Gemini do. We then cannot see
// which other programs are running, a browser that we start sometimes hangs, and we may not write where the
// snapshots are. The Bloom whose Assistant started that app gives us its address, so that it can run such a tool for us.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { ToolError } from "./command.mjs";

// Windows gives a command of Codex a LOCALAPPDATA of its own, inside the real one, that is gone afterwards.
const kOwnLocalAppData = /[\\/]Packages[\\/][^\\/]+[\\/]AC[\\/]?$/i;

/** Whether Windows has shut this program in. */
export const isShutInByWindows = () => kOwnLocalAppData.test(process.env.LOCALAPPDATA ?? "");

/** The folder in which this person's programs are installed and keep their data. */
export const localAppData = () => process.env.LOCALAPPDATA?.replace(kOwnLocalAppData, "");

/** What the AI can do about it when no Bloom gave us its address. */
export const kAskToBeLetOut =
    "The app that runs you shuts its commands in. Ask for permission to run this command outside of that (its sandbox), and run it again.";

const kTools = fileURLToPath(new URL("..", import.meta.url));

/**
 * Has Bloom run the tool that was started, with the same arguments, if Bloom said that it does so (see
 * AssistantToolJobs.cs). Prints what the tool prints, and returns its exit code. Returns undefined when we are
 * to do the work here.
 */
export async function runThroughBloom(importMetaUrl) {
    const bloom = process.env.BLOOM_ASSISTANT_BLOOM;
    if (!bloom) return undefined;
    const ask = async (endpoint, body) => {
        let response;
        try {
            response = await fetch(`${bloom}/bloom/api/external/${endpoint}`, {
                method: body ? "POST" : "GET",
                headers: { "Content-Type": "application/json" },
                body: body && JSON.stringify(body),
                signal: AbortSignal.timeout(20000),
            });
        } catch {
            throw new ToolError(
                "The Bloom that you work for does not answer, so it is not known whether it has a book open. Change no books. Ask the person to look at Bloom: it may be closed, or show a message that somebody must close.",
            );
        }
        if (!response.ok) throw new ToolError(await response.text());
        return response.json();
    };
    const { jobId } = await ask("assistant-tool", {
        chat: process.env.BLOOM_ASSISTANT_CHAT,
        tool: path.relative(kTools, fileURLToPath(importMetaUrl)).replaceAll("\\", "/"),
        arguments: process.argv.slice(2),
        folder: process.cwd(),
    });
    for (;;) {
        const job = await ask(`assistant-tool-status?jobId=${jobId}`);
        if (job.isDone) {
            process.stdout.write(job.output);
            process.stderr.write(job.errors);
            return job.exitCode;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
}

/** The main function of a tool that needs a browser. Where we are shut in, it has Bloom run the tool. */
export const outsideSandbox =
    (importMetaUrl, main) =>
    async (...given) =>
        (await runThroughBloom(importMetaUrl)) ?? main(...given);
