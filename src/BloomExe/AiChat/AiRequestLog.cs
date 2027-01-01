using System;
using System.Collections.Generic;
using System.Linq;
using Bloom.SubscriptionAndFeatures;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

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
        [JsonProperty]
        public readonly string RequestId = Guid.NewGuid().ToString();

        /// <summary>Also random. It connects the requests of one conversation.</summary>
        public readonly string ConversationId;

        /// <summary>What the person typed, without what Bloom added for the AI.</summary>
        public readonly string Typed;
        public readonly int PictureCount;

        /// <summary>"happy" or "sad" if the person said so about the answer, or null.</summary>
        public string Feeling;

        private readonly AiAssistant _assistant;

        /// <summary>See AiProgram.AnalyticsName.</summary>
        public readonly string App;
        public readonly string Model;

        /// <summary>
        /// Null until the AI program has told us, which for Codex can be after the work began.
        /// </summary>
        public string Plan
        {
            get => _assistant?.Plan ?? _savedPlan;
            set => _savedPlan = value;
        }
        private string _savedPlan;

        /// <summary>See AiAssistant.FindSessionFile. Null for a request from before the chat was opened again.</summary>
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
    /// What the person has asked for in one conversation, for analytics and for the developers. Not safe
    /// for several threads.
    /// </summary>
    [JsonObject(MemberSerialization.OptIn)]
    internal class AiRequestLog
    {
        /// <summary>See AiWork.ConversationId.</summary>
        [JsonProperty]
        public readonly string ConversationId = Guid.NewGuid().ToString();

        // See EndedConversation.secret.
        [JsonProperty]
        private readonly string _secret = EndedConversation.MakeSecret();

        [JsonProperty]
        private readonly List<AiWork> _requests = new List<AiWork>();

        // What the AI has reported about the latest one. See AiChatAnalytics.RemoveHelpedReport.
        private string _helped;

        // Whether there was a request since the developers could have the conversation.
        private bool _hasNewRequest;

        /// <summary>The latest request, or null before the first one.</summary>
        public AiWork Latest => _requests.LastOrDefault();

        /// <summary>Whether an AI is still at work on the latest request.</summary>
        public bool IsRequestUnderway { get; private set; }

        /// <summary>An AI gets this request now.</summary>
        public void Begin(AiWork request)
        {
            _requests.Add(request);
            IsRequestUnderway = true;
            _hasNewRequest = true;
            _helped = null;
        }

        /// <summary>The AI has reported whether it helped.</summary>
        public void NoteHelped(string helped) => _helped = helped;

        /// <summary>
        /// The latest request has ended. Returns the properties of the analytics event for that, or null
        /// if there is no request that had not ended.
        /// </summary>
        /// <param name="outcome">see AiChatAnalytics.GetRequestProperties, like problemCategory</param>
        public Dictionary<string, string> End(
            string outcome,
            string problemCategory,
            Subscription subscription
        )
        {
            if (!IsRequestUnderway)
                return null;
            IsRequestUnderway = false;
            return AiChatAnalytics.GetRequestProperties(
                outcome,
                problemCategory,
                _helped,
                Latest,
                subscription
            );
        }

        /// <summary>
        /// The conversation for the developers, or null if there was no request since the last time that we were asked, because
        /// then nobody has said anything new.
        /// </summary>
        public EndedConversation Describe(IEnumerable<AiChatMessage> messages)
        {
            if (!_hasNewRequest)
                return null;
            _hasNewRequest = false;
            return new EndedConversation
            {
                conversationId = ConversationId,
                secret = _secret,
                sessionFile = Latest.FindSessionFile(),
                messages = messages.ToList(),
                record = new JObject
                {
                    ["bloomVersion"] = Shell.GetShortVersionInfo(),
                    ["conversationId"] = ConversationId,
                    ["requests"] = new JArray(
                        _requests.Select(r => new JObject
                        {
                            ["requestId"] = r.RequestId,
                            ["aiApp"] = r.App,
                            ["model"] = r.Model,
                            ["feeling"] = r.Feeling,
                        })
                    ),
                },
            };
        }
    }
}
