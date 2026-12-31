using System.IO;
using Bloom.AiChat;
using Bloom.Api;
using L10NSharp;
using SIL.IO;
using SIL.WritingSystems;

namespace Bloom
{
    /// <summary>
    /// What a person gives to their own AI so that it can work on the books on this computer: where the
    /// instructions are that ship with this Bloom (the assistant-skills folder), and how to find this Bloom.
    /// </summary>
    public static class AssistantSkills
    {
        /// <summary>
        /// The page that the AI reads first. The assistant-skills folder is in the program folder of an
        /// installed Bloom, and at the root of the repo when a developer runs Bloom.
        /// </summary>
        public static string FirstPagePath => Path.Combine(Folder, "SKILL.md");

        /// <summary>
        /// The assistant-skills folder. It is also a plugin of Claude Code (see .claude-plugin/plugin.json in it).
        /// </summary>
        public static string Folder =>
            FileLocationUtilities.GetDirectoryDistributedWithApplication("assistant-skills");

        /// <summary>
        /// The folder that has a folder for each skill, which every AI program that we use can load.
        /// </summary>
        public static string SkillsFolder => Path.Combine(Folder, "skills");

        /// <summary>
        /// The Node that runs the tools in assistant-skills, or null while it is not on this computer (see AssistantPrograms).
        /// </summary>
        public static string NodePath =>
            AssistantPrograms.Default.AreInstalled ? AssistantPrograms.Default.NodePath : null;

        /// <summary>
        /// The words to paste into the AI, about the collection in <paramref name="collectionFolder"/>.
        /// </summary>
        public static string GetWordsToPaste(string collectionFolder, string aboutTheChat = null) =>
            MakeWordsToPaste(
                FirstPagePath,
                collectionFolder,
                NodePath,
                Shell.GetShortVersionInfo(),
                BloomServer.ServerUrl,
                aboutTheChat: aboutTheChat
            );

        /// <summary>
        /// The same words for the AI that Bloom itself runs in its sidebar (see AiChatApi), with what
        /// is different there: how to show something, how to offer choices, what Bloom adds to the person's messages, and the
        /// lines in which the AI tells Bloom whether it could help and what to call the chat (see
        /// AiChatAnalytics.RemoveLinesForBloom).
        /// They go before the person's first request, in the same message.
        /// </summary>
        /// <param name="workFolder">where the AI may put files that it wants to show</param>
        public static string GetWordsForSidebar(string collectionFolder, string workFolder) =>
            GetWordsToPaste(
                collectionFolder,
                DescribeLanguage(LocalizationManager.UILanguageId)
                    + "\n\n"
                    + $@"I am talking to you in Bloom's Assistant, a narrow panel beside my book, and I can paste pictures into it. When a picture would help me, show me one: save it as a .png, .jpg or .svg file, or a web page (.html, about 340 pixels wide, no scripts) that holds pictures and words, in {workFolder}. Then write its full path on a line of its own. The panel shows it there, and I can click a picture to see it large. Do not open a window for it. Files that I am not to see, such as what you try something with, go in {workFolder}\{AiChatCleanup.kScratchFolderName}, which Bloom deletes when I have not used this chat for a while. To try several designs, copy only the files that you need there, not the whole book each time. The line in square brackets before what I ask comes from Bloom and says what I was looking at when I wrote, so that you know what ""this page"" means. Beside your report of a change, the panel gives me an Undo button for what you recorded as done.

When you offer me several things, ask yourself: could I want more than one of them at once? If so, let me check those that I want. Write one line such as ""Check the ones you want, then click Do it"", then this, and end your turn:
<!--check-->
- **Bigger story text**: There is empty space above and below the words.
- **Gray Bible reference**: It is black now, like the story.
The panel shows each with a box, and a button Do it below them. So do not number them or name them again, and say nothing about which to check. What does not go together with the others stands in words after the list, without a box. You get back the names of those that I checked.

If I can want only one of 2 to 4 things, let me click it. Write the question in one line, then this, and end your turn:
<!--choose-->
- Quiz
- Drag game
When the things are best seen, write each as a picture instead: - ![Sky](<{workFolder}\sky.png>). The panel then shows only the pictures, so do not describe them, and make them all the same size. The name in the brackets is what you get back when I click, so give each a short name of its own. If I click another one later, its name comes as a new message: then replace what you did for the first. I can also type another answer, so add no choice such as ""You choose"" or ""Something else"". Do not ask in this way, or at all, about what you can decide yourself.

End your last reply to each of my messages with this line for Bloom, which the panel does not show me: <!--helped:yes--> if you did all that I asked, <!--helped:partly--> if you did some of it, <!--helped:no--> if you could not do it, or <!--helped:not-a-request--> if I asked for nothing, or you need my answer to a question first. End your very first words to me in this chat, before you read the instructions, with another such line: <!--name:Bigger pictures in the moon book-->, but with 2 to 6 words in my language that say what this chat is about, so that I can find it in the list of my chats. Never mention those lines to me."
            );

        private const string kAskForRequest =
            "When you have read the instructions, tell me in two or three sentences that you are ready, that you keep a copy of my books, and that you can undo whatever you do on this computer if I ask. Then ask me what I would like to do.";

        /// <summary>
        /// The line between Bloom's words and what the person asks. transcripts.mjs in the skill improve-assistant
        /// looks for it.
        /// </summary>
        internal const string kLineBeforeRequest =
            "Bloom wrote everything above this line. Here is what I ask:";

        private const string kDoTheRequest =
            "When you have read the instructions, go on at once with what I ask below. Do not greet me, say that you are ready, or ask me what I would like to do. Bloom has told me already that it keeps a copy of my books and that I can undo your changes, so leave that out too.\n\n"
            + kLineBeforeRequest;

        /// <summary>Tell the AI in which language to talk with the person.</summary>
        /// <param name="uiLanguage">the tag of the language of Bloom's window</param>
        internal static string DescribeLanguage(string uiLanguage) =>
            "Always write to me in the language in which I write to you, from your very first words on, and follow me when I change to another. "
            + $"When what I write does not show which language that is, use the language of my Bloom's window, which is {IetfLanguageTag.GetLocalizedLanguageName(uiLanguage, "en")} ({uiLanguage}). "
            + "Whichever language we talk in, name Bloom's buttons and menus just as that window shows them"
            + (
                uiLanguage == "en"
                    ? "."
                    : $". The tool find-feature.mjs, which the instructions describe, tells you those names when you give it --ui-lang {uiLanguage}."
            );

        /// <summary>
        /// Write the words to paste. They are for the AI, so they are not localized.
        /// </summary>
        /// <param name="aboutTheChat">a paragraph on what the place where the person talks with the AI
        /// can do, or null for an app that we know nothing about. If it is there, the person's first request comes after
        /// these words. Otherwise the AI must ask for it.</param>
        internal static string MakeWordsToPaste(
            string firstPagePath,
            string collectionFolder,
            string nodePath,
            string bloomVersion,
            string serverUrl,
            string aboutTheChat = null
        ) =>
            $@"Please help me work on the books that I make with Bloom, a program on this computer. Bloom wrote this message for you.

Before you do anything else, tell me ""I am reading Bloom’s instructions so I can work safely on your books."", {(aboutTheChat == null ? "in just those words" : "in just those words if I write to you in English, or else those words in my language")}. Then read these instructions, which came with my Bloom. They say how Bloom books work, how to change them safely, and which tools you have:
{firstPagePath}

My collection of books: {collectionFolder}
Node, to run the tools that the instructions describe: {nodePath}
My Bloom: version {bloomVersion}, running now at {serverUrl}

Keep a copy of my books as they are, in the way that the instructions describe, before you change anything. Then you can undo anything that you do on this computer whenever I ask. Tell me first if I ask for something that you could not undo, such as an upload.

Talk with me as a helpful colleague would, and keep it short. When what I ask could be done in quite different ways, or is not clear, or is a big job, or costs money, talk with me before you make anything: one short message with a few choices for this book. One round of that is enough. Give options, as equals, and no opinions: you are not an expert in literacy or design, and I could take your opinion for Bloom's. So do not say what you would do, what you recommend, or what is best or better for readers, and do not offer to choose for me how something looks or what to teach. Say what each option would change, and what can be seen on the page now. Only when I ask for your opinion, give it with your reason, as your own and not as Bloom's or an expert's. Otherwise say in one sentence what you are about to do, naming the book and the page as I would, do the basics quickly, and show me the result. Then tell me what you did not check, and list the few checks or changes that you could do next for this book, if there are any, for me to pick from. When a job has several parts, say one short sentence before each part, so that I always see what you are doing now: ""I'm reading how to convert a game."" ""I'm looking at the page."" ""I'm converting it."" ""I'm looking over my work."" A quick change needs none of that. Leave out everything else about your steps, the names of your tools, technical words, and anything that I did not ask about.

{(aboutTheChat == null ? "" : aboutTheChat + "\n\n")}If you cannot run commands on this computer, or cannot read that file, stop there and tell me so. Say that I need to paste this message into an AI app that can run commands on my computer, such as the Code tab of the Claude desktop app, or Claude Code.

{(aboutTheChat == null ? kAskForRequest : kDoTheRequest)}".Replace("\r\n", "\n");
    }
}
