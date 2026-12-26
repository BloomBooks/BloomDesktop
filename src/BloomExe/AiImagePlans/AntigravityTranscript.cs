using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Bloom.Utils;
using Newtonsoft.Json.Linq;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// What the lines that "agy --output-format stream-json" prints say about an image request. Lines come on one thread
    /// while another looks for the image, so every member locks.
    /// </summary>
    internal class AntigravityTranscript
    {
        private class ToolStep
        {
            public bool IsDone;
            public bool HasFailed;
            public string Text;
        }

        private static readonly Regex kConversationId = new Regex(@"^[\w-]+$");
        private static readonly Regex kImageFile = new Regex(
            @"(?:file:///?)?(?:[A-Za-z]:[\\/]|/)[^""'<>|*?\r\n()\[\]]+?\.(?:png|jpe?g|webp)",
            RegexOptions.IgnoreCase
        );

        private readonly object _lock = new object();
        private readonly HashSet<string> _conversationIds = new HashSet<string>();
        private readonly Dictionary<string, ToolStep> _imageSteps =
            new Dictionary<string, ToolStep>();
        private string _status;
        private string _error;
        private string _response;

        /// <summary>Take in a line. One that is not JSON is passed over.</summary>
        public void AddLine(string line)
        {
            var message = PlanJson.ParseOrNull(line);
            if (message == null)
                return;
            var step = message["step_update"] as JObject;
            var result = message["result"] as JObject;
            lock (_lock)
            {
                var ids = message
                    .SelectTokens("step_update.subagent_info.subagents[*].conversation_id")
                    .Append(message["conversation_id"])
                    .Append(step?["conversation_id"])
                    .Append(result?["conversation_id"]);
                foreach (var id in ids)
                {
                    // It becomes the name of a folder.
                    if (id?.Type == JTokenType.String && kConversationId.IsMatch((string)id))
                        _conversationIds.Add((string)id);
                }
                var info = step?["tool_info"] as JObject;
                var tool =
                    PlanJson.ReadText(step?["tool_name"]) ?? PlanJson.ReadText(info?["name"]);
                if (tool == OneImageHook.kImageTool)
                {
                    _imageSteps[$"{step["conversation_id"]}:{step["step_index"]}"] = new ToolStep
                    {
                        IsDone = PlanJson.ReadText(step["state"]) == "DONE",
                        HasFailed = info?["error"] is { Type: not JTokenType.Null },
                        Text = PlanJson.Write(info ?? new JObject()),
                    };
                }
                if (PlanJson.ReadText(message["event"]) == "result" && result != null)
                {
                    _status = PlanJson.ReadText(result["status"]);
                    // Something that is not a text can still say why.
                    _error = result["error"]?.ToString();
                    _response = PlanJson.ReadText(result["response"]);
                }
            }
        }

        /// <summary>How often it has tried to make an image.</summary>
        public int CountOfImageSteps
        {
            get
            {
                lock (_lock)
                    return _imageSteps.Count;
            }
        }

        /// <summary>Whether it says that an image is there.</summary>
        public bool IsImageMade
        {
            get
            {
                lock (_lock)
                    return _imageSteps.Values.Any(step => step.IsDone && !step.HasFailed);
            }
        }

        /// <summary>
        /// The ids of the conversation and of those with its subagents, which are names of folders in Antigravity's data.
        /// </summary>
        public string[] GetConversationIds()
        {
            lock (_lock)
                return _conversationIds.ToArray();
        }

        /// <summary>The image files that the output names, best guess first.</summary>
        public string[] GetNamedImageFiles()
        {
            string text;
            lock (_lock)
                text = string.Join(
                    "\n",
                    _imageSteps.Values.Select(step => step.Text).Append(_response)
                );
            // JSON text has each backslash twice.
            return kImageFile
                .Matches(text.Replace(@"\\", @"\"))
                .Select(match => ToPath(match.Value))
                .Where(path => path != null)
                .Distinct()
                .ToArray();
        }

        private static string ToPath(string pathOrAddress)
        {
            if (!pathOrAddress.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
                return Path.GetFullPath(pathOrAddress);
            return Uri.TryCreate(pathOrAddress, UriKind.Absolute, out var uri)
                ? uri.LocalPath
                : null;
        }

        /// <summary>Make the exception for a run that gave no image, from everything that it said.</summary>
        /// <param name="exitCode">null if we stopped it</param>
        /// <param name="errors">what it printed as errors</param>
        /// <param name="wasHookUsed">whether OneImageHook approved an image</param>
        public PlanException ExplainFailure(int? exitCode, string errors, bool wasHookUsed)
        {
            string said;
            string status;
            lock (_lock)
            {
                status = _status ?? "unknown";
                said = string.Join(
                    "\n",
                    _imageSteps
                        .Values.Select(step => step.Text)
                        .Prepend(_response)
                        .Prepend(_error)
                        .Append(errors)
                        .Where(text => !string.IsNullOrEmpty(text))
                );
            }
            var details = MiscUtils.TruncateSafely(
                PlanText.Redact(
                    $"Antigravity ended with exit code {exitCode}, status {status}.\n"
                        + (
                            wasHookUsed
                                ? "It asked for one image.\n"
                                : "It never asked for an image, or did not read the hooks.json that allows one.\n"
                        )
                        + said
                ),
                4000
            );
            bool Says(string pattern) => Regex.IsMatch(said, pattern, RegexOptions.IgnoreCase);
            if (
                Says("authentication required|not signed in|unauthenticated|please (?:sign|log) in")
            )
                return new PlanException(
                    PlanErrorCode.NotSignedIn,
                    "Antigravity is not signed in.",
                    details
                );
            if (
                Says(
                    @"quota|rate.?limit|resource.?exhausted|too many requests|\b429\b|usage limit|limit reached"
                )
            )
                return new PlanException(
                    PlanErrorCode.LimitReached,
                    "The Google plan's limit has been reached.",
                    details
                );
            return new PlanException(PlanErrorCode.NoImage, "Antigravity made no image.", details);
        }
    }
}
