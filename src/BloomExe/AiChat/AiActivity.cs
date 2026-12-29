using System;
using System.Linq;
using System.Text.RegularExpressions;

namespace Bloom.AiChat
{
    /// <summary>
    /// Says in plain words, for a person who makes books, what an AI is doing when it uses a tool.
    /// </summary>
    public static class AiActivity
    {
        private static readonly Regex kFileOfSkill = new Regex(
            @"\bskills[\\/]+([\w-]+)[\\/]+SKILL\.md",
            RegexOptions.IgnoreCase
        );

        private static readonly Regex kPicture = new Regex(
            @"\.(png|jpe?g|gif|webp|svg)$",
            RegexOptions.IgnoreCase
        );

        /// <summary>
        /// Describe one use of a tool, of which the caller gives what it knows. Returns null if it is nothing that the
        /// person would understand. Never shows a command, a path or the name of a file or tool.
        /// </summary>
        /// <param name="openedFile">the path of a file that the AI looks at</param>
        /// <param name="command">a command that the AI runs</param>
        /// <param name="skill">the name of one of the skills in assistant-skills, such as "bloom:page-size"</param>
        public static string Describe(
            string openedFile = null,
            string command = null,
            string skill = null
        )
        {
            var match = kFileOfSkill.Match(openedFile ?? command ?? "");
            if (match.Success)
                skill = match.Groups[1].Value;
            if (skill != null)
                return $"Reading about “{GetSubject(skill)}”";
            // A command that names a picture may be doing anything with it.
            return kPicture.IsMatch(openedFile ?? "") ? "Looking at pictures" : null;
        }

        /// <summary>Get what a skill is about from its name, such as "page size" from "bloom:page-size".</summary>
        private static string GetSubject(string skill)
        {
            var name = skill.Split(':').Last();
            // One of the skills for a kind of game, such as games-drag, whose name says little without the others.
            if (name.StartsWith("games-", StringComparison.Ordinal))
                return "games";
            return name.Replace('-', ' ');
        }
    }
}
