using System;
using System.IO;
using System.Text;
using Newtonsoft.Json.Linq;
using SIL.IO;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// A PreToolUse hook for Google's Antigravity program (https://antigravity.google/docs/hooks): Antigravity runs
    /// "Bloom.exe aiImagePlanHook folder" before it uses a tool, gives it the call as JSON, and does what the answer says.
    /// AntigravityProvider makes the folder, for one image request. The answers are:
    ///
    ///  - The first generate_image is approved, with the prompt and the pictures of the request.
    ///  - Every other generate_image is refused, so one press of Go never makes a second image.
    ///  - Tools that change files, run commands or open pages are refused.
    ///
    /// "auto_approve" is needed because Antigravity has nobody to ask when it runs without its window. It still honors the
    /// person's own rules. Antigravity carries on as if there were no hook when one fails, so a failure here is answered
    /// with a refusal.
    /// </summary>
    internal static class OneImageHook
    {
        /// <summary>The first argument of a Bloom.exe that is started to do this.</summary>
        public const string kVerb = "aiImagePlanHook";

        /// <summary>The tool that makes images.</summary>
        public const string kImageTool = "generate_image";

        // Its presence says that the one image has been asked for.
        private const string kFirstCallFile = "first-call.json";
        private const string kRequestFile = "request.json";

        /// <summary>Write what the hook needs to know into its folder.</summary>
        public static void WriteRequest(string folder, string prompt, string[] imagePaths) =>
            RobustFile.WriteAllText(
                Path.Combine(folder, kRequestFile),
                PlanJson.Write(new { prompt, imagePaths })
            );

        /// <summary>Whether an image has been approved.</summary>
        public static bool WasUsed(string folder) =>
            RobustFile.Exists(Path.Combine(folder, kFirstCallFile));

        /// <summary>
        /// The folder in which Antigravity keeps the image that was approved, or null if it did not say.
        /// </summary>
        public static string GetArtifactFolder(string folder)
        {
            var path = Path.Combine(folder, kFirstCallFile);
            if (!RobustFile.Exists(path))
                return null;
            return (string)PlanJson.ParseOrNull(RobustFile.ReadAllText(path))?["artifactDirectory"];
        }

        /// <summary>
        /// Answer one call. Main calls this before it does anything else, because Antigravity waits for it, and because
        /// this process must touch nothing of the Bloom that is running.
        /// </summary>
        public static int Run(string folder, Stream input, Stream output)
        {
            JObject answer;
            try
            {
                using var reader = new StreamReader(input, new UTF8Encoding(false));
                answer = Decide(folder, PlanJson.Parse(reader.ReadToEnd()));
            }
            catch (Exception e)
            {
                answer = Refuse($"The one-image check failed: {e.Message}");
            }
            output.Write(Encoding.UTF8.GetBytes(PlanJson.Write(answer)));
            output.Flush();
            return 0;
        }

        private static JObject Decide(string folder, JObject input)
        {
            var arguments = input.SelectToken("toolCall.args") as JObject ?? new JObject();
            if ((string)input.SelectToken("toolCall.name") != kImageTool)
                return Refuse($"Use only the {kImageTool} tool.");
            // Read this first, so that a failure does not use up the image.
            var request = PlanJson.Parse(
                RobustFile.ReadAllText(Path.Combine(folder, kRequestFile))
            );
            if (!TryBeFirst(folder, input["artifactDirectoryPath"]))
                return Refuse(
                    "This request allows one image, which was already asked for. Stop now."
                );
            var overwrite = new JObject();
            if (!JToken.DeepEquals(arguments["Prompt"], request["prompt"]))
                overwrite["Prompt"] = request["prompt"];
            // Without pictures in the request, the call must not name any either: they would be the person's own files.
            var namedPaths = arguments["ImagePaths"] is { Type: not JTokenType.Null } named
                ? named
                : new JArray();
            if (!JToken.DeepEquals(namedPaths, request["imagePaths"]))
                overwrite["ImagePaths"] = request["imagePaths"];
            var answer = new JObject { ["decision"] = "auto_approve" };
            if (overwrite.Count > 0)
                answer["overwrite"] = overwrite;
            return answer;
        }

        /// <summary>
        /// Note that the image is asked for. Of several calls at the same time, only one can make the file.
        /// </summary>
        private static bool TryBeFirst(string folder, JToken artifactFolder)
        {
            var path = Path.Combine(folder, kFirstCallFile);
            try
            {
                // robustfile-hook: allow FileStream
                // RobustFile has nothing that fails when the file is there, which is the point here.
                using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
                file.Write(
                    Encoding.UTF8.GetBytes(
                        PlanJson.Write(new JObject { ["artifactDirectory"] = artifactFolder })
                    )
                );
                return true;
            }
            catch (IOException) when (RobustFile.Exists(path))
            {
                return false;
            }
        }

        private static JObject Refuse(string reason) =>
            new JObject { ["decision"] = "deny", ["reason"] = reason };
    }
}
