using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using Bloom.AiChat;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.Utils
{
    /// <summary>What a service said about a key. It never holds the key.</summary>
    public class ServiceKeyCheck
    {
        /// <summary>
        /// "wrongKey" if the service does not accept the key, "unreachable" if we could not ask it, or null if the key is good.
        /// </summary>
        public string problem;

        /// <summary>
        /// What is left to use, for the {0} of <see cref="OnlineService.creditLeft"/>, or null if the service did not say.
        /// </summary>
        public string amountLeft;
    }

    /// <summary>One thing that the person does to get a key.</summary>
    public class OnlineServiceStep
    {
        /// <summary>In English. The part in [brackets] is the link.</summary>
        public string text;
        public string url;
    }

    /// <summary>
    /// A service that Bloom uses with a key of the person's own. <see cref="All"/> describes each of them, and the front end
    /// shows what it finds there, so a new service needs nothing but its description, and its texts in the XLF.
    ///
    /// The front end looks up the texts in the XLF as OnlineServices.{id}.Purpose, OnlineServices.{id}.CreditLeft,
    /// and OnlineServices.{id}.Step1, Step2 and so on.
    /// </summary>
    public class OnlineService
    {
        public string id;

        /// <summary>The name of the key in <see cref="ServiceKeyStore"/>.</summary>
        [JsonIgnore]
        public string StoredName;

        /// <summary>
        /// Nothing in Bloom uses this service yet, so only developers see it.
        /// </summary>
        [JsonIgnore]
        public bool IsOnlyForDevelopers;

        /// <summary>The service's own name, which is the same in every language.</summary>
        public string name;

        /// <summary>A URL that holds the picture itself, because Bloom must work without the internet.</summary>
        public string logo;

        /// <summary>What Bloom uses it for, and whether one pays.</summary>
        public string purpose;

        /// <summary>How to say what is left, such as "{0} characters left".</summary>
        public string creditLeft;

        /// <summary>How to get a key. After these, the front end adds the step to paste it.</summary>
        public OnlineServiceStep[] steps;

        /// <summary>
        /// Ask the service about a key, with a request that costs nothing. It may throw what <see cref="Check"/> catches.
        /// </summary>
        [JsonIgnore]
        public Func<string, Task<ServiceKeyCheck>> AskAboutKey;

        /// <summary>Every service, in the order in which we show them.</summary>
        public static readonly IReadOnlyList<OnlineService> All = new[]
        {
            new OnlineService
            {
                id = "OpenRouter",
                StoredName = ServiceKeyStore.kOpenRouterName,
                name = "OpenRouter",
                logo =
                    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 3.87 24 16.96' fill='%237624F4' fill-rule='evenodd'%3E%3Cpath d='M18.654 3.87a5.087 5.087 0 110 10.174L23.7 19.09c.64.641.187 1.737-.72 1.737H8.48a8.479 8.479 0 010-16.958h10.175zM8.479 7.26a5.087 5.087 0 100 10.176 5.087 5.087 0 000-10.175z'/%3E%3C/svg%3E",
                purpose =
                    "Makes and changes pictures with AI. It can also run the AI Assistant. You buy credit first, and each use takes a little of it.",
                creditLeft = "{0} left",
                steps = new[]
                {
                    new OnlineServiceStep
                    {
                        text = "Sign in to OpenRouter, or make an account, and [buy some credit].",
                        url = "https://openrouter.ai/settings/credits",
                    },
                    new OnlineServiceStep
                    {
                        text =
                            "On the page [API Keys], make a new key for Bloom. We suggest that you give it a spending limit.",
                        url = "https://openrouter.ai/settings/keys",
                    },
                },
                AskAboutKey = AskOpenRouter,
            },
            new OnlineService
            {
                id = "ElevenLabs",
                StoredName = "EL",
                IsOnlyForDevelopers = true,
                name = "ElevenLabs",
                logo =
                    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4.6035 0v24h4.9317V0zm9.8613 0v24h4.9317V0z'/%3E%3C/svg%3E",
                purpose =
                    "Reads books aloud with voices made by AI. Each month you can use a little for free, and pay for more.",
                creditLeft = "{0} credits left",
                steps = new[]
                {
                    new OnlineServiceStep
                    {
                        text = "Sign in to [ElevenLabs], or make an account.",
                        url = "https://elevenlabs.io/app",
                    },
                    // To make speech, with or without timestamps, a restricted key needs "Text to Speech". Without "User",
                    // it works, but we cannot see what is left.
                    new OnlineServiceStep
                    {
                        text =
                            "On the page [API Keys], make a new key for Bloom. If you restrict the key, give it access to “Text to Speech” and “User”.",
                        url = "https://elevenlabs.io/app/developers/api-keys",
                    },
                },
                AskAboutKey = AskElevenLabs,
            },
            new OnlineService
            {
                id = "DeepL",
                StoredName = "DL",
                IsOnlyForDevelopers = true,
                name = "DeepL",
                logo =
                    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAACXBIWXMAAAsTAAALEwEAmpwYAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAOdEVYdFNvZnR3YXJlAEZpZ21hnrGWYwAAARhJREFUeAG1lIENgjAQRX+MAzgCbsAGMAIbyAboBOIGboAb4AbECXADdALcAO9CEdK0cBT8yQuQ0PvN9fcAuSKiUhywokKiIBqNkvCwQDviaiisk7kYHYlaULyjUmsmFaqfG0dGzydeUFjnZ7IZGAQW4yfaHqeQKzQZ2MS9fRMX4oWZkhhE6ukTJxeTThnkhxir9xLmUGSuBkMjX63j+1LbDCQtMslDH4oP2iAYtcV8ccEUfVL2g3cnAy54Q3vYd+JBJKpoNLVYGlNOz1595xjZsYtBJw/CeWNTCHNiOCG86wqyhPH/0dgu58RVp4BwdAeYN1VL2GfZqOIJI25HgoXyYG/b4uK6UQ7L3F9TMfq2/cWg0xmCC/cFAYS4WXqkl2cAAAAASUVORK5CYII=",
                purpose =
                    "Translates between many of the world’s larger languages. Each month you can translate some text for free, and pay for more.",
                creditLeft = "{0} characters left",
                steps = new[]
                {
                    new OnlineServiceStep
                    {
                        text =
                            "Make an account for the [DeepL API]. An account for the DeepL Translator does not work here.",
                        url = "https://www.deepl.com/pro-api#api-pricing",
                    },
                    new OnlineServiceStep
                    {
                        text = "On the page [API Keys], make a new key for Bloom.",
                        url = "https://www.deepl.com/your-account/keys",
                    },
                },
                AskAboutKey = AskDeepL,
            },
        };

        /// <summary>Tests replace it.</summary>
        internal static HttpClient HttpClient = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(15),
        };

        /// <summary>The services to show in this Bloom.</summary>
        public static IEnumerable<OnlineService> GetOffered(bool isDeveloperBuild) =>
            All.Where(service => isDeveloperBuild || !service.IsOnlyForDevelopers);

        /// <summary>Find out whether the service accepts the key, and what is left. This costs nothing.</summary>
        public async Task<ServiceKeyCheck> Check(string key)
        {
            // Nothing else can be sent. It also catches a person who pastes something else that they have copied.
            if (string.IsNullOrEmpty(key) || key.Any(c => c <= ' ' || c > '~'))
                return new ServiceKeyCheck { problem = "wrongKey" };
            try
            {
                return await AskAboutKey(key);
            }
            catch (FormatException)
            {
                // It cannot stand in a header, such as "abc,def". The exception's message has the key, so it may not go on to
                // the log or a problem report.
                return new ServiceKeyCheck { problem = "wrongKey" };
            }
            catch (Exception e)
                when (e is HttpRequestException or OperationCanceledException or JsonException)
            {
                // Only the type, so that nothing about the key can get into the log.
                Logger.WriteEvent("Could not ask {0} about a key: {1}", name, e.GetType());
                return new ServiceKeyCheck { problem = "unreachable" };
            }
        }

        private static async Task<ServiceKeyCheck> AskOpenRouter(string key)
        {
            var credit = await OpenRouterClient.GetCredit(key);
            var left = credit.RunsOutFirst == "key" ? credit.keyLeft : credit.accountLeft;
            return new ServiceKeyCheck
            {
                problem = credit.problem,
                amountLeft =
                    left == null
                        ? null
                        // An account can owe a little.
                        : "US$" + Math.Max(0, left.Value).ToString("N2", UserCulture.Current),
            };
        }

        // See https://elevenlabs.io/docs/api-reference/user/subscription/get
        private static async Task<ServiceKeyCheck> AskElevenLabs(string key)
        {
            var (status, reply) = await Get(
                "https://api.elevenlabs.io/v1/user/subscription",
                "xi-api-key",
                key
            );
            // The key is good, but may not see the account. The documentation has the second of these, with status 403. In
            // practice, people get the first, with status 401.
            if (
                (string)reply.SelectToken("detail.status") == "missing_permissions"
                || (string)reply.SelectToken("detail.code") == "insufficient_permissions"
            )
                return new ServiceKeyCheck();
            return DescribeCharacters(status, reply);
        }

        // See https://developers.deepl.com/api-reference/usage-and-quota
        private static Task<ServiceKeyCheck> AskDeepL(string key) =>
            AskDeepL(
                key,
                key.EndsWith(":fx", StringComparison.Ordinal)
                    ? "api-free.deepl.com"
                    : "api.deepl.com"
            );

        private static async Task<ServiceKeyCheck> AskDeepL(string key, string host)
        {
            var (status, reply) = await Get(
                $"https://{host}/v2/usage",
                "Authorization",
                "DeepL-Auth-Key " + key
            );
            return DescribeCharacters(status, reply);
        }

        /// <summary>ElevenLabs and DeepL use the same names for what is used, and for the limit.</summary>
        private static ServiceKeyCheck DescribeCharacters(HttpStatusCode status, JObject reply)
        {
            if (status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                return new ServiceKeyCheck { problem = "wrongKey" };
            if (status != HttpStatusCode.OK)
                return new ServiceKeyCheck { problem = "unreachable" };
            var left = (long?)reply["character_limit"] - (long?)reply["character_count"];
            return new ServiceKeyCheck
            {
                amountLeft =
                    left == null
                        ? null
                        : Math.Max(0, left.Value).ToString("N0", UserCulture.Current),
            };
        }

        /// <summary>Send a GET request with the key in a header. The reply is empty if it is a refusal without JSON.</summary>
        private static async Task<(HttpStatusCode status, JObject reply)> Get(
            string url,
            string header,
            string value
        )
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Add(header, value);
            using var response = await HttpClient.SendAsync(request);
            var content = await response.Content.ReadAsStringAsync();
            try
            {
                return (response.StatusCode, JObject.Parse(content));
            }
            catch (JsonException) when (!response.IsSuccessStatusCode)
            {
                return (response.StatusCode, new JObject());
            }
        }
    }
}
