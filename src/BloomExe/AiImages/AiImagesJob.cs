using System;
using System.Threading.Tasks;
using Bloom.CLI;
using Newtonsoft.Json;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiImages
{
    /// <summary>
    /// A request that a running Bloom is working on. A run can take many minutes, so the caller asks for
    /// the status until the state is "done". See AiImageRuns.
    /// </summary>
    internal class AiImagesJob
    {
        private readonly object _lock = new object();
        private string _progress;
        private AiImagesReply _reply;

        public readonly string Id = Guid.NewGuid().ToString("N");

        /// <summary>Whether it has a reply yet.</summary>
        public bool IsRunning
        {
            get
            {
                lock (_lock)
                    return _reply == null;
            }
        }

        /// <summary>What external/ai-images-status answers.</summary>
        public object Status
        {
            get
            {
                lock (_lock)
                    return new
                    {
                        jobId = Id,
                        state = _reply == null ? "running" : "done",
                        progress = _progress,
                        reply = _reply,
                    };
            }
        }

        /// <summary>
        /// Start the work on another thread, and return without waiting for it.
        /// </summary>
        public void Start(Func<Task<AiImagesReply>> work)
        {
            Task.Run(async () =>
            {
                AiImagesReply reply;
                try
                {
                    reply = await work();
                }
                catch (AiImageRuns.RefusedException e)
                {
                    reply = e.ToReply();
                }
                catch (Exception e)
                {
                    Logger.WriteError("external/ai-images failed", e);
                    reply = new AiImagesReply { Error = e.Message };
                }
                lock (_lock)
                    _reply = reply;
            });
        }

        /// <summary>
        /// Have another Bloom, with no window, do what a request asks (the aiImages command), so that the
        /// user can go on working.
        /// </summary>
        public async Task<AiImagesReply> RunCommand(AiImagesRequest request)
        {
            using var requestFile = TempFile.WithExtension(".json");
            RobustFile.WriteAllText(requestFile.Path, JsonConvert.SerializeObject(request));
            return ReadReply(await ChildBloom.Run("aiImages", requestFile.Path, NoteProgress));
        }

        /// <summary>
        /// Keep what a line such as "progress 3/12" says, for the status.
        /// </summary>
        private void NoteProgress(string line)
        {
            const string kProgress = "progress ";
            if (!line.StartsWith(kProgress, StringComparison.Ordinal))
                return;
            lock (_lock)
                _progress = line.Substring(kProgress.Length);
        }

        /// <summary>
        /// The reply that the command printed. One that stopped without printing any gives an error.
        /// </summary>
        internal static AiImagesReply ReadReply(ChildBloom.Result result) =>
            string.IsNullOrWhiteSpace(result.Output)
                ? new AiImagesReply { Error = result.Failure }
                : JsonConvert.DeserializeObject<AiImagesReply>(result.Output);
    }
}
