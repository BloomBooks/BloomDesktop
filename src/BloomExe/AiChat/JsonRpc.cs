using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>Makes the messages of JSON-RPC. See https://www.jsonrpc.org/specification.</summary>
    internal static class JsonRpc
    {
        private const int kMethodNotFound = -32601;

        /// <summary>How the programs want to know who we are.</summary>
        public static JObject ClientInfo =>
            new JObject
            {
                ["name"] = "bloom",
                ["title"] = "Bloom",
                ["version"] = Shell.GetShortVersionInfo(),
            };

        public static JObject MakeRequest(int id, string method, JObject parameters)
        {
            var request = MakeNotification(method, parameters);
            request["id"] = id;
            return request;
        }

        /// <param name="parameters">null if it needs none</param>
        public static JObject MakeNotification(string method, JObject parameters = null)
        {
            var notification = new JObject { ["jsonrpc"] = "2.0", ["method"] = method };
            if (parameters != null)
                notification["params"] = parameters;
            return notification;
        }

        public static JObject MakeReply(JToken id, JObject result) =>
            MakeAnswer(id, "result", result);

        /// <summary>The answer to a request for something that we do not do.</summary>
        public static JObject MakeRefusal(JToken id, string message) =>
            MakeAnswer(
                id,
                "error",
                new JObject { ["code"] = kMethodNotFound, ["message"] = message }
            );

        private static JObject MakeAnswer(JToken id, string kind, JObject content) =>
            new JObject
            {
                ["jsonrpc"] = "2.0",
                ["id"] = id,
                [kind] = content,
            };
    }
}
