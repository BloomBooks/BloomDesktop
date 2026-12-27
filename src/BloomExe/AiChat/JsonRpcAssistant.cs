using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// A conversation with a program that uses JSON-RPC, in which both sides can ask the other for something. What
    /// they ask is different for each program.
    /// </summary>
    public abstract class JsonRpcAssistant : AiAssistant
    {
        /// <summary>The id of the first request, which says who we are.</summary>
        protected const int kInitializeRequest = 0;

        protected string CollectionFolder { get; private set; }
        protected string WorkFolder { get; private set; }

        // A program can use its ids again when it goes on with an old conversation, of which the chat shows what they stood
        // for before.
        protected readonly string IdPrefix = Guid.NewGuid() + "-";

        // The text so far of each thing that the AI is saying, by its id.
        private readonly Dictionary<string, string> _texts = new Dictionary<string, string>();

        protected JsonRpcAssistant(AiProgram program, IAiAssistantListener listener)
            : base(program, listener) { }

        /// <summary>The parameters of the first request.</summary>
        protected abstract JObject Introduction { get; }

        protected override void OnStarted(string collectionFolder, string workFolder)
        {
            CollectionFolder = collectionFolder;
            WorkFolder = workFolder;
            Request(kInitializeRequest, "initialize", Introduction);
        }

        /// <summary>Ask the program for something. HandleResult or HandleError gets the reply, with this id.</summary>
        protected void Request(int id, string method, JObject parameters) =>
            Write(JsonRpc.MakeRequest(id, method, parameters));

        /// <summary>Tell the program something that it does not reply to.</summary>
        protected void Notify(string method, JObject parameters = null) =>
            Write(JsonRpc.MakeNotification(method, parameters));

        /// <summary>Answer something that the program asked.</summary>
        /// <param name="id">in the form (number or string) that the program used</param>
        protected void Reply(JToken id, JObject result) => Write(JsonRpc.MakeReply(id, result));

        protected override void HandleOutput(JObject line)
        {
            var method = (string)line["method"];
            var id = line["id"];
            var parameters = line["params"] as JObject;
            if (method == null)
            {
                if (line["error"] is JObject error)
                    HandleError((int)id, error);
                else
                    HandleResult((int)id, line["result"] as JObject);
            }
            else if (id == null)
                HandleNotification(method, parameters);
            else if (!HandleRequest(id, method, parameters))
                // The program waits for an answer to everything that it asks.
                Write(JsonRpc.MakeRefusal(id, "Bloom does not support " + method));
        }

        /// <summary>Handle the program's reply to one of our requests.</summary>
        protected abstract void HandleResult(int id, JObject result);

        /// <summary>Handle the program's refusal of one of our requests.</summary>
        protected abstract void HandleError(int id, JObject error);

        /// <summary>
        /// Handle a question that the program waits for us to answer. Returns false if we do not know it.
        /// </summary>
        protected abstract bool HandleRequest(JToken id, string method, JObject parameters);

        /// <summary>Handle news of what the program is doing.</summary>
        protected abstract void HandleNotification(string method, JObject parameters);

        /// <summary>The AI has said a bit more of the text with this id.</summary>
        protected void AddToText(string textId, string more)
        {
            _texts[textId] = _texts.GetValueOrDefault(textId, "") + more;
            Listener.OnText(this, IdPrefix + textId, _texts[textId]);
        }

        /// <summary>The AI will add nothing to what it has said so far.</summary>
        protected void ForgetTexts() => _texts.Clear();
    }
}
