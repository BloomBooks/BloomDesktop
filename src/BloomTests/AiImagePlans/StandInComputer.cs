using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.AiImagePlans;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.AiImagePlans
{
    /// <summary>
    /// A folder that plays a person's computer for the stand-ins of the companies' programs. The files in it say what is
    /// installed, who is signed in and what the programs do; the comments at the top of each program in stand-ins/ list them.
    /// Nothing that uses this reaches the real programs, or anybody's plan.
    /// </summary>
    internal sealed class StandInComputer : IDisposable
    {
        private readonly TemporaryFolder _folder;

        /// <param name="name">the name of the folder, such as that of the test fixture</param>
        public StandInComputer(string name)
        {
            _folder = new TemporaryFolder(name);
        }

        /// <summary>The path of a file in the folder.</summary>
        public string PathTo(string name) => Path.Combine(_folder.Path, name);

        /// <summary>Make or replace a file.</summary>
        public void Put(string name, string content = "") =>
            File.WriteAllText(PathTo(name), content);

        /// <summary>Remove a file.</summary>
        public void Remove(string name) => File.Delete(PathTo(name));

        /// <summary>The lines of JSON that a stand-in has written into this file.</summary>
        public JObject[] Read(string name) =>
            File.Exists(PathTo(name))
                ? ReadShared(PathTo(name))
                    .Split('\n', StringSplitOptions.RemoveEmptyEntries)
                    .Select(PlanJson.Parse)
                    .ToArray()
                : Array.Empty<JObject>();

        // A stand-in can be writing it.
        private static string ReadShared(string path)
        {
            using var stream = new FileStream(
                path,
                FileMode.Open,
                FileAccess.Read,
                FileShare.ReadWrite
            );
            using var reader = new StreamReader(stream);
            var text = reader.ReadToEnd();
            return text.Substring(0, text.LastIndexOf('\n') + 1);
        }

        /// <summary>The images that Codex was asked for.</summary>
        public JObject[] CodexCalls => Read("codex-calls.jsonl");

        /// <summary>The runs of agy that were asked for an image.</summary>
        public JObject[] AgyCalls => Read("agy-calls.jsonl");

        /// <summary>Each start of a program: its name, its first argument, its process id and the API keys that it got.
        /// </summary>
        public JObject[] Starts => Read("starts.jsonl");

        // The build and the end-to-end tests need Node too, so every computer that runs these tests has it.
        private static readonly Lazy<string> kNode = new Lazy<string>(() =>
            PlanProgram.GetPlacesOnPath("node.exe").FirstOrDefault(File.Exists)
            ?? throw new FileNotFoundException(
                "The stand-ins for the companies' programs need node.exe on the PATH."
            )
        );

        /// <summary>How to start one of the stand-ins.</summary>
        public PlanProgram GetProgram(string script) =>
            new PlanProgram(
                kNode.Value,
                Path.Combine(
                    TestContext.CurrentContext.TestDirectory,
                    "AiImagePlans",
                    "stand-ins",
                    script
                ),
                _folder.Path
            );

        private Func<PlanProgram> IfThere(string marker, string script) =>
            () => File.Exists(PathTo(marker)) ? GetProgram(script) : null;

        /// <summary>The real provider, with the stand-in for Codex.</summary>
        public CodexProvider MakeCodex() =>
            new CodexProvider(IfThere("installed-codex", "codex.mjs"));

        /// <summary>The real provider, with the stand-ins for agy and for Google's installer.</summary>
        public AntigravityProvider MakeAntigravity() =>
            PlanProviders.MakeStandInAntigravity(
                IfThere("installed-agy", "agy.mjs"),
                Hook,
                GetProgram("installer.mjs"),
                PathTo("antigravity-cli")
            );

        /// <summary>
        /// Bloom itself, as Antigravity starts it. The tests are built without a Bloom.exe, so this runs its dll.
        /// </summary>
        public static PlanProgram Hook =>
            new PlanProgram(
                PlanProgram.GetPlacesOnPath("dotnet.exe").First(File.Exists),
                typeof(Bloom.Program).Assembly.Location,
                OneImageHook.kVerb
            );

        /// <summary>Whether a program that a stand-in started is still there.</summary>
        public static bool IsRunning(JObject start)
        {
            try
            {
                using var process = Process.GetProcessById((int)start["pid"]);
                return !process.HasExited;
            }
            catch (ArgumentException)
            {
                return false;
            }
        }

        /// <summary>Wait until something is so, and fail if that takes too long.</summary>
        public static void WaitUntil(Func<bool> isSo, string what)
        {
            if (!SpinWait.SpinUntil(isSo, TimeSpan.FromSeconds(30)))
                Assert.Fail("Waited too long until " + what);
        }

        /// <summary>
        /// A PNG file of one pixel. Pictures with a different <paramref name="mark"/> have different bytes.
        /// </summary>
        public static byte[] MakePng(byte mark = 0)
        {
            var png = Convert.FromBase64String(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
            );
            // In the checksum at the end of the file, which nothing here looks at.
            png[^1] = mark;
            return png;
        }

        /// <summary>MakePng as a data URL.</summary>
        public static string MakePngUrl(byte mark = 0) =>
            "data:image/png;base64," + Convert.ToBase64String(MakePng(mark));

        /// <summary>Delete the folder.</summary>
        public void Dispose()
        {
            // A program that was just stopped can keep the folder for a moment.
            WaitUntil(
                () =>
                {
                    try
                    {
                        Directory.Delete(_folder.Path, recursive: true);
                        return true;
                    }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                    {
                        return false;
                    }
                },
                "the folder of the stand-ins can be deleted"
            );
        }
    }
}
