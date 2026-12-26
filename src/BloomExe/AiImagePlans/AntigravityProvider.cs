using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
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
    /// Makes images with the person's Google plan, through Google's Antigravity program, "agy".
    ///
    /// Google's terms allow other programs to run agy as Google ships it. They do not allow them to use its sign-in, to
    /// change it or to pass it on. So Bloom does not come with it: when the person asks for that, Bloom runs Google's own
    /// installer, which downloads it. Bloom never reads agy's sign-in, and one call of MakeImage is one request to Google.
    /// There is no second try.
    ///
    /// Google documents the program at https://antigravity.google/docs/cli/headless.md and
    /// https://antigravity.google/docs/hooks.md.
    /// </summary>
    internal sealed class AntigravityProvider : IPlanProvider
    {
        private const string kExeName = "agy.exe";

        /// <summary>Google's documented way to install on Windows. Nothing is ever added to it.</summary>
        private const string kInstallCommand =
            "irm https://antigravity.google/cli/install.ps1 | iex";

        /// <summary>With one of these set, a run could be billed to a key instead of using the plan.</summary>
        internal static readonly string[] kApiKeyVariables = { "GEMINI_API_KEY", "GOOGLE_API_KEY" };

        // PowerShell 7 sets this for the programs that it starts. It makes Windows PowerShell load the wrong modules, so
        // that Google's installer has no Get-FileHash.
        private const string kModulePathVariable = "PSModulePath";

        // Tells the commands of the sign-in window where agy is.
        private const string kSignInProgramVariable = "BLOOM_AGY";

        // Windows refuses a command line of more than 32,767 characters, with this error.
        private const int kLongestPrompt = 28000;
        private const int kErrorCommandLineTooLong = 206;

        private static readonly TimeSpan kTimeToInstall = TimeSpan.FromMinutes(20);
        private static readonly TimeSpan kTimeToSignIn = TimeSpan.FromMinutes(10);
        private static readonly TimeSpan kTimeForShortCommand = TimeSpan.FromSeconds(30);
        private static readonly TimeSpan kTimeToMakeImage = TimeSpan.FromMinutes(6);

        // How long the quota is taken as read. Every "agy usage" makes Google work it out anew, and Google asks programs
        // not to repeat that unattended (https://github.com/google-antigravity/antigravity-cli/issues/2053). So we ask for it
        // only when somebody looks or an image was made, and not twice in this time.
        private static readonly TimeSpan kUsageStaysFresh = TimeSpan.FromMinutes(5);

        // Tools that an image request has no use for. generate_image is here so that the hook sees it.
        private static readonly string kHookedTools = string.Join(
            "|",
            OneImageHook.kImageTool,
            "run_command",
            "write_file",
            "edit_file",
            "search_web",
            "call_mcp_tool",
            "mcp_.*",
            "browser_.*",
            "schedule"
        );

        private readonly PlanPrograms _programs = new PlanPrograms();
        private readonly Func<PlanProgram> _find;
        private readonly PlanProgram _hook;

        // Stand-ins replace these.
        internal PlanProgram Installer = GoogleInstaller;
        internal Func<PlanProgram, ProcessStartInfo> GetSignInWindow = MakeSignInWindow;
        internal string DataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".gemini",
            "antigravity-cli"
        );
        internal TimeSpan TimeBetweenSignInChecks = TimeSpan.FromSeconds(3);

        private readonly object _lock = new object();
        private string _textModel;
        private List<PlanLimit> _lastUsage;
        private string _lastUsageEmail;
        private DateTime _lastUsageReadAt;

        // Counts the images, because a quota that began to be read before one ended tells nothing.
        private int _imagesEnded;

        /// <param name="find">finds the program, or null if it is not installed</param>
        /// <param name="hook">Runs OneImageHook. The folder comes as the last argument.</param>
        public AntigravityProvider(Func<PlanProgram> find, PlanProgram hook)
        {
            _find = find;
            _hook = hook;
        }

        /// <inheritdoc />
        public string Id => PlanId.Google;

        /// <inheritdoc />
        public bool CanInstall => true;

        /// <summary>
        /// Find agy. The folder that the installer uses comes first, because a Bloom that was running during the install
        /// does not see the PATH that the installer changed.
        /// </summary>
        public static PlanProgram Find() =>
            PlanProgram.FindFirst(
                PlanProgram
                    .GetPlacesOnPath(kExeName)
                    .Prepend(Path.Combine(LocalAppData, "agy", "bin", kExeName))
            );

        private static string LocalAppData =>
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

        private static PlanProgram GoogleInstaller =>
            new PlanProgram(
                Path.Combine(
                    Environment.SystemDirectory,
                    "WindowsPowerShell",
                    "v1.0",
                    "powershell.exe"
                ),
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                kInstallCommand
            );

        private PlanProgram GetProgram() =>
            _find()
            ?? throw new PlanException(PlanErrorCode.NotInstalled, "Antigravity is not installed.");

        private Task<PlanProgramResult> RunShortCommand(
            CancellationToken cancel,
            params string[] arguments
        ) =>
            _programs.Run(
                PlanPrograms.GetStartInfo(GetProgram(), arguments, kApiKeyVariables),
                kTimeForShortCommand,
                cancel
            );

        /// <inheritdoc />
        public async Task<PlanStatus> Check()
        {
            if (_find() == null)
                return new PlanStatus { state = PlanState.NotInstalled };
            var account = await ReadAccount(CancellationToken.None);
            if (account == null)
                return new PlanStatus { state = PlanState.SignedOut };
            return new PlanStatus
            {
                state = PlanState.Ready,
                account = account,
                usage = await ReadUsage(account.email),
            };
        }

        /// <summary>
        /// Get the account that is signed in, or null. The command is documented to exit with 0 when somebody is signed in,
        /// and with 1 when not. It prints the email, and nothing about the plan.
        /// </summary>
        private async Task<PlanAccount> ReadAccount(CancellationToken cancel)
        {
            var result = await RunShortCommand(cancel, "login", "--status");
            cancel.ThrowIfCancellationRequested();
            if (result.ExitCode == 0)
            {
                var email = Regex.Match(result.Output, @"Signed in as (\S+@[^\s()]+)");
                return new PlanAccount { email = email.Success ? email.Groups[1].Value : null };
            }
            if (result.ExitCode == 1)
                return null;
            throw new PlanException(
                result.TimedOut ? PlanErrorCode.Timeout : PlanErrorCode.Failed,
                "Antigravity did not say whether it is signed in.",
                PlanText.Beginning(
                    PlanText.Redact(
                        $"Exit code {result.ExitCode}.\n{result.Output}{result.Errors}"
                    ),
                    4000
                )
            );
        }

        /// <summary>
        /// Get the quota that is used. The plan works without this, so a failure only leaves it out.
        /// </summary>
        private async Task<List<PlanLimit>> ReadUsage(string email)
        {
            var now = DateTime.UtcNow;
            int imagesEndedBefore;
            lock (_lock)
            {
                var hasReset = _lastUsage?.Any(limit =>
                    limit.resetsAt <= new DateTimeOffset(now).ToUnixTimeMilliseconds()
                );
                if (
                    hasReset == false
                    && _lastUsageEmail == email
                    && now - _lastUsageReadAt < kUsageStaysFresh
                )
                    return _lastUsage;
                imagesEndedBefore = _imagesEnded;
            }
            var result = await RunShortCommand(CancellationToken.None, "usage", "--json");
            var usage = result.ExitCode == 0 ? ParseUsage(result.Output) : new List<PlanLimit>();
            lock (_lock)
            {
                if (_imagesEnded == imagesEndedBefore)
                {
                    _lastUsage = usage;
                    _lastUsageEmail = email;
                    _lastUsageReadAt = now;
                }
            }
            return usage;
        }

        /// <summary>
        /// Get the limits from the answer of "agy usage --json". They are for the Gemini models that pass the prompt on:
        /// Antigravity says nothing about its allowance of images. The limits of the other companies' models are left out,
        /// since they stop no image.
        /// </summary>
        internal static List<PlanLimit> ParseUsage(string output)
        {
            var groups = PlanJson.ParseOrNull(output)?.SelectToken("command.data.groups") as JArray;
            return (groups ?? new JArray())
                .OfType<JObject>()
                .Where(group => ((string)group["name"])?.Contains("Gemini") == true)
                .SelectMany(group =>
                    (group["buckets"] as JArray ?? new JArray())
                        .OfType<JObject>()
                        .Where(bucket =>
                            bucket["remaining_fraction"]?.Type
                                is JTokenType.Float
                                    or JTokenType.Integer
                        )
                        .Select(bucket => new PlanLimit
                        {
                            name = (string)group["name"],
                            usedPercent = 100 * (1 - (double)bucket["remaining_fraction"]),
                            periodMinutes = GetPeriod((string)bucket["window"] ?? ""),
                            resetsAt = DateTimeOffset.TryParse(
                                (string)bucket["reset_time"],
                                CultureInfo.InvariantCulture,
                                DateTimeStyles.AssumeUniversal,
                                out var resetTime
                            )
                                ? resetTime.ToUnixTimeMilliseconds()
                                : null,
                        })
                )
                .ToList();
        }

        // Google documents a limit for a week, and for the paid plans another for five hours.
        private static int? GetPeriod(string window)
        {
            if (window.Contains("week", StringComparison.OrdinalIgnoreCase))
                return 7 * 24 * 60;
            return Regex.IsMatch(window, "5|five", RegexOptions.IgnoreCase) ? 5 * 60 : null;
        }

        /// <inheritdoc />
        public async Task Install(IPlanProgress progress, CancellationToken cancel)
        {
            var output = new List<string>();
            void AddLine(string line)
            {
                line = PlanText.Redact(line).TrimEnd();
                if (line == "")
                    return;
                output.Add(line);
                progress.AddLogLine(line);
            }

            PlanProgramResult result;
            using (var ended = new CancellationTokenSource())
            {
                var watching = WatchDownload(progress, ended.Token);
                try
                {
                    result = await _programs.Run(
                        PlanPrograms.GetStartInfo(
                            Installer,
                            Array.Empty<string>(),
                            kApiKeyVariables.Append(kModulePathVariable)
                        ),
                        kTimeToInstall,
                        cancel,
                        AddLine,
                        AddLine
                    );
                }
                finally
                {
                    ended.Cancel();
                    await watching;
                }
            }
            cancel.ThrowIfCancellationRequested();
            if (result.ExitCode == 0 && _find() != null)
                return;
            var details = PlanText.End(
                $"Exit code {result.ExitCode}.\n{string.Join("\n", output)}",
                4000
            );
            if (result.TimedOut)
                throw new PlanException(
                    PlanErrorCode.Timeout,
                    "The install took too long.",
                    details
                );
            throw new PlanException(
                PlanErrorCode.Failed,
                result.ExitCode == 0
                    ? "Google's installer ended without an error, but Antigravity is not there."
                    : "Google's installer could not install Antigravity.",
                details
            );
        }

        /// <summary>
        /// Report how large the file is that the installer is writing, because it says nothing while it downloads.
        /// </summary>
        private static async Task WatchDownload(IPlanProgress progress, CancellationToken stop)
        {
            var file = new FileInfo(Path.Combine(LocalAppData, "antigravity", "staging", kExeName));
            while (!stop.IsCancellationRequested)
            {
                file.Refresh();
                if (file.Exists)
                    progress.SetDownloadedBytes(file.Length);
                await Task.WhenAny(Task.Delay(500, stop));
            }
        }

        /// <summary>
        /// How to run "agy login" in a console window of its own, because it can ask something and the person should see what
        /// it says. When it fails, the window stays until they press a key, so that they can read the reason.
        /// </summary>
        internal static ProcessStartInfo MakeSignInWindow(PlanProgram agy)
        {
            // The settings of the AI Image Editor tell the person to look for a window of this name.
            const string kCommands =
                "title Antigravity sign-in"
                + "& echo Signing in to Google Antigravity."
                + "& echo."
                + "& echo 1. Choose your Google account in your browser."
                + "& echo 2. Come back here, type the number of your plan and press Enter."
                + "& echo."
                // The path is in a variable, so that nothing in it is read as a command.
                + "& \"%"
                + kSignInProgramVariable
                + "%\" login || (echo.& echo The sign-in did not finish.& pause)";
            var start = new ProcessStartInfo
            {
                FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                Arguments = $"/d /v:off /s /c \"{kCommands}\"",
                // Bloom has no console, so Windows makes one.
                CreateNoWindow = false,
                UseShellExecute = false,
                WorkingDirectory = Path.GetTempPath(),
            };
            foreach (var name in kApiKeyVariables)
                start.Environment.Remove(name);
            start.Environment[kSignInProgramVariable] = agy.Path;
            return start;
        }

        /// <inheritdoc />
        public async Task SignIn(IPlanProgress progress, CancellationToken cancel)
        {
            var window = _programs.Start(GetSignInWindow(GetProgram()));
            var closed = window.WaitForExitAsync(CancellationToken.None);
            var hasSucceeded = false;
            try
            {
                var deadline = DateTime.UtcNow + kTimeToSignIn;
                while (true)
                {
                    // Look at this before asking, so that the last answer is from after the window closed.
                    var isLastLook = window.HasExited;
                    if (await ReadAccount(cancel) != null)
                    {
                        hasSucceeded = true;
                        return;
                    }
                    if (isLastLook)
                        throw new PlanException(
                            PlanErrorCode.Failed,
                            "The sign-in window closed before you were signed in."
                        );
                    if (DateTime.UtcNow > deadline)
                        throw new PlanException(
                            PlanErrorCode.Timeout,
                            "The sign-in took too long."
                        );
                    await Task.WhenAny(closed, Task.Delay(TimeBetweenSignInChecks, cancel));
                    cancel.ThrowIfCancellationRequested();
                }
            }
            finally
            {
                // After a success the window closes by itself, when Antigravity has finished in it.
                if (!hasSucceeded)
                    PlanPrograms.Stop(window);
                _ = closed.ContinueWith(_ => _programs.Release(window), TaskScheduler.Default);
            }
        }

        /// <summary>Get the text model that passes the prompt on, or null to leave the choice to Antigravity.</summary>
        private async Task<string> GetTextModel(CancellationToken cancel)
        {
            if (_textModel == null)
            {
                var result = await RunShortCommand(cancel, "models");
                if (result.ExitCode == 0)
                    _textModel = ChooseTextModel(result.Output);
            }
            return _textModel;
        }

        /// <summary>
        /// Choose from what "agy models" prints. This model does not draw, so the smallest one will do. Null if there is
        /// nothing suitable.
        /// </summary>
        internal static string ChooseTextModel(string output)
        {
            var models = Regex
                .Matches(output, @"^\s*(gemini-[\w.-]+)(?=\s|$)", RegexOptions.Multiline)
                .Select(match => match.Groups[1].Value)
                .Where(model => !model.Contains("orchestrator"))
                .ToList();
            var low = models
                .Where(model => model.EndsWith("-low", StringComparison.Ordinal))
                .ToList();
            return low.FirstOrDefault(model => model.Contains("hydrogen"))
                ?? low.LastOrDefault()
                ?? models.FirstOrDefault(model => model.Contains("flash"));
        }

        /// <inheritdoc />
        public async Task<byte[]> MakeImage(PlanImageJob job, CancellationToken cancel)
        {
            var agy = GetProgram();
            if (job.Prompt.Length > kLongestPrompt)
                throw PromptTooLong();
            var textModel = await GetTextModel(cancel);
            cancel.ThrowIfCancellationRequested();
            var folder = PlanFolder.Make("bloom-agy-");
            try
            {
                return await MakeImageInFolder(agy, textModel, folder, job, cancel);
            }
            catch (Win32Exception e) when (e.NativeErrorCode == kErrorCommandLineTooLong)
            {
                throw PromptTooLong();
            }
            finally
            {
                lock (_lock)
                {
                    _imagesEnded++;
                    _lastUsage = null;
                }
                PlanFolder.Delete(folder);
            }
        }

        private static PlanException PromptTooLong() =>
            new PlanException(PlanErrorCode.BadInput, "The text of this request is too long.");

        private async Task<byte[]> MakeImageInFolder(
            PlanProgram agy,
            string textModel,
            string folder,
            PlanImageJob job,
            CancellationToken cancel
        )
        {
            var imagePaths = PlanImage.WriteAll(job.Images, folder);
            var hookFolder = WriteHook(folder, job.Prompt, imagePaths);
            // For this run only: trust the folder that was just made, so that its hook is used.
            var settingsPath = Path.Combine(folder, "session-settings.json");
            RobustFile.WriteAllText(
                settingsPath,
                PlanJson.Write(new { trustedWorkspaces = new[] { folder } })
            );
            var arguments = new List<string>
            {
                "-p",
                GetInstructions(job.Prompt, imagePaths, job.AspectRatio),
                "--output-format",
                "stream-json",
                "--print-timeout",
                "5m",
                "--add-dir",
                folder,
                "--settings",
                settingsPath,
                "--disable-slash-commands",
            };
            if (textModel != null)
                arguments.AddRange(new[] { "--model", textModel });
            var start = PlanPrograms.GetStartInfo(agy, arguments, kApiKeyVariables);
            start.WorkingDirectory = folder;
            // For the hook; see WriteHook.
            start.Environment["PATH"] =
                Path.GetDirectoryName(_hook.Path)
                + Path.PathSeparator
                + Environment.GetEnvironmentVariable("PATH");

            // The clocks of the disk and of Windows can differ a little.
            var startedAt = DateTime.UtcNow.AddSeconds(-2);
            var transcript = new AntigravityTranscript();
            byte[] FindImage() =>
                GetPossibleImages(transcript, hookFolder, folder)
                    .Except(imagePaths, StringComparer.OrdinalIgnoreCase)
                    .Select(path => ReadNewImage(path, startedAt))
                    .FirstOrDefault(bytes => bytes != null);

            using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            Task<byte[]> search = null;
            void ReadLine(string line)
            {
                transcript.AddLine(line);
                // When Antigravity does not use the hook, nothing else holds it to one image.
                if (transcript.CountOfImageSteps > 1 && !OneImageHook.WasUsed(hookFolder))
                    _ = stop.CancelAsync();
                // The rest of the run would only have the text model say "done".
                if (transcript.IsImageMade && search == null)
                    search = Task.Run(() =>
                    {
                        var found = FindImage();
                        if (found != null)
                            stop.Cancel();
                        return found;
                    });
            }

            var result = await _programs.Run(start, kTimeToMakeImage, stop.Token, ReadLine);
            var image = search == null ? null : await search;
            cancel.ThrowIfCancellationRequested();
            image ??= FindImage();
            if (image != null)
                return image;
            if (result.TimedOut)
                throw new PlanException(
                    PlanErrorCode.Timeout,
                    "Antigravity took too long.",
                    PlanText.End(PlanText.Redact(result.Errors), 4000)
                );
            throw transcript.ExplainFailure(
                result.ExitCode,
                result.Errors,
                OneImageHook.WasUsed(hookFolder)
            );
        }

        /// <summary>
        /// Write the files that make Antigravity ask OneImageHook before it uses a tool, and return their folder.
        /// </summary>
        private string WriteHook(string folder, string prompt, string[] imagePaths)
        {
            var hookFolder = Path.Combine(folder, ".agents");
            Directory.CreateDirectory(hookFolder);
            OneImageHook.WriteRequest(hookFolder, prompt, imagePaths);
            // Antigravity runs the command through cmd.exe, which mishandles a command that starts with a quote. So the
            // program is only named here, and is found on the PATH that agy gets. Nothing that the person typed is in
            // the command.
            var command =
                Path.GetFileName(_hook.Path)
                + string.Concat(
                    _hook.FirstArguments.Append(hookFolder).Select(argument => $" \"{argument}\"")
                );
            RobustFile.WriteAllText(
                Path.Combine(hookFolder, "hooks.json"),
                new JObject
                {
                    ["one-image"] = new JObject
                    {
                        ["PreToolUse"] = new JArray(
                            new JObject
                            {
                                ["matcher"] = kHookedTools,
                                ["hooks"] = new JArray(
                                    new JObject
                                    {
                                        ["type"] = "command",
                                        ["command"] = command,
                                        // In seconds.
                                        ["timeout"] = 20,
                                    }
                                ),
                            }
                        ),
                    },
                }.ToString()
            );
            return hookFolder;
        }

        /// <summary>
        /// Write the request for one image. The agent that reads this has no generate_image tool of its own: only
        /// Antigravity's built-in image-generator subagent has it. That subagent would normally write its own prompt and try
        /// up to three times. OneImageHook holds it to our prompt and one image.
        /// </summary>
        private static string GetInstructions(
            string prompt,
            string[] imagePaths,
            string aspectRatio
        ) =>
            string.Join(
                "\n",
                "Start the built-in image-generator subagent once, and give it everything below, word for "
                    + "word. It must call the generate_image tool exactly once, with these arguments, then stop.",
                "- Prompt: the text between BEGIN PROMPT and END PROMPT below, character for character. Do "
                    + "not rewrite, extend, shorten or translate it.",
                "- ImageName: bloom_image",
                imagePaths.Any()
                    ? $"- ImagePaths: exactly this JSON array, in this order: {PlanJson.Write(imagePaths)}"
                    : "- ImagePaths: leave it out.",
                aspectRatio == null
                    ? "- AspectRatio: leave it out."
                    : $"- AspectRatio: \"{aspectRatio}\", if the tool has such an argument.",
                "Start no other subagent, and start this one only once. Neither of you may use another tool "
                    + "to make, change or check the image, or call generate_image again, "
                    + "even if it fails: then answer with the text of its error and nothing else.",
                "",
                "BEGIN PROMPT",
                prompt,
                "END PROMPT"
            );

        /// <summary>The files that could be the image, best guess first.</summary>
        private IEnumerable<string> GetPossibleImages(
            AntigravityTranscript transcript,
            string hookFolder,
            string folder
        )
        {
            var folders = transcript
                .GetConversationIds()
                .Select(id => Path.Combine(DataFolder, "brain", id))
                .Prepend(OneImageHook.GetArtifactFolder(hookFolder))
                .Append(folder);
            return transcript.GetNamedImageFiles().Concat(folders.SelectMany(ListImages));
        }

        private static IEnumerable<string> ListImages(string folder)
        {
            if (!Directory.Exists(folder))
                return Enumerable.Empty<string>();
            return new DirectoryInfo(folder)
                .EnumerateFiles("*", SearchOption.AllDirectories)
                .Where(file =>
                    file.Extension.ToLowerInvariant() is ".png" or ".jpg" or ".jpeg" or ".webp"
                )
                .OrderByDescending(file => file.LastWriteTimeUtc)
                .Select(file => file.FullName)
                .ToList();
        }

        /// <summary>
        /// Read this file if it is a whole image that was written since then. Otherwise return null.
        /// </summary>
        private static byte[] ReadNewImage(string path, DateTime since)
        {
            try
            {
                if (!RobustFile.Exists(path) || RobustFile.GetLastWriteTimeUtc(path) < since)
                    return null;
                var image = PlanImage.FromBytes(RobustFile.ReadAllBytes(path));
                return image?.IsWhole == true ? image.Bytes : null;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // Antigravity can still be writing it. We look again when it has ended.
                return null;
            }
        }

        /// <inheritdoc />
        public void Dispose() => _programs.Dispose();
    }
}
