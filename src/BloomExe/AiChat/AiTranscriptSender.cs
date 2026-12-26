using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Properties;
using Bloom.Utils;
using Bloom.WebLibraryIntegration;
using BloomTemp;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>A conversation that has ended, and that the developers are to get.</summary>
    public class EndedConversation
    {
        /// <summary>The id that the analytics events have. See AiWork.ConversationId.</summary>
        public string conversationId;

        /// <summary>
        /// Whoever sends this again, with the same id, replaces what the server has. It must not get into
        /// the log.
        /// </summary>
        public string secret = MakeSecret();
        public DateTime endedAt = DateTime.UtcNow;

        /// <summary>See AiAssistant.FindSessionFile.</summary>
        public string sessionFile;
        public List<AiChatMessage> messages;

        /// <summary>What Bloom knows about the conversation and the AI does not.</summary>
        public JObject record;

        internal static string MakeSecret() =>
            Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
    }

    /// <summary>
    /// Sends whole conversations of the Assistant to the developers, for a person who has turned that on in
    /// the sidebar's settings (SendAiTranscripts). A conversation waits in a small file until the server has it, so
    /// that Bloom can close at any time: the next start sends it.
    /// </summary>
    public class AiTranscriptSender
    {
        // What the server takes.
        private const int kMaxBytesOfZip = 10 * 1024 * 1024;

        // After this, Claude Code has usually deleted its file.
        internal static readonly TimeSpan kLongestWait = TimeSpan.FromDays(30);

        /// <summary>The one that Bloom uses.</summary>
        public static readonly AiTranscriptSender Default = new AiTranscriptSender(
            () => Path.Combine(ProjectContext.GetBloomAppDataFolder(), "AI transcripts to send"),
            () =>
                BookUpload.UseSandbox
                    ? "https://staging-api.bloomlibrary.org"
                    : BloomLibraryBookApiClient.kHost,
            () => AiChatApi.IsTurnedOn && Settings.Default.SendAiTranscripts
        );

        private readonly Func<string> _getFolder;
        private readonly Func<string> _getHost;
        private readonly Func<bool> _isWanted;
        private readonly HttpClient _httpClient = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(150),
        };

        // So that nothing is sent twice at the same time.
        private readonly SemaphoreSlim _sending = new SemaphoreSlim(1);

        /// <param name="getFolder">where conversations wait. It need not exist.</param>
        /// <param name="getHost">the beginning of the server's address</param>
        /// <param name="isWanted">whether the person has turned this on, and the Assistant too</param>
        internal AiTranscriptSender(
            Func<string> getFolder,
            Func<string> getHost,
            Func<bool> isWanted
        )
        {
            _getFolder = getFolder;
            _getHost = getHost;
            _isWanted = isWanted;
        }

        /// <summary>Whether the person has turned this on, and the Assistant too.</summary>
        internal bool IsWanted => _isWanted();

        /// <summary>
        /// Send a conversation, if the person wants that. Returns at once: the task is only for tests.
        /// </summary>
        public Task Send(EndedConversation conversation)
        {
            if (!IsWanted)
                return Task.CompletedTask;
            try
            {
                Directory.CreateDirectory(_getFolder());
                RobustFile.WriteAllText(
                    Path.Combine(_getFolder(), conversation.conversationId + ".json"),
                    JsonConvert.SerializeObject(conversation)
                );
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not keep an Assistant transcript to send it", e);
                return Task.CompletedTask;
            }
            return SendWaiting();
        }

        /// <summary>
        /// Send, in the background, whatever waits.
        /// </summary>
        public Task SendWaiting() =>
            Task.Run(async () =>
            {
                await _sending.WaitAsync();
                try
                {
                    if (!Directory.Exists(_getFolder()))
                        return;
                    foreach (var path in Directory.GetFiles(_getFolder(), "*.json"))
                        await SendOne(path);
                }
                catch (Exception e)
                {
                    // Such as no internet. The rest would fare no better, so all wait for the next time.
                    Logger.WriteError("Could not send an Assistant transcript", e);
                }
                finally
                {
                    _sending.Release();
                }
            });

        /// <summary>
        /// Send the conversation in a file that waits, and delete the file if we are done with it. Throws
        /// only when there is no connection to the server. Any other trouble is about this one
        /// conversation, and must not keep the others from being sent.
        /// </summary>
        private async Task SendOne(string path)
        {
            try
            {
                var text = RobustFile.ReadAllText(path);
                var conversation = JsonConvert.DeserializeObject<EndedConversation>(text);
                // If the person turned this off since, it is only forgotten when it is old. All the Blooms
                // on this computer share the folder, and another can have other settings.
                if (
                    (
                        DateTime.UtcNow - conversation.endedAt > kLongestWait
                        || (IsWanted && await Upload(conversation))
                    )
                    // Otherwise the chat has gone on and ended again meanwhile.
                    && RobustFile.ReadAllText(path) == text
                )
                    RobustFile.Delete(path);
            }
            catch (Exception e) when (e is not (HttpRequestException or TaskCanceledException))
            {
                // Not its message, which can quote what the person said.
                Logger.WriteEvent(
                    "Could not send one Assistant transcript: {0}\n{1}",
                    e.GetType(),
                    e.StackTrace
                );
                // Another Bloom can be writing the file just now, so only an old one is hopeless.
                if (DateTime.UtcNow - RobustFile.GetLastWriteTimeUtc(path) > kLongestWait)
                    DeleteIfPossible(path);
            }
        }

        /// <summary>
        /// Delete a file that waits, or leave it for the next time if another program has it open.
        /// </summary>
        private static void DeleteIfPossible(string path)
        {
            try
            {
                RobustFile.Delete(path);
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not delete an old Assistant transcript", e);
            }
        }

        /// <summary>
        /// Send a conversation to the server. Returns whether we are done with it, which is also so when there is no
        /// hope.
        /// </summary>
        private async Task<bool> Upload(EndedConversation conversation)
        {
            using var folder = new TemporaryFolder("BloomAiTranscript" + Guid.NewGuid());
            var zip = MakeZip(conversation, folder, long.MaxValue);
            // Text shrinks a lot in the zip and pictures hardly do, so try with all of them first.
            if (zip.Length > kMaxBytesOfZip)
                zip = MakeZip(conversation, folder, kMaxBytesOfZip - 100_000);
            if (zip.Length > kMaxBytesOfZip)
            {
                Logger.WriteEvent("An Assistant transcript is too large to send");
                return true;
            }

            using var request = new HttpRequestMessage(
                HttpMethod.Put,
                $"{_getHost()}/v1/aiTranscripts/{conversation.conversationId}"
            );
            request.Headers.Add("X-Bloom-Transcript-Secret", conversation.secret);
            request.Content = new ByteArrayContent(zip);
            request.Content.Headers.ContentType = new("application/zip");
            using var response = await _httpClient.SendAsync(request);
            if (response.IsSuccessStatusCode)
                return true;
            Logger.WriteEvent(
                "Could not send an Assistant transcript: {0} {1}",
                (int)response.StatusCode,
                await response.Content.ReadAsStringAsync()
            );
            // It would refuse the same thing again.
            return response.StatusCode
                is HttpStatusCode.BadRequest
                    or HttpStatusCode.RequestEntityTooLarge;
        }

        private static byte[] MakeZip(
            EndedConversation conversation,
            TemporaryFolder folder,
            long maxBytes
        )
        {
            var sessionFile = RobustFile.Exists(conversation.sessionFile)
                ? conversation.sessionFile
                : null;
            var zipPath = folder.Combine("transcript.zip");
            var zip = new BloomZipFile(zipPath);
            foreach (
                var file in AiTranscript.MakeFiles(
                    sessionFile,
                    conversation.messages,
                    folder.FolderPath,
                    maxBytes
                )
            )
                zip.AddTopLevelFile(file);
            zip.AddTopLevelFileWithText("bloom.json", conversation.record.ToString());
            zip.Save();
            return RobustFile.ReadAllBytes(zipPath);
        }
    }
}
