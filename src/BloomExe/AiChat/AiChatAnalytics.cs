using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Bloom.SubscriptionAndFeatures;
using Bloom.Utils;

namespace Bloom.AiChat
{
    /// <summary>
    /// One request of the person, and which AI is doing, or did, what they asked for. For analytics.
    /// </summary>
    public class AiWork
    {
        /// <summary>
        /// Random, so it says nothing about the person. It connects the events about one request.
        /// </summary>
        public readonly string RequestId = Guid.NewGuid().ToString();

        /// <summary>Also random. It connects the requests of one conversation.</summary>
        public readonly string ConversationId;

        /// <summary>What the person typed, without what Bloom added for the AI.</summary>
        public readonly string Typed;
        public readonly int PictureCount;

        /// <summary>"happy" or "sad" if the person said so about the answer, or null.</summary>
        public string Feeling;

        private readonly AiAssistant _assistant;

        /// <summary>From AiChatAnalytics.GetAppName.</summary>
        public readonly string App;
        public readonly string Model;

        /// <summary>
        /// Null until the AI program has told us, which for Codex can be after the work began.
        /// </summary>
        public string Plan => _assistant?.Plan;

        /// <summary>See AiAssistant.FindSessionFile.</summary>
        public string FindSessionFile() => _assistant?.FindSessionFile();

        public AiWork(
            AiAssistant assistant,
            string app,
            string model,
            string conversationId,
            string typed = "",
            int pictureCount = 0
        )
        {
            ConversationId = conversationId;
            Typed = typed;
            PictureCount = pictureCount;
            _assistant = assistant;
            App = app;
            Model = model;
        }
    }

    /// <summary>
    /// Decides what analytics may say about the AI Helper. What the AI
    /// says, error messages, and what is in the book must never get into an event. So everything here that
    /// comes from outside of Bloom is turned into one of a few fixed values, except what the person
    /// typed and the name of the model, which must look like one.
    /// </summary>
    public static class AiChatAnalytics
    {
        public const string kOpenEvent = "AI Helper Open";
        public const string kRequestEvent = "AI Helper Request";
        public const string kUndoEvent = "AI Helper Undo";
        public const string kFeedbackEvent = "AI Helper Feedback";

        /// <summary>
        /// The properties with what the person typed. A text that does not fit into one goes on in the
        /// next. They must not get into Bloom's log.
        /// </summary>
        public static readonly IReadOnlyList<string> RequestTextProperties = new[]
        {
            "request",
            "request2",
            "request3",
            "request4",
        };

        // Mixpanel, where we look at the events, keeps this much of a property.
        // See https://docs.mixpanel.com/docs/data-structure/property-reference/data-type
        private const int kMaxBytesOfProperty = 255;
        private const string kUnknown = "unknown";
        private const string kOther = "other";

        // What the AI can report about a request. ConnectMyAi.GetWordsForSidebar tells it when to use which.
        private static readonly string[] kHelpedValues = { "yes", "partly", "no", "not-a-request" };

        private const string kStartOfHelpedReport = "<!--helped";

        // An AI may add spaces, or mark the line as code. While the line is still arriving, it has no end.
        private static readonly Regex kHelpedReport = new Regex(
            @"\s*`*<!--\s*helped\b\s*[:=]?\s*(?<value>[^\n]*?)\s*(-->`*|(?=\n)|$)",
            RegexOptions.IgnoreCase
        );

        /// <summary>
        /// Remove from something that the AI says the line that tells Bloom whether the AI could help,
        /// which the person must never see. The text can be incomplete, and so can that line.
        /// </summary>
        /// <param name="helped">one of kHelpedValues, "unknown" if the line says something else, or null
        /// if there is no such line</param>
        public static string RemoveHelpedReport(string text, out string helped)
        {
            helped = null;
            var reports = kHelpedReport.Matches(text);
            if (reports.Any())
            {
                var value = reports.Last().Groups["value"].Value;
                helped =
                    kHelpedValues.FirstOrDefault(v =>
                        v.Equals(value, StringComparison.OrdinalIgnoreCase)
                    ) ?? kUnknown;
                text = kHelpedReport.Replace(text, "").TrimEnd();
            }
            // It may be the beginning of the line that is arriving.
            var start = text.LastIndexOf('<');
            if (
                start >= 0
                && kStartOfHelpedReport.StartsWith(
                    text.Substring(start).Replace(" ", ""),
                    StringComparison.OrdinalIgnoreCase
                )
            )
                text = text.Substring(0, start).TrimEnd();
            return text;
        }

        /// <summary>The properties of the event for a request that has ended.</summary>
        /// <param name="outcome">"finished", "failed" or "stopped"</param>
        /// <param name="problemCategory">if it failed, from CategorizeProblem or "program-ended"</param>
        /// <param name="helped">from RemoveHelpedReport; null if the AI reported nothing</param>
        public static Dictionary<string, string> GetRequestProperties(
            string outcome,
            string problemCategory,
            string helped,
            AiWork work,
            Subscription subscription
        )
        {
            var properties = GetPropertiesOfWork(work, subscription);
            properties["outcome"] = outcome;
            properties["helped"] = helped ?? kUnknown;
            if (outcome == "failed")
                properties["problem"] = problemCategory;
            // Personal details first, since one could lie across two pieces.
            var pieces = SplitToFit(PersonalDetails.Remove(work.Typed));
            for (var i = 0; i < pieces.Count; i++)
                properties[RequestTextProperties[i]] = pieces[i];
            properties["requestLength"] = work.Typed.Length.ToString();
            properties["pictureCount"] = work.PictureCount.ToString();
            return properties;
        }

        /// <summary>
        /// Split a text into the pieces that fit into properties, without cutting a letter apart. What does
        /// not fit into the last one is left out.
        /// </summary>
        private static List<string> SplitToFit(string text)
        {
            var pieces = new List<string>();
            var piece = new StringBuilder();
            var bytes = 0;
            var letters = StringInfo.GetTextElementEnumerator(text);
            while (letters.MoveNext())
            {
                var letter = letters.GetTextElement();
                var more = Encoding.UTF8.GetByteCount(letter);
                if (bytes + more > kMaxBytesOfProperty)
                {
                    pieces.Add(piece.ToString());
                    if (pieces.Count == RequestTextProperties.Count)
                        return pieces;
                    piece.Clear();
                    bytes = 0;
                }
                piece.Append(letter);
                bytes += more;
            }
            pieces.Add(piece.ToString());
            return pieces;
        }

        /// <summary>
        /// Which request an event is about, which AI got it, and which subscriptions the person has.
        /// </summary>
        public static Dictionary<string, string> GetPropertiesOfWork(
            AiWork work,
            Subscription subscription
        ) =>
            new Dictionary<string, string>
            {
                ["requestId"] = work.RequestId,
                ["conversationId"] = work.ConversationId,
                ["aiApp"] = work.App,
                ["model"] = CleanModel(work.Model),
                ["aiPlan"] = CleanPlan(work.Plan),
                ["subscriptionTier"] = GetTier(subscription),
            };

        /// <summary>The properties of the event for the person saying how they like an answer.</summary>
        /// <param name="feeling">"happy" or "sad"</param>
        public static Dictionary<string, string> GetFeedbackProperties(
            string feeling,
            AiWork work,
            Subscription subscription
        )
        {
            var properties = GetPropertiesOfWork(work, subscription);
            properties["feeling"] = feeling;
            return properties;
        }

        /// <summary>The properties of the event for the person opening the sidebar.</summary>
        /// <param name="chosenApp">the id of the AI that they use, or empty</param>
        /// <param name="readiness">from DescribeReadiness</param>
        public static Dictionary<string, string> GetOpenProperties(
            string chosenApp,
            string readiness,
            Subscription subscription
        ) =>
            new Dictionary<string, string>
            {
                ["aiApp"] = string.IsNullOrEmpty(chosenApp) ? "none" : GetAppName(chosenApp),
                ["readiness"] = readiness,
                ["subscriptionTier"] = GetTier(subscription),
            };

        /// <summary>
        /// Say how far the person is from being able to talk with an AI, as far as Bloom knows without
        /// running an AI program to find out.
        /// </summary>
        /// <param name="status">see AiChatApi._status</param>
        /// <param name="chosenApp">the id of the AI that the person uses, or empty</param>
        /// <param name="isInstalled">tells whether the AI with this id is on this computer</param>
        /// <param name="signedOut">the ids of the AIs that we know nobody to be signed in to</param>
        public static string DescribeReadiness(
            bool inTeamCollection,
            bool subscriptionIncludesIt,
            string status,
            string chosenApp,
            Func<string, bool> isInstalled,
            ICollection<string> signedOut
        )
        {
            if (inTeamCollection)
                return "team-collection";
            if (!subscriptionIncludesIt)
                return "no-subscription";
            var hasChosen = !string.IsNullOrEmpty(chosenApp);
            var installed = (hasChosen ? new[] { chosenApp } : new[] { "claude", "codex" })
                .Where(isInstalled)
                .ToList();
            if (!installed.Any())
                return "not-installed";
            if (installed.All(signedOut.Contains))
                return "not-signed-in";
            if (!hasChosen)
                return "not-chosen";
            // Otherwise we are about to start it, and it may turn out that nobody is signed in.
            return status == "idle" || status == "working" || status == "undoing"
                ? "ready"
                : "installed";
        }

        /// <summary>
        /// Find out from an AI program's error message what kind of problem it is.
        /// </summary>
        public static string CategorizeProblem(string problem)
        {
            bool Has(string pattern) => Regex.IsMatch(problem, pattern, RegexOptions.IgnoreCase);
            if (Has(@"\blimit\b|\bcredits?\b|\bquota\b"))
                return "usage-limit";
            if (Has(@"\b(logg?|sign)(ed)?[ -]?in\b|authenticat|\b401\b|\boauth\b"))
                return "not-signed-in";
            if (Has(@"overloaded|\b5\d\d\b"))
                return "ai-service";
            if (Has(@"\bconnect|\bnetwork\b|\boffline\b|\btimed? ?out\b|ENOTFOUND|ECONN"))
                return "no-connection";
            return kOther;
        }

        /// <summary>
        /// The name for an AI in an event. Everything but "codex" means Claude, as it does in the chat.
        /// </summary>
        /// <param name="id">see AiAssistantInfo.id</param>
        public static string GetAppName(string id) => id == "codex" ? "chatgpt" : "claude";

        private static string GetTier(Subscription subscription) => subscription.Tier.ToString();

        // The makers add models all the time, so we cannot list them. This keeps out paths, addresses and
        // the ids of cloud accounts, which all have a character that is not allowed here.
        private static string CleanModel(string model)
        {
            if (string.IsNullOrEmpty(model))
                return kUnknown;
            return Regex.IsMatch(model, @"^[a-z0-9.\-\[\]]{1,50}$", RegexOptions.IgnoreCase)
                ? model
                : kOther;
        }

        private static readonly string[] kPlans =
        {
            "free",
            "go",
            "plus",
            "pro",
            "prolite",
            "max",
            "team",
            "business",
            "enterprise",
            "edu",
        };

        /// <param name="plan">such as "Claude Team" or "plus"</param>
        private static string CleanPlan(string plan)
        {
            if (string.IsNullOrEmpty(plan))
                return kUnknown;
            var name = Regex.Replace(plan, "^claude ", "", RegexOptions.IgnoreCase);
            return kPlans.FirstOrDefault(p => p.Equals(name, StringComparison.OrdinalIgnoreCase))
                ?? kOther;
        }
    }
}
