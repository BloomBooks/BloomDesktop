using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using SIL.IO;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// Makes images with the person's ChatGPT plan, through OpenAI's Codex program.
    ///
    /// Codex has no request that runs its image tool directly: a text model must call image_gen.imagegen. The instructions
    /// below tell that model to pass our prompt on unchanged. The turn is interrupted as soon as the image is there,
    /// because otherwise the finished image goes back to the text model just so that it can say "done".
    ///
    /// Codex reads its own sign-in, from the folder that CODEX_HOME names if there is one. Bloom never touches it.
    /// </summary>
    internal sealed class CodexProvider : IPlanProvider
    {
        private const string kExeName = "codex.exe";
        private const string kFolderVariable = "CODEX_HOME";

        // Codex's image tool takes no more input images.
        private const int kMostInputImages = 5;

        // The text model that calls the image tool: a quick one, since it only passes the prompt on.
        private const string kPreferredTextModel = "gpt-6-luna";

        private const string kBaseInstructions =
            "You pass image requests to the image_gen.imagegen tool. Call it exactly once per request, "
            + "then stop. Never inspect files and never retry. Write a message only if the tool reports an "
            + "error: then reply with the text of that error and nothing else.";

        private readonly PlanPrograms _programs = new PlanPrograms();
        private readonly Func<PlanProgram> _find;

        // Tests replace these.
        internal TimeSpan TimeToCheck = TimeSpan.FromSeconds(30);
        internal TimeSpan TimeToReadUsage = TimeSpan.FromSeconds(10);

        /// <param name="find">finds the program, or null if it is not installed</param>
        public CodexProvider(Func<PlanProgram> find)
        {
            _find = find;
        }

        /// <inheritdoc />
        public string Id => PlanId.ChatGpt;

        /// <inheritdoc />
        public bool CanInstall => false;

        /// <summary>
        /// Find Codex where OpenAI's installer, npm or winget puts it, or on the PATH.
        /// </summary>
        public static PlanProgram Find() =>
            PlanProgram.FindFirst(GetPlaces()) ?? FindOnPath(PlanProgram.GetFoldersOnPath());

        private static IEnumerable<string> GetPlaces()
        {
            var localAppData = Environment.GetFolderPath(
                Environment.SpecialFolder.LocalApplicationData
            );
            yield return Path.Combine(localAppData, "Programs", "OpenAI", "Codex", "bin", kExeName);
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            foreach (
                var path in FindInNpmPackage(
                    Path.Combine(appData, "npm", "node_modules", "@openai", "codex")
                )
            )
                yield return path;
            yield return Path.Combine(localAppData, "Microsoft", "WinGet", "Links", kExeName);
        }

        // What the .cmd file that npm makes says of the script that it runs with Node.
        private static readonly Regex kScriptInCmd = new Regex(
            @"%~?dp0%?\\([^""%\r\n]+?codex\.js)",
            RegexOptions.IgnoreCase
        );

        /// <summary>
        /// Find the program in these folders, or the one that a .cmd file of npm there runs. That file itself would need a
        /// shell.
        /// </summary>
        internal static PlanProgram FindOnPath(IEnumerable<string> folders)
        {
            folders = folders.ToList();
            foreach (var folder in folders)
            {
                var exe = Path.Combine(folder, kExeName);
                if (RobustFile.Exists(exe))
                    return new PlanProgram(exe);
                var cmd = Path.Combine(folder, "codex.cmd");
                if (!RobustFile.Exists(cmd))
                    continue;
                var match = kScriptInCmd.Match(RobustFile.ReadAllText(cmd));
                if (!match.Success)
                    continue;
                var script = Path.GetFullPath(Path.Combine(folder, match.Groups[1].Value));
                if (!RobustFile.Exists(script))
                    continue;
                // The script only starts the .exe of the package, which needs no Node.
                var package = Path.GetDirectoryName(Path.GetDirectoryName(script));
                var program = PlanProgram.FindFirst(FindInNpmPackage(package));
                if (program != null)
                    return program;
                // npm can also have put the part with the .exe somewhere else, which the script knows. As the .cmd file does,
                // take the Node beside it first.
                var node = PlanProgram.FindFirst(
                    folders.Prepend(folder).Select(f => Path.Combine(f, "node.exe"))
                );
                if (node != null)
                    return new PlanProgram(node.Path, script);
            }
            return null;
        }

        /// <summary>
        /// Find the program in the npm package, which keeps it in a folder that is named for the kind of processor.
        /// </summary>
        internal static IEnumerable<string> FindInNpmPackage(string packageFolder) =>
            Directory.Exists(packageFolder)
                ? Directory.EnumerateFiles(packageFolder, kExeName, SearchOption.AllDirectories)
                : Enumerable.Empty<string>();

        private Task<CodexServer> StartServer(string folder, CancellationToken cancel)
        {
            var codex =
                _find()
                ?? throw new PlanException(PlanErrorCode.NotInstalled, "Codex is not installed.");
            return CodexServer.Start(_programs, codex, folder, cancel);
        }

        // The folder that somebody set for Codex's sign-in and settings, or null.
        private static string AccountFolder => Environment.GetEnvironmentVariable(kFolderVariable);

        /// <inheritdoc />
        public async Task<PlanStatus> Check()
        {
            if (_find() == null)
                return new PlanStatus { state = PlanState.NotInstalled };
            // Codex refuses to start when this names a folder that is not there.
            if (!string.IsNullOrEmpty(AccountFolder) && !Directory.Exists(AccountFolder))
                return new PlanStatus { state = PlanState.SignedOut };
            using var timeUp = new CancellationTokenSource(TimeToCheck);
            await using var codex = await StartServer(null, timeUp.Token);
            var account = await ReadAccount(codex);
            if (!IsChatGpt(account))
                return new PlanStatus { state = PlanState.SignedOut };
            var described = DescribeAccount(account);
            var problem = FindPlanProblem(account);
            if (problem != null)
                return new PlanStatus
                {
                    state = PlanState.Error,
                    account = described,
                    error = problem.Failure,
                };
            var usage = new List<PlanLimit>();
            try
            {
                usage = await ReadUsage(codex);
            }
            catch (OperationCanceledException)
            {
                // The time for the whole check is up. We know already that the plan can be used.
            }
            return new PlanStatus
            {
                state = PlanState.Ready,
                account = described,
                usage = usage,
            };
        }

        private static async Task<JObject> ReadAccount(CodexServer codex)
        {
            var answer = await codex.Request(
                "account/read",
                new JObject { ["refreshToken"] = false }
            );
            return answer["account"] as JObject;
        }

        private static bool IsChatGpt(JObject account) => (string)account?["type"] == "chatgpt";

        /// <summary>Say why this account cannot make images, or return null when it can.</summary>
        private static PlanException FindPlanProblem(JObject account)
        {
            // It could also be signed in with an API key, which costs money for each image.
            if (!IsChatGpt(account))
                return new PlanException(
                    PlanErrorCode.NotSignedIn,
                    "Codex is not signed in with ChatGPT."
                );
            if ((string)account["planType"] == "free")
                return new PlanException(
                    PlanErrorCode.NotIncludedInPlan,
                    "The ChatGPT Free plan does not include making images in Codex."
                );
            return null;
        }

        /// <summary>What to show of the account. Codex names the plans like "plus" and "edu_pro".</summary>
        private static PlanAccount DescribeAccount(JObject account)
        {
            var plan = (string)account["planType"];
            return new PlanAccount
            {
                email = (string)account["email"],
                plan =
                    string.IsNullOrEmpty(plan) || plan == "unknown"
                        ? null
                        : char.ToUpperInvariant(plan[0]) + plan.Substring(1).Replace('_', ' '),
                workspaceName = (string)account["workspaceName"],
            };
        }

        /// <summary>
        /// Read how much of the plan's limits is used. The plan works without this, so when Codex fails to say, or takes too
        /// long, this only leaves it out. It still throws when the work is cancelled.
        /// </summary>
        private async Task<List<PlanLimit>> ReadUsage(CodexServer codex)
        {
            JObject answer;
            try
            {
                answer = await codex.Request("account/rateLimits/read").WaitAsync(TimeToReadUsage);
            }
            catch (Exception e) when (e is PlanException or TimeoutException)
            {
                return new List<PlanLimit>();
            }
            return new[] { "primary", "secondary" }
                .Select(name => answer.SelectToken("rateLimits." + name) as JObject)
                .Where(limit => limit != null)
                .Select(limit => new PlanLimit
                {
                    usedPercent = (double)limit["usedPercent"],
                    periodMinutes = (int?)limit["windowDurationMins"],
                    resetsAt = 1000 * (long?)limit["resetsAt"],
                })
                .ToList();
        }

        /// <inheritdoc />
        public Task Install(IPlanProgress progress, CancellationToken cancel) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public async Task SignIn(IPlanProgress progress, CancellationToken cancel)
        {
            // Codex makes its usual folder by itself, but not one that the variable names.
            if (!string.IsNullOrEmpty(AccountFolder))
                Directory.CreateDirectory(AccountFolder);
            await using var codex = await StartServer(null, cancel);
            var completed = new TaskCompletionSource<JObject>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            codex.OnNotification = (method, parameters) =>
            {
                if (method == "account/login/completed")
                    completed.TrySetResult(parameters);
            };
            var login = await codex.Request(
                "account/login/start",
                new JObject { ["type"] = "chatgpt" }
            );
            var url = (string)login["authUrl"];
            if (!IsOpenAiAddress(url))
                throw new PlanException(
                    PlanErrorCode.Failed,
                    "Codex gave an unexpected sign-in address."
                );
            progress.SetSignInUrl(url);
            var result = await codex.OrFailure(completed.Task);
            if ((bool?)result["success"] != true)
                throw new PlanException(
                    PlanErrorCode.Failed,
                    "The sign-in did not succeed.",
                    (string)result["error"]
                );
        }

        /// <summary>Whether this is a page that the person can be sent to for signing in.</summary>
        internal static bool IsOpenAiAddress(string url) =>
            Uri.TryCreate(url, UriKind.Absolute, out var uri)
            && uri.Scheme == Uri.UriSchemeHttps
            && new[] { "openai.com", "chatgpt.com" }.Any(site =>
                uri.Host == site || uri.Host.EndsWith("." + site, StringComparison.Ordinal)
            );

        /// <inheritdoc />
        public async Task<byte[]> MakeImage(PlanImageJob job, CancellationToken cancel)
        {
            // job.AspectRatio has no use here: Codex's tool takes none, and the prompt says the shape in words already.
            if (job.Images.Count > kMostInputImages)
                throw new PlanException(
                    PlanErrorCode.BadInput,
                    $"Codex accepts at most {kMostInputImages} input images."
                );
            var folder = PlanFolder.Make("bloom-codex-");
            CodexServer codex = null;
            // It works in the folder, which Windows deletes only when the program is gone.
            async Task CleanUp()
            {
                if (codex != null)
                    await codex.DisposeAsync();
                PlanFolder.Delete(folder);
            }
            byte[] bytes;
            try
            {
                var imagePaths = PlanImage.WriteAll(job.Images, folder);
                codex = await StartServer(folder, cancel);
                // The person can have signed in to another account since we last looked.
                var problem = FindPlanProblem(await ReadAccount(codex));
                if (problem != null)
                    throw problem;
                var outcome = await RunTurn(
                    codex,
                    await StartThread(codex, folder, imagePaths),
                    job.Prompt
                );
                if (outcome.Image == null)
                    throw await ExplainMissingImage(codex, outcome);
                bytes = TakeImage(outcome.Image);
            }
            catch
            {
                await CleanUp();
                throw;
            }
            // Nobody waits for this, because Codex can take seconds to end.
            _ = Task.Run(CleanUp);
            return bytes;
        }

        private static async Task<string> StartThread(
            CodexServer codex,
            string folder,
            string[] imagePaths
        )
        {
            var parameters = new JObject
            {
                ["cwd"] = folder,
                ["ephemeral"] = true,
                ["sandbox"] = "read-only",
                ["approvalPolicy"] = "never",
                ["baseInstructions"] = kBaseInstructions,
                ["developerInstructions"] = GetInstructions(imagePaths),
                ["config"] = new JObject
                {
                    ["model_reasoning_effort"] = "low",
                    ["web_search"] = "disabled",
                },
            };
            // Without a name, Codex uses its default model.
            if (await HasPreferredTextModel(codex))
                parameters["model"] = kPreferredTextModel;
            var answer = await codex.Request("thread/start", parameters);
            return (string)answer.SelectToken("thread.id");
        }

        private static async Task<bool> HasPreferredTextModel(CodexServer codex)
        {
            try
            {
                var models = await codex.Request("model/list");
                return models
                    .SelectTokens("data[*].id")
                    .Any(id => (string)id == kPreferredTextModel);
            }
            catch (PlanException)
            {
                return false;
            }
        }

        private static string GetInstructions(string[] imagePaths) =>
            string.Join(
                "\n",
                "The user's message is the finished image prompt. Pass the whole message as the tool's "
                    + "`prompt` argument, character for character: do not rewrite, extend, shorten or translate it.",
                "Set transparent_background to true if the message asks for a transparent background, and "
                    + "to false if it does not.",
                imagePaths.Any()
                    ? "Set referenced_image_paths to exactly this JSON array, in this order: "
                        + PlanJson.Write(imagePaths)
                    : "Omit referenced_image_paths and num_last_images_to_include."
            );

        private class TurnOutcome
        {
            public JObject Image;
            public JObject FailedImage;
            public JObject Error;
            public string AgentText;
        }

        /// <summary>Send the prompt, and wait for the image or for the end of the turn.</summary>
        private static async Task<TurnOutcome> RunTurn(
            CodexServer codex,
            string threadId,
            string prompt
        )
        {
            var outcome = new TurnOutcome();
            var finished = new TaskCompletionSource<bool>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            codex.OnNotification = (method, parameters) =>
            {
                if ((string)parameters["threadId"] != threadId)
                    return;
                var item = method == "item/completed" ? parameters["item"] as JObject : null;
                var itemType = (string)item?["type"];
                if (itemType == "imageGeneration" && (string)item["status"] != "completed")
                    outcome.FailedImage = item;
                else if (itemType == "imageGeneration" && outcome.Image == null)
                {
                    outcome.Image = item;
                    Interrupt(codex, threadId, (string)parameters["turnId"]);
                }
                else if (itemType == "agentMessage")
                    outcome.AgentText = (string)item["text"];
                else if (method == "error" && (bool?)parameters["willRetry"] != true)
                    outcome.Error = parameters["error"] as JObject;
                else if (method == "turn/completed")
                {
                    outcome.Error =
                        parameters.SelectToken("turn.error") as JObject ?? outcome.Error;
                    finished.TrySetResult(true);
                }
            };
            await codex.Request(
                "turn/start",
                new JObject
                {
                    ["threadId"] = threadId,
                    ["input"] = new JArray(
                        new JObject
                        {
                            ["type"] = "text",
                            ["text"] = prompt,
                            ["text_elements"] = new JArray(),
                        }
                    ),
                }
            );
            await codex.OrFailure(finished.Task);
            return outcome;
        }

        private static async void Interrupt(CodexServer codex, string threadId, string turnId)
        {
            try
            {
                await codex.Request(
                    "turn/interrupt",
                    new JObject { ["threadId"] = threadId, ["turnId"] = turnId }
                );
            }
            catch (Exception e) when (e is PlanException or OperationCanceledException)
            {
                // Then the turn goes on to its end, or whoever waits for that gets the same exception.
            }
        }

        /// <summary>
        /// Make the exception for a turn that ended without an image, from what Codex said about it.
        /// </summary>
        private async Task<PlanException> ExplainMissingImage(
            CodexServer codex,
            TurnOutcome outcome
        )
        {
            var imageFailure = outcome.FailedImage?["failure"] as JObject;
            var details = string.Join(
                "\n",
                new[]
                {
                    (string)outcome.Error?["message"],
                    outcome.AgentText,
                    imageFailure == null ? null : PlanJson.Write(imageFailure),
                }.Where(text => !string.IsNullOrEmpty(text))
            );
            if ((string)imageFailure?["type"] == "usageLimitExceeded")
                return LimitReached(1000 * (long?)imageFailure["resetsAt"], details);
            // This is an object for some kinds of error.
            var errorInfo = outcome.Error?["codexErrorInfo"] is JValue info ? (string)info : null;
            if (errorInfo == "usageLimitExceeded")
            {
                var full = (await ReadUsage(codex)).Where(limit => limit.usedPercent >= 100);
                return LimitReached(full.Max(limit => limit.resetsAt), details);
            }
            if (errorInfo == "unauthorized")
                return new PlanException(
                    PlanErrorCode.NotSignedIn,
                    "The ChatGPT sign-in is no longer valid.",
                    details
                );
            return new PlanException(
                PlanErrorCode.NoImage,
                "Codex made no image.",
                details == "" ? "Codex gave no reason." : details
            );
        }

        private static PlanException LimitReached(long? resetsAt, string details) =>
            new PlanException(
                PlanErrorCode.LimitReached,
                "The ChatGPT plan's limit has been reached.",
                details,
                resetsAt
            );

        /// <summary>Get the image's bytes, and remove the copy that Codex keeps in its own folder.</summary>
        private static byte[] TakeImage(JObject image)
        {
            var path = (string)image["savedPath"];
            if (string.IsNullOrEmpty(path))
            {
                var base64 = (string)image["result"];
                if (string.IsNullOrEmpty(base64))
                    throw new PlanException(
                        PlanErrorCode.NoImage,
                        "Codex reported an image but gave no file for it."
                    );
                return Convert.FromBase64String(base64);
            }
            var bytes = RobustFile.ReadAllBytes(path);
            try
            {
                RobustFile.Delete(path);
                var folder = Path.GetDirectoryName(path);
                if (!Directory.EnumerateFileSystemEntries(folder).Any())
                    RobustIO.DeleteDirectory(folder);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // Codex has a copy more, which does no harm.
            }
            return bytes;
        }

        /// <inheritdoc />
        public void Dispose() => _programs.Dispose();
    }
}
