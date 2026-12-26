using System;
using System.IO;
using System.Text;

namespace Bloom.CLI
{
    /// <summary>
    /// Standard output for a command whose output another program reads.
    /// </summary>
    internal static class CommandOutput
    {
        /// <summary>
        /// Returns a writer to standard output, and from then on drops whatever anything else in Bloom
        /// writes there. (Processing or publishing a book writes many lines for the developers' terminal.
        /// Those that matter are also in Bloom's log.)
        /// </summary>
        public static TextWriter TakeStandardOutput()
        {
            var output = Console.Out;
            if (Console.IsOutputRedirected)
            {
                // Otherwise it would be in the computer's old "OEM" code page, which has no way to
                // write most of the world's book titles.
                output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false))
                {
                    AutoFlush = true,
                };
            }
            Console.SetOut(TextWriter.Null);
            return output;
        }
    }
}
