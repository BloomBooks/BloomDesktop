using System;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.AiImagePlans;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.AiImagePlans
{
    // How it signs in and makes images is tested in PlanServiceWithStandInsTests.
    [TestFixture]
    public class CodexProviderTests
    {
        // What npm writes for a program of a package.
        private const string kNpmCmd =
            "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"
            + "IF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n)\r\n"
            + "endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  "
            + "\"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n";

        private TemporaryFolder _folder;

        [SetUp]
        public void Setup() => _folder = new TemporaryFolder("Codex Provider Tests");

        [TearDown]
        public void TearDown() => _folder.Dispose();

        private string MakeFile(string content, params string[] path)
        {
            var file = Path.Combine(path.Prepend(_folder.Path).ToArray());
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, content);
            return file;
        }

        private string MakeNpmScript() =>
            MakeFile("", "npm", "node_modules", "@openai", "codex", "bin", "codex.js");

        private PlanProgram Find(params string[] folders) =>
            CodexProvider.FindOnPath(folders.Select(folder => _folder.Combine(folder)));

        [Test]
        public void FindOnPath_TakesTheExeOfThePackage_ThatTheCmdOfNpmRuns()
        {
            MakeFile(kNpmCmd, "npm", "codex.cmd");
            MakeNpmScript();
            var exe = MakeFile(
                "",
                "npm",
                "node_modules",
                "@openai",
                "codex",
                "node_modules",
                "@openai",
                "codex-win32-x64",
                "vendor",
                "codex.exe"
            );

            var program = Find("other", "npm");

            Assert.That(program.Path, Is.EqualTo(exe));
            Assert.That(program.FirstArguments, Is.Empty);
        }

        [Test]
        public void FindOnPath_RunsTheScriptWithNode_WhenThePackageHasNoExe()
        {
            MakeFile(kNpmCmd, "npm", "codex.cmd");
            var script = MakeNpmScript();
            Assert.That(Find("npm"), Is.Null, "without Node");
            var node = MakeFile("", "nodejs", "node.exe");

            var program = Find("npm", "nodejs");

            Assert.That(program.Path, Is.EqualTo(node));
            Assert.That(program.FirstArguments, Is.EqualTo(new[] { script }));
        }

        [Test]
        public void FindOnPath_TakesTheFirstOneThatIsThere()
        {
            // The script of this one is gone.
            MakeFile(kNpmCmd, "npm", "codex.cmd");
            var exe = MakeFile("", "bin", "codex.exe");
            Assert.That(Find("npm", "bin").Path, Is.EqualTo(exe));
            Assert.That(Find("npm"), Is.Null);
        }

        [Test]
        public void Check_WhenCodexNeverSaysHowMuchIsUsed_IsReadyWithoutLimits()
        {
            using var computer = new StandInComputer("CodexProviderLimits");
            computer.Put("installed-codex");
            computer.Put("codex-plan", "plus");
            computer.Put("codex-limits-hang");
            using var codex = computer.MakeCodex();
            codex.TimeToReadUsage = TimeSpan.FromMilliseconds(1);

            var status = codex.Check().GetAwaiter().GetResult();

            Assert.That(status.state, Is.EqualTo(PlanState.Ready));
            Assert.That(status.usage, Is.Empty);
        }

        [Test]
        public void MakeImage_CancelledWhileItReadsTheLimits_IsCancelled()
        {
            using var computer = new StandInComputer("CodexProviderCancel");
            computer.Put("installed-codex");
            computer.Put("codex-plan", "plus");
            computer.Put("codex-limits-hang");
            computer.Put("codex-behavior.json", "{\"image\":\"limit\"}");
            using var codex = computer.MakeCodex();
            codex.TimeToReadUsage = TimeSpan.FromMinutes(5);
            using var cancel = new CancellationTokenSource();

            var image = codex.MakeImage(
                new PlanImageJob { Prompt = "a fox", Images = Array.Empty<PlanImage>() },
                cancel.Token
            );
            StandInComputer.WaitUntil(
                () => File.Exists(computer.PathTo("codex-limits-asked")),
                "Codex is asked for the limits"
            );
            cancel.Cancel();

            Assert.That(async () => await image, Throws.InstanceOf<OperationCanceledException>());
        }
    }
}
