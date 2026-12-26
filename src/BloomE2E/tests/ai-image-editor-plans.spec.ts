// The AI Image Editor can make images with a ChatGPT or Google plan that the person already has.
// Bloom does that by running the companies' own programs on the computer (AiImagePlansApi.cs). Here
// the stand-ins of src/BloomTests/AiImagePlans/stand-ins play those programs, so nothing reaches the
// companies, and nobody's plan is used. Everything between the buttons and the programs is real.
//
// Not checked: the companies' real programs, and the web page and the window that they sign in with.

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test as base } from "../fixtures/bloomTest";
import {
    aiImagePlanCard,
    aiImageResultPanel,
    closeAiImageEditorSettings,
    closeAiImageEditorWithX,
    commitAiImageEditor,
    launchAiImageEditorWithoutOpenRouterKey,
    openAiImageEditorFromPicture,
    openAiImageEditorSettings,
    openSettingsFromAiImageEditorWelcome,
    selectAiImageTool,
    showAllAiImageTools,
    typeAiImagePrompt,
} from "../helpers/aiImageEditor";
import {
    editablePageFrame,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kProSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const HERE = Path.dirname(fileURLToPath(import.meta.url));
const BIRD = Path.resolve(HERE, "../fixtures/images/bird.png");
const STAND_INS = Path.resolve(HERE, "../../BloomTests/AiImagePlans/stand-ins");
const CUSTOM_EDIT = "custom";
const STAND_INS_FILE = "stand-ins.json";

/** The folder that plays the person's computer for the stand-ins; each of them says what it reads. */
class Computer {
    public readonly folder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "plan-stand-ins-"),
    );

    public put(name: string, content = ""): void {
        fs.writeFileSync(Path.join(this.folder, name), content);
    }

    /** What the stand-ins wrote into one of their files, one object for each line. */
    public read<T>(name: string): T[] {
        const file = Path.join(this.folder, name);
        if (!fs.existsSync(file)) return [];
        return fs
            .readFileSync(file, "utf8")
            .split("\n")
            .slice(0, -1)
            .map((line) => JSON.parse(line) as T);
    }

    /** Tell Bloom how to start the stand-ins (PlanProviders.kStandInsVariable). */
    public install(): void {
        const run = (script: string) => [
            process.execPath,
            Path.join(STAND_INS, script),
            this.folder,
        ];
        this.put(
            STAND_INS_FILE,
            JSON.stringify({
                codex: run("codex.mjs"),
                agy: run("agy.mjs"),
                installer: run("installer.mjs"),
                agyData: Path.join(this.folder, "antigravity-cli"),
            }),
        );
    }
}

const test = base.extend<object, { computer: Computer }>({
    computer: [
        // eslint-disable-next-line no-empty-pattern
        async ({}, use) => {
            const computer = new Computer();
            computer.install();
            await use(computer);
            fs.rmSync(computer.folder, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 200,
            });
        },
        { scope: "worker" },
    ],
    bloomEnvironment: [
        async ({ computer }, use) =>
            use({
                BLOOM_E2E_AI_IMAGE_PLAN_STAND_INS: Path.join(
                    computer.folder,
                    STAND_INS_FILE,
                ),
            }),
        { scope: "worker" },
    ],
});

test.use({
    collectionSpec: {
        name: "ai-image-editor-plans",
        languages: ["en"],
        subscriptionCode: kProSubscriptionCode,
    },
});

/** The file name of the picture on the page being edited, without any query. */
async function pictureFileName(page: Page): Promise<string> {
    const src =
        (await editablePageFrame(page)
            .locator(".bloom-imageContainer img")
            .first()
            .getAttribute("src")) ?? "";
    return decodeURIComponent(src.split("?")[0].split("/").pop() ?? "");
}

/** Open the AI Image Editor on the picture of a new book. */
async function openOnNewBook(page: Page, title: string): Promise<void> {
    await launchAiImageEditorWithoutOpenRouterKey(page);
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", title);
    await chooseImageFile(page, BIRD);
    await openAiImageEditorFromPicture(page);
}

/** Press Go in the Custom Edit tool with these instructions. */
async function runCustomEdit(page: Page, prompt: string): Promise<void> {
    await showAllAiImageTools(page);
    const go = await selectAiImageTool(page, CUSTOM_EDIT);
    await typeAiImagePrompt(page, prompt);
    await expect(go).toBeEnabled({ timeout: slowed(30000) });
    await go.click();
}

test.afterEach(async ({ page }) => {
    // The next test starts on whatever tab this one leaves showing.
    await switchTab(page, "collection");
});

test("a person signs in to their Google plan, and the image that it makes goes into the book", async ({
    page,
    computer,
    step,
}) => {
    test.setTimeout(slowed(600000));
    await openOnNewBook(page, "Google plan");
    await openSettingsFromAiImageEditorWelcome(page);
    const before = await pictureFileName(page);
    const card = aiImagePlanCard(page, "google");
    const instructions = 'Make it "blue" & 50% bigger\né';

    await step("Sign in", async () => {
        await expect(card).toHaveAttribute("data-state", "signed-out", {
            timeout: slowed(30000),
        });
        await card.getByTestId("plan-google-sign-in").click();
        await expect(card).toHaveAttribute("data-state", "ready", {
            timeout: slowed(30000),
        });
        // Signing in was the person's own doing, so the plan is chosen now.
        await expect(card.getByRole("radio")).toBeChecked();
        await closeAiImageEditorSettings(page);
    });

    await step("Make an image, and put it into the book", async () => {
        await runCustomEdit(page, instructions);
        await expect(
            aiImageResultPanel(page).locator("img").first(),
            "The image from the stand-in for Google's program never showed.",
        ).toBeVisible({ timeout: slowed(60000) });
        await commitAiImageEditor(page, "Use this Image");
        await expect
            .poll(() => pictureFileName(page), {
                timeout: slowed(60000),
                message: "The page still shows the picture from before.",
            })
            .not.toBe(before);
    });

    const calls = computer.read<{
        prompt: string;
        imagePaths: string[];
        imagesMade: number;
    }>("agy-calls.jsonl");
    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toContain(instructions);
    expect(calls[0].imagePaths).toHaveLength(1);
    expect(calls[0].imagesMade).toBe(1);
});

test("closing the AI Image Editor stops the image that a ChatGPT plan is making", async ({
    page,
    computer,
    step,
}) => {
    test.setTimeout(slowed(600000));
    computer.put("codex-plan", "plus");
    computer.put("codex-behavior.json", '{"image":"never"}');
    await openOnNewBook(page, "ChatGPT plan");
    await openAiImageEditorSettings(page);
    const card = aiImagePlanCard(page, "chatgpt");
    const isRunning = (pid: number) => {
        try {
            return process.kill(pid, 0);
        } catch {
            return false;
        }
    };

    await step("Choose the plan, and ask it for an image", async () => {
        await expect(card).toHaveAttribute("data-state", "ready", {
            timeout: slowed(30000),
        });
        await card.getByRole("radio").check();
        await closeAiImageEditorSettings(page);
        await runCustomEdit(page, "make it blue");
        await expect
            .poll(() => computer.read("codex-calls.jsonl").length, {
                timeout: slowed(60000),
                message: "The stand-in for Codex was never asked for an image.",
            })
            .toBe(1);
    });

    const { pid } = computer
        .read<{ program: string; pid: number }>("starts.jsonl")
        .filter(({ program }) => program === "codex")
        .at(-1)!;
    expect(isRunning(pid), "setup: the program should be at work").toBe(true);
    await closeAiImageEditorWithX(page);
    await expect
        .poll(() => isRunning(pid), {
            timeout: slowed(30000),
            message: "The program goes on, and would use up the plan.",
        })
        .toBe(false);
});
