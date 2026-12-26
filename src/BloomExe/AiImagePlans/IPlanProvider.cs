using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// One company's program, which makes images with the plan that the person is signed in to in it. Every method that
    /// fails throws: a PlanException when it can say why, and an OperationCanceledException when it was cancelled.
    /// </summary>
    internal interface IPlanProvider : IDisposable
    {
        /// <summary>One of PlanId.</summary>
        string Id { get; }

        /// <summary>Whether Install works on this computer.</summary>
        bool CanInstall { get; }

        /// <summary>
        /// Ask the program how things stand. Of the status it fills in the state (NotInstalled, SignedOut, Ready, or
        /// Error for an account that cannot be used), the usage, the account and the error.
        /// </summary>
        Task<PlanStatus> Check();

        /// <summary>Install the program. Only when CanInstall.</summary>
        Task Install(IPlanProgress progress, CancellationToken cancel);

        /// <summary>
        /// Have the person sign in. Ends when they have. PlanService cancels it when it takes too long.
        /// </summary>
        Task SignIn(IPlanProgress progress, CancellationToken cancel);

        /// <summary>Ask for one image, once, and return its bytes. The program is stopped when it is cancelled.</summary>
        Task<byte[]> MakeImage(PlanImageJob job, CancellationToken cancel);
    }

    /// <summary>Tells the AI Image Editor how a step goes.</summary>
    internal interface IPlanProgress
    {
        /// <summary>Show a line that the installer printed. PlanText.Redact is applied to it.</summary>
        void AddLogLine(string line);

        /// <summary>Show how much of the program has been downloaded.</summary>
        void SetDownloadedBytes(long bytes);

        /// <summary>Have the AI Image Editor open this page for the person to sign in on.</summary>
        void SetSignInUrl(string url);
    }

    /// <summary>What a provider needs to know to make an image.</summary>
    internal class PlanImageJob
    {
        public string Prompt;
        public IReadOnlyList<PlanImage> Images;
        public string AspectRatio;
    }
}
