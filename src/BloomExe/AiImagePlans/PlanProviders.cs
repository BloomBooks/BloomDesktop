using System;
using System.Linq;
using Newtonsoft.Json.Linq;
using SIL.IO;

namespace Bloom.AiImagePlans
{
    /// <summary>Makes the providers of the plans that this Bloom offers.</summary>
    internal static class PlanProviders
    {
        /// <summary>
        /// For an end-to-end test, which must never reach the person's own plans: names a JSON file that says how to start
        /// the stand-ins for the companies' programs. Each of "codex", "agy" and "installer" is a list of a program and its
        /// arguments; a "codex" or "agy" that is not there is not installed. "agyData" is the folder for the files of agy.
        /// Bloom reads the file each time that it looks for a program. See src/BloomTests/AiImagePlans/stand-ins.
        /// </summary>
        internal const string kStandInsVariable = "BLOOM_E2E_AI_IMAGE_PLAN_STAND_INS";

        private static string StandInsPath =>
            Program.RunningE2eTests ? Environment.GetEnvironmentVariable(kStandInsVariable) : null;

        /// <summary>
        /// Whether to offer plans at all. In an end-to-end test only with stand-ins, because even to look at the companies'
        /// programs would tell the test who the developer is.
        /// </summary>
        public static bool AreAvailable =>
            !Program.RunningE2eTests || !string.IsNullOrEmpty(StandInsPath);

        /// <summary>Make one of each. This starts no program.</summary>
        public static IPlanProvider[] Create()
        {
            var hook = new PlanProgram(Environment.ProcessPath, OneImageHook.kVerb);
            if (string.IsNullOrEmpty(StandInsPath))
                return new IPlanProvider[]
                {
                    new CodexProvider(CodexProvider.Find),
                    new AntigravityProvider(AntigravityProvider.Find, hook),
                };
            var standIns = PlanJson.Parse(RobustFile.ReadAllText(StandInsPath));
            return new IPlanProvider[]
            {
                new CodexProvider(() => FindStandIn("codex")),
                MakeStandInAntigravity(
                    () => FindStandIn("agy"),
                    hook,
                    FindStandIn("installer"),
                    (string)standIns["agyData"]
                ),
            };
        }

        /// <summary>
        /// Make the real provider for a stand-in of agy. Its sign-in runs without a window, because nobody has to answer it.
        /// </summary>
        internal static AntigravityProvider MakeStandInAntigravity(
            Func<PlanProgram> find,
            PlanProgram hook,
            PlanProgram installer,
            string dataFolder
        ) =>
            new AntigravityProvider(find, hook)
            {
                Installer = installer,
                DataFolder = dataFolder,
                GetSignInWindow = agy =>
                    PlanPrograms.GetStartInfo(
                        agy,
                        new[] { "login" },
                        AntigravityProvider.kApiKeyVariables
                    ),
                TimeBetweenSignInChecks = TimeSpan.FromMilliseconds(200),
            };

        private static PlanProgram FindStandIn(string name)
        {
            var command = PlanJson.Parse(RobustFile.ReadAllText(StandInsPath))[name] as JArray;
            var words = command?.Select(word => (string)word).ToArray();
            return words == null ? null : new PlanProgram(words[0], words.Skip(1).ToArray());
        }
    }
}
