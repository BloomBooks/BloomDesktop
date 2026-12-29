using System.Text.RegularExpressions;

namespace Bloom.AiChat
{
    /// <summary>Recognizes the programs with which an AI changes pictures.</summary>
    public static class AiPictureProgram
    {
        // Such as GM="C:/Program Files/Bloom/gm/gm.exe", $gm = "..." in PowerShell, and GM=$(find . -name gm.exe | head -1).
        private static readonly Regex kVariable = new Regex(
            @"(?<name>\w+)\s*=\s*([""']?[^""'\n;]*[\\/](?<program>gm|magick)(\.exe)?(?=[""'\s;]|$)"
                + @"|[""']?\$\([^)\n]*\b(?<program>gm|magick)\.exe\b[^)\n]*\))",
            RegexOptions.IgnoreCase
        );

        // The name of a program where a command begins, perhaps with its folder, and then what it gets.
        private static readonly Regex kUse = new Regex(
            @"(^|[\n;|&(`]|\b(do|then|else)\s)[ \t]*(""[^""\n]*[\\/]|'[^'\n]*[\\/]|[^\s""';|&()]*[\\/])?"
                + @"(?<program>magick|gm|convert)(\.exe)?[""']?[ \t]+(?<arguments>[^\n;|&]*)",
            RegexOptions.IgnoreCase
        );

        private static readonly Regex kOnlyLooks = new Regex(
            // The first argument, or the output, which is the last one.
            @"^(identify|compare|display|version|-version|-list|-help)\b|\b(info|txt|json|null):[^\s""']*[""')\s]*$",
            RegexOptions.IgnoreCase
        );

        private static readonly Regex kPicture = new Regex(
            @"\.(png|jpe?g|gif|webp|svg|bmp|tiff?)\b",
            RegexOptions.IgnoreCase
        );

        /// <summary>
        /// Find which program a command uses to make or change pictures: "ImageMagick", "GraphicsMagick", or null if there
        /// is none that we recognize, or if it only looks at pictures.
        /// </summary>
        public static string Find(string command)
        {
            // A command can go on in the next line.
            command = Regex.Replace(command, @"[\\`]\r?\n", " ");
            foreach (Match variable in kVariable.Matches(command))
                command = Regex.Replace(
                    command,
                    @"[""']?\$(\{"
                        + variable.Groups["name"].Value
                        + @"\}|"
                        + variable.Groups["name"].Value
                        + @"\b(?!\s*=))[""']?",
                    variable.Groups["program"].Value
                );
            foreach (Match use in kUse.Matches(command))
            {
                var program = use.Groups["program"].Value.ToLowerInvariant();
                // Without where its own messages go, such as 2>/dev/null.
                var arguments = Regex.Replace(use.Groups["arguments"].Value, @"\s\d?>.*$", "");
                if (kOnlyLooks.IsMatch(arguments))
                    continue;
                // Windows has a program convert too, which is for disks.
                if (program == "convert" && !kPicture.IsMatch(arguments))
                    continue;
                return program == "gm" ? "GraphicsMagick" : "ImageMagick";
            }
            return null;
        }
    }
}
