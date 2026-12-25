using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using SIL.IO;

namespace Bloom.AiChat
{
    /// <summary>An AI program that the chat can use, and what we found out about it.</summary>
    public class AiAssistantInfo
    {
        /// <summary>"claude" or "codex"</summary>
        public string id;
        public bool installed;
        public bool signedIn;
    }

    /// <summary>
    /// Finds the AI programs that the chat can use. We look for the .exe itself, since a .cmd file, such
    /// as npm makes, would have a command window's rules for arguments.
    /// </summary>
    public static class AiAssistantFinder
    {
        /// <summary>The ids of the AIs that the chat can use.</summary>
        public static readonly IReadOnlyList<string> Ids = new[] { "claude", "codex" };

        /// <summary>Look for a program, and ask it whether somebody is signed in.</summary>
        /// <param name="id">"claude" or "codex"</param>
        public static AiAssistantInfo Find(string id)
        {
            var exePath = FindProgram(id);
            return new AiAssistantInfo
            {
                id = id,
                installed = exePath != null,
                // Both of these exit with 0 only when somebody is signed in.
                signedIn =
                    exePath != null
                    && Succeeds(exePath, id == "claude" ? "auth status" : "login status"),
            };
        }

        /// <summary>The path of the program, or null if it is not on this computer.</summary>
        /// <param name="id">"claude" or "codex"</param>
        public static string FindProgram(string id) =>
            (id == "claude" ? GetPlacesForClaude() : GetPlacesForCodex())
                .Concat(GetPlacesOnPath(id + ".exe"))
                .FirstOrDefault(RobustFile.Exists);

        /// <summary>
        /// Open a command window in which the program signs the person in, through their web browser.
        /// </summary>
        public static void StartSigningIn(string id)
        {
            Process.Start(
                new ProcessStartInfo
                {
                    FileName = FindProgram(id),
                    Arguments = id == "claude" ? "auth login" : "login",
                    UseShellExecute = true,
                }
            );
        }

        private static IEnumerable<string> GetPlacesForClaude()
        {
            yield return Path.Combine(UserProfile, ".local", "bin", "claude.exe");
            yield return Path.Combine(LocalAppData, "Microsoft", "WinGet", "Links", "claude.exe");
            yield return Path.Combine(
                NpmPackages,
                "@anthropic-ai",
                "claude-code",
                "bin",
                "claude.exe"
            );
        }

        private static IEnumerable<string> GetPlacesForCodex()
        {
            yield return Path.Combine(
                LocalAppData,
                "Programs",
                "OpenAI",
                "Codex",
                "bin",
                "codex.exe"
            );
            yield return Path.Combine(LocalAppData, "Microsoft", "WinGet", "Links", "codex.exe");
            // npm's package has a folder for each kind of processor.
            var npmPackage = Path.Combine(NpmPackages, "@openai", "codex");
            if (Directory.Exists(npmPackage))
                foreach (
                    var path in Directory.EnumerateFiles(
                        npmPackage,
                        "codex.exe",
                        SearchOption.AllDirectories
                    )
                )
                    yield return path;
        }

        private static IEnumerable<string> GetPlacesOnPath(string fileName) =>
            (Environment.GetEnvironmentVariable("PATH") ?? "")
                .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
                // Windows can have a Claude.exe there that is the desktop app.
                .Where(folder => !folder.Contains("WindowsApps"))
                .Select(folder => Path.Combine(folder.Trim('"'), fileName));

        private static string UserProfile =>
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        private static string LocalAppData =>
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        private static string NpmPackages =>
            Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "npm",
                "node_modules"
            );

        /// <summary>Run a program without a window, and say whether it exits with 0.</summary>
        private static bool Succeeds(string exePath, string arguments)
        {
            using var process = Process.Start(
                new ProcessStartInfo
                {
                    FileName = exePath,
                    Arguments = arguments,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                }
            );
            // It must be read, or the program could wait for room to write.
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            if (process.WaitForExit(15000))
                return process.ExitCode == 0;
            process.Kill(entireProcessTree: true);
            return false;
        }
    }
}
