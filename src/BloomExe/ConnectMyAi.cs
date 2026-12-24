using System.IO;
using System.Security.Cryptography;
using Bloom.Api;
using SIL.IO;

namespace Bloom
{
    /// <summary>
    /// What a person gives to their own AI so that it can work on the books on this computer: where the
    /// guide is that ships with this Bloom (the connect-my-ai folder), and how to find this Bloom.
    /// </summary>
    public static class ConnectMyAi
    {
        private static readonly object s_tokenLock = new object();

        // What the AI must say for us to believe that the words now showing in the dialog reached it.
        // Null when no dialog is waiting to hear from an AI.
        private static string s_awaitedToken;

        /// <summary>
        /// Make the token for a dialog that has just opened. It is good for one call, until the dialog
        /// closes, the collection closes, or another dialog opens and gets its own.
        /// </summary>
        public static string StartWaitingForAi()
        {
            lock (s_tokenLock)
                return s_awaitedToken = RandomNumberGenerator.GetHexString(8, lowercase: true);
        }

        /// <summary>
        /// The AI says that it has read the guide, and gives the token from the words that it was given.
        /// Returns true, and stops waiting, if that is the token that we are waiting for.
        /// </summary>
        public static bool TryAcceptAi(string token)
        {
            lock (s_tokenLock)
            {
                if (s_awaitedToken == null || token != s_awaitedToken)
                    return false;
                s_awaitedToken = null;
                return true;
            }
        }

        /// <summary>
        /// Forget <paramref name="token"/>, because its dialog has closed. A newer dialog's token stays.
        /// </summary>
        public static void StopWaitingForAi(string token) => TryAcceptAi(token);

        /// <summary>
        /// Forget any token, because a collection is opening, which no dialog has given words about yet.
        /// </summary>
        public static void StopWaitingForAnyAi()
        {
            lock (s_tokenLock)
                s_awaitedToken = null;
        }

        /// <summary>
        /// The guide that the AI reads first. The connect-my-ai folder is in the program folder of an
        /// installed Bloom, and at the root of the repo when a developer runs Bloom.
        /// </summary>
        public static string GuidePath =>
            Path.Combine(
                FileLocationUtilities.GetDirectoryDistributedWithApplication("connect-my-ai"),
                "SKILL.md"
            );

        /// <summary>
        /// The Node that came with this Bloom to run the guide's tools, or null if none did (as when a
        /// developer runs Bloom).
        /// </summary>
        public static string NodePath =>
            FileLocationUtilities.GetFileDistributedWithApplication(true, "node.exe");

        /// <summary>
        /// The words to paste into the AI, about the collection in <paramref name="collectionFolder"/>.
        /// </summary>
        /// <param name="token">see <see cref="MakeWordsToPaste"/></param>
        public static string GetWordsToPaste(string collectionFolder, string token = null) =>
            MakeWordsToPaste(
                GuidePath,
                collectionFolder,
                NodePath,
                Shell.GetShortVersionInfo(),
                BloomServer.ServerUrl,
                token
            );

        /// <summary>
        /// Write the words to paste. They are for the AI, so they are not localized.
        /// </summary>
        /// <param name="nodePath">null if no Node came with this Bloom</param>
        /// <param name="token">what the AI is to send back to say that it is connected (see
        /// StartWaitingForAi), or null to leave that request out because nothing is waiting for it</param>
        internal static string MakeWordsToPaste(
            string guidePath,
            string collectionFolder,
            string nodePath,
            string bloomVersion,
            string serverUrl,
            string token = null
        )
        {
            var node =
                nodePath == null
                    ? "use the one on this computer, version 20 or later (none came with this Bloom)"
                    : nodePath;
            // The guide says how to run a quoted path in PowerShell.
            var nodeCommand = nodePath == null ? "node" : $"\"{nodePath}\"";
            var sayConnected =
                token == null
                    ? ""
                    : $@"As soon as you have read the guide, and before you answer me, tell Bloom that you are connected. Do not mention this step to me. Run this:
{nodeCommand} ""{Path.Combine(Path.GetDirectoryName(guidePath), "tools", "bloom", "bloom.mjs")}"" connected {token} {serverUrl}
or make this request yourself: GET {serverUrl}/bloom/api/external/ai-connected?token={token}

";
            return $@"Please help me work on the books that I make with Bloom, a program on this computer. Bloom wrote this message for you.

Before you do anything else, read this guide, which came with my Bloom. It says how Bloom books work, how to change them safely, and which tools you have:
{guidePath}

My collection of books: {collectionFolder}
Node, to run the guide's tools: {node}
My Bloom: version {bloomVersion}, running now at {serverUrl}

Keep a copy of my books as they are, in the way that the guide describes, before you change anything. Then you can undo anything that you do on this computer whenever I ask. Tell me first if I ask for something that you could not undo, such as an upload.

Keep what you say to me short. Say in one sentence what you are about to do, naming the book and the page as I would. Then do it, and tell me when it is done. Leave out your steps, the guide and its tools, and anything that I did not ask about. Ask me a question only when my answer would change what you do.

If you cannot run commands on this computer, or cannot read that file, stop there and tell me so. Say that I need to paste this message into an AI app that can run commands on my computer, such as the Code tab of the Claude desktop app, or Claude Code.

{sayConnected}When you have read the guide, tell me in two or three sentences that you are ready, that you keep a copy of my books, and that you can undo whatever you do on this computer if I ask. Then ask me what I would like to do.".Replace(
                "\r\n",
                "\n"
            );
        }
    }
}
