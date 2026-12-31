using System.Collections.Generic;

namespace Bloom.AiChat
{
    /// <summary>One thing in the chat, in the form that the sidebar shows (see aiChatConversation.ts).</summary>
    public class AiChatMessage
    {
        public string id;

        /// <summary>"person", "assistant", "permission", "problem", or "note" for news from Bloom</summary>
        public string kind;
        public string text;

        /// <summary>The files of the pictures that the person pasted.</summary>
        public List<string> images = new List<string>();

        /// <summary>
        /// For a report of finished work that the person can undo: "available", "undoing", "undone", or
        /// "changedSince" when they changed one of the same books afterwards, so that we must ask.
        /// Null if there is nothing to undo.
        /// </summary>
        public string undo;

        /// <summary>
        /// For the answer to a request: "happy" or "sad" when the person has said so, "offered" when they
        /// can. Otherwise null.
        /// </summary>
        public string feedback;

        /// <summary>
        /// For the answer to a request: how much of the person's plan for a week it used, such as "1.3%". Null if we do not
        /// know. See AiUsageLimit.DescribeUseOfWeek.
        /// </summary>
        public string usedOfWeek;

        /// <summary>
        /// For kind "assistant": how the AI did what it did from this message to its next one. Null if we do not know, as in
        /// a chat from before Bloom recorded this.
        /// </summary>
        public AiHow how;

        /// <summary>
        /// For the last message of a round: the file of a picture of the page that the Edit tab showed then, for a saved
        /// transcript. Null if it showed none.
        /// </summary>
        public string pagePicture;

        /// <summary>For kind "permission": what exactly it would do, such as a command.</summary>
        public string details;

        /// <summary>For kind "permission": "asking", "allowed" or "refused".</summary>
        public string answer;

        /// <summary>The snapshot that was the latest one before the work that this reports.</summary>
        public int SnapshotBefore;

        /// <summary>The conversation whose AI did that work. See BookLock.ChatId.</summary>
        public string ChatId;

        /// <summary>The request that this answers, if there is feedback or undo.</summary>
        public AiWork Work;
    }
}
