using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bloom.AiImagePlans
{
    // What Bloom and the AI Image Editor say to each other about plans. The names of the members are those of the JSON.
    // They must match lib/subscriptionHost.ts and lib/httpSubscriptionHost.ts of bloom-ai-image-tools, which explain them.
    // That app calls the plans "subscriptions"; here they are "plans", because a subscription is something else in Bloom.

    /// <summary>The ids of the plans.</summary>
    public static class PlanId
    {
        public const string ChatGpt = "chatgpt";
        public const string Google = "google";
    }

    /// <summary>The states that a plan can be in.</summary>
    public static class PlanState
    {
        public const string Checking = "checking";
        public const string NotInstalled = "not-installed";
        public const string Installing = "installing";
        public const string SignedOut = "signed-out";
        public const string SigningIn = "signing-in";
        public const string Ready = "ready";
        public const string Error = "error";
    }

    /// <summary>The kinds of failure that the AI Image Editor has words for.</summary>
    public static class PlanErrorCode
    {
        public const string NotInstalled = "not-installed";
        public const string NotSignedIn = "not-signed-in";
        public const string NotIncludedInPlan = "not-included-in-plan";
        public const string LimitReached = "limit-reached";
        public const string BadInput = "bad-input";
        public const string NoImage = "no-image";
        public const string Busy = "busy";
        public const string Timeout = "timeout";
        public const string Failed = "failed";
    }

    /// <summary>The steps that can go wrong before an image can be made.</summary>
    public static class PlanStep
    {
        public const string Check = "check";
        public const string Install = "install";
        public const string SignIn = "sign-in";
    }

    /// <summary>One of the plan's limits, as the company's program reports it.</summary>
    public class PlanLimit
    {
        public string name;
        public double usedPercent;
        public int? periodMinutes;

        /// <summary>In milliseconds since 1970.</summary>
        public long? resetsAt;
    }

    /// <summary>
    /// The account that is signed in. It goes to the AI Image Editor for the person to see, and nowhere else: never to the
    /// log.
    /// </summary>
    public class PlanAccount
    {
        public string email;
        public string plan;
        public string workspaceName;
    }

    /// <summary>What went wrong, as the AI Image Editor is told.</summary>
    public class PlanFailure
    {
        public string code;

        /// <summary>In English. The AI Image Editor has translated text for most codes, and shows this for the others.
        /// </summary>
        public string message;

        /// <summary>What the program printed, with PlanText.Redact applied.</summary>
        public string details;

        /// <summary>For LimitReached: when images can be made again, in milliseconds since 1970.</summary>
        public long? resetsAt;

        /// <summary>For the error of a PlanStatus: one of PlanStep.</summary>
        public string during;
    }

    /// <summary>
    /// How one plan stands. It is never changed once it is in use, but replaced, because several threads read it.
    /// </summary>
    public class PlanStatus
    {
        public string providerId;
        public string state;
        public bool canInstall;
        public string[] log;
        public long? downloadedBytes;
        public string signInUrl;
        public List<PlanLimit> usage;
        public PlanAccount account;
        public bool? isRefreshing;
        public PlanFailure error;

        /// <summary>A copy to change and put in the place of this one.</summary>
        public PlanStatus Clone() => (PlanStatus)MemberwiseClone();
    }

    /// <summary>The answer to a question about an image that was asked for.</summary>
    public class PlanImageAnswer
    {
        public const string Running = "running";
        public const string Done = "done";
        public const string Failed = "failed";

        public string state;

        /// <summary>A data URL.</summary>
        public string image;
        public PlanFailure error;
    }

    /// <summary>A request for one image, as the AI Image Editor sends it.</summary>
    public class PlanImageRequest
    {
        public string providerId;

        /// <summary>Goes to the image model as it is.</summary>
        public string prompt;

        /// <summary>Data URLs. The image that is being edited comes first.</summary>
        public string[] images;

        /// <summary>Such as "16:9", or null when the image model is to choose the shape.</summary>
        public string aspectRatio;
    }

    /// <summary>A failure that the AI Image Editor is told about.</summary>
    public class PlanException : ApplicationException
    {
        public readonly PlanFailure Failure;

        /// <param name="code">one of PlanErrorCode</param>
        /// <param name="message">see PlanFailure.message</param>
        /// <param name="details">What a program printed. PlanText.Redact is applied here, but whoever shortens it must do
        /// that before, because a part of an email or a token would not be found.</param>
        /// <param name="resetsAt">see PlanFailure.resetsAt</param>
        public PlanException(
            string code,
            string message,
            string details = null,
            long? resetsAt = null
        )
            : base(message)
        {
            Failure = new PlanFailure
            {
                code = code,
                message = message,
                details = details == null ? null : PlanText.Redact(details),
                resetsAt = resetsAt,
            };
        }

        /// <summary>What to tell the AI Image Editor about any exception.</summary>
        public static PlanFailure Describe(Exception e) =>
            e is PlanException planException
                ? planException.Failure
                : new PlanFailure
                {
                    code = PlanErrorCode.Failed,
                    message = PlanText.Redact(e.Message),
                };
    }

    /// <summary>Reads and writes the JSON of the AI Image Editor and of the companies' programs.</summary>
    internal static class PlanJson
    {
        /// <summary>
        /// Read an object. Throws JsonException when the text is something else. Text that looks like a date stays text,
        /// because a prompt must not change.
        /// </summary>
        public static JObject Parse(string text)
        {
            using var reader = new JsonTextReader(new StringReader(text))
            {
                DateParseHandling = DateParseHandling.None,
            };
            return JObject.Load(reader);
        }

        /// <summary>Read an object, or return null when the text is something else.</summary>
        public static JObject ParseOrNull(string text)
        {
            try
            {
                return Parse(text ?? "");
            }
            catch (JsonException)
            {
                return null;
            }
        }

        /// <summary>Read a text, or return null when there is none or something else is in its place.</summary>
        public static string ReadText(JToken token) => token is JValue value ? (string)value : null;

        /// <summary>Write an object on one line, without the members that are null.</summary>
        public static string Write(object value) =>
            JsonConvert.SerializeObject(
                value,
                Formatting.None,
                new JsonSerializerSettings { NullValueHandling = NullValueHandling.Ignore }
            );
    }
}
