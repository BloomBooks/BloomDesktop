using System;
using System.IO;
using System.Text;
using Bloom.AiImagePlans;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.AiImagePlans
{
    // That Bloom.exe runs this for Antigravity is tested in PlanServiceWithStandInsTests.
    [TestFixture]
    public class OneImageHookTests
    {
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup() => _folder = new TemporaryFolder("OneImageHookTests");

        [TearDown]
        public void TearDown() => _folder.Dispose();

        private JObject Ask(string input)
        {
            using var output = new MemoryStream();
            OneImageHook.Run(_folder.Path, new MemoryStream(Encoding.UTF8.GetBytes(input)), output);
            return PlanJson.Parse(Encoding.UTF8.GetString(output.ToArray()));
        }

        private JObject AskFor(string tool, object args) =>
            Ask(
                PlanJson.Write(
                    new
                    {
                        toolCall = new { name = tool, args },
                        artifactDirectoryPath = @"C:\brain\é",
                    }
                )
            );

        [Test]
        public void ApprovesOneImage_WithTheRequestsOwnPromptAndPictures()
        {
            OneImageHook.WriteRequest(_folder.Path, "a fox é", new[] { @"C:\in.png" });
            Assert.That(OneImageHook.WasUsed(_folder.Path), Is.False, "setup");

            var first = AskFor("generate_image", new { Prompt = "a better fox", ImageName = "x" });

            Assert.That((string)first["decision"], Is.EqualTo("auto_approve"));
            Assert.That((string)first["overwrite"]["Prompt"], Is.EqualTo("a fox é"));
            Assert.That((string)first["overwrite"]["ImagePaths"][0], Is.EqualTo(@"C:\in.png"));
            Assert.That(OneImageHook.WasUsed(_folder.Path), Is.True);
            Assert.That(OneImageHook.GetArtifactFolder(_folder.Path), Is.EqualTo(@"C:\brain\é"));

            var second = AskFor("generate_image", new { Prompt = "a fox é" });
            Assert.That((string)second["decision"], Is.EqualTo("deny"));
        }

        [Test]
        public void TakesOutPictures_ThatTheRequestDoesNotHave()
        {
            OneImageHook.WriteRequest(_folder.Path, "a fox", Array.Empty<string>());

            var answer = AskFor(
                "generate_image",
                new { Prompt = "a fox", ImagePaths = new[] { @"C:\private.png" } }
            );

            Assert.That(
                PlanJson.Write(answer),
                Is.EqualTo("{\"decision\":\"auto_approve\",\"overwrite\":{\"ImagePaths\":[]}}")
            );
        }

        [Test]
        public void ChangesNothing_WhenThereAreNoPicturesOnEitherSide()
        {
            OneImageHook.WriteRequest(_folder.Path, "a fox", Array.Empty<string>());

            var answer = AskFor(
                "generate_image",
                new { Prompt = "a fox", ImagePaths = Array.Empty<string>() }
            );

            Assert.That(PlanJson.Write(answer), Is.EqualTo("{\"decision\":\"auto_approve\"}"));
        }

        [Test]
        public void RefusesEveryOtherTool_WithoutUsingUpTheImage()
        {
            OneImageHook.WriteRequest(_folder.Path, "a fox", Array.Empty<string>());

            var other = AskFor("run_command", new { CommandLine = "dir" });
            Assert.That((string)other["decision"], Is.EqualTo("deny"));

            var image = AskFor("generate_image", new { Prompt = "a fox" });
            Assert.That(PlanJson.Write(image), Is.EqualTo("{\"decision\":\"auto_approve\"}"));
        }

        [Test]
        public void RefusesWhenItFails_SinceAntigravityWouldGoOnWithoutAnAnswer()
        {
            // There is no request in the folder.
            var answer = AskFor("generate_image", new { });
            Assert.That((string)answer["decision"], Is.EqualTo("deny"));
            Assert.That((string)Ask("not JSON")["decision"], Is.EqualTo("deny"));
            Assert.That((string)Ask("{}")["decision"], Is.EqualTo("deny"));
        }
    }
}
