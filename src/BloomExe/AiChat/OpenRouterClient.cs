using System;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// What is left for an OpenRouter key, in dollars. Two things can stop the work: the limit that the person set on the
    /// key, and the credit of their whole account, which all of its keys share. Bloom's AI Image Editor shows the
    /// same two, with the same words.
    /// </summary>
    public class OpenRouterCredit
    {
        /// <summary>
        /// "wrongKey" if OpenRouter does not accept the key, "unreachable" if we could not ask, or null.
        /// </summary>
        public string problem;

        /// <summary>Null if the key has no limit.</summary>
        public double? keyLimit;
        public double? keyLeft;

        /// <summary>"daily", "weekly" or "monthly" if the key's limit starts over, or null.</summary>
        public string keyReset;

        /// <summary>Null if OpenRouter does not let this key see it.</summary>
        public double? accountTotal;
        public double? accountLeft;

        /// <summary>
        /// Which of the two stops the work first: "key" or "account". It is the one with less money left, however much of it
        /// is used. Null if we know of neither.
        /// </summary>
        [JsonProperty("runsOutFirst")]
        public string RunsOutFirst
        {
            get
            {
                if (keyLeft == null && accountLeft == null)
                    return null;
                return accountLeft == null || keyLeft <= accountLeft ? "key" : "account";
            }
        }

        /// <summary>Whether that one has nothing left.</summary>
        [JsonProperty("isUsedUp")]
        public bool IsUsedUp => (RunsOutFirst == "key" ? keyLeft : accountLeft) <= 0;
    }

    /// <summary>Asks OpenRouter about a key. See https://openrouter.ai/docs/api-reference/limits.</summary>
    public static class OpenRouterClient
    {
        /// <summary>Tests replace it.</summary>
        internal static string BaseUrl = "https://openrouter.ai/api/v1";

        /// <summary>Tests replace it.</summary>
        internal static HttpClient HttpClient = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(15),
        };

        /// <summary>Find out whether OpenRouter accepts the key, and what is left. This costs nothing.</summary>
        public static async Task<OpenRouterCredit> GetCredit(string key)
        {
            try
            {
                var keyReply = Get("key", key);
                var accountReply = Get("credits", key);
                // Wait for both even if one fails, so that no request goes on after we have returned.
                await Task.WhenAll(keyReply, accountReply);
                var (status, about) = await keyReply;
                // It does not let every key see the credit of the account.
                var (_, account) = await accountReply;
                if (status == HttpStatusCode.Unauthorized)
                    return new OpenRouterCredit { problem = "wrongKey" };
                if (about == null)
                    return new OpenRouterCredit { problem = "unreachable" };
                return new OpenRouterCredit
                {
                    keyLimit = (double?)about["limit"],
                    keyLeft = (double?)about["limit_remaining"],
                    keyReset = (string)about["limit_reset"],
                    accountTotal = (double?)account?["total_credits"],
                    accountLeft =
                        (double?)account?["total_credits"] - (double?)account?["total_usage"],
                };
            }
            catch (Exception e)
                when (e
                        is HttpRequestException
                            or OperationCanceledException
                            or JsonException
                            // A key that a header cannot hold, such as one with a letter that is not ASCII.
                            or FormatException
                )
            {
                Logger.WriteEvent(
                    "AI chat could not ask OpenRouter for its credit: {0}",
                    e.GetType()
                );
                return new OpenRouterCredit
                {
                    problem = e is FormatException ? "wrongKey" : "unreachable",
                };
            }
        }

        /// <summary>Get something about the key. The data is null if OpenRouter refuses.</summary>
        private static async Task<(HttpStatusCode status, JObject data)> Get(
            string what,
            string key
        )
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"{BaseUrl}/{what}");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            using var response = await HttpClient.SendAsync(request);
            return (
                response.StatusCode,
                response.IsSuccessStatusCode
                    ? JObject.Parse(await response.Content.ReadAsStringAsync())["data"] as JObject
                    : null
            );
        }
    }
}
