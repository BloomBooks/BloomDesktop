using System;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Bloom.AiImages;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.web.controllers;
using Bloom.Workspace;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// Lets another program use the AI Image Editor's tools on a book's pictures (external/ai-images).
    /// </summary>
    public class AiImagesApi
    {
        private readonly ExternalApi _externalApi;
        private readonly ProcessBookApi _processBookApi;
        private readonly CollectionModel _collectionModel;
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly BookServer _bookServer;
        private readonly BookLocks _bookLocks;

        // Called by autofac, which creates the one instance and registers it with the server.
        public AiImagesApi(
            ExternalApi externalApi,
            ProcessBookApi processBookApi,
            CollectionModel collectionModel,
            WorkspaceTabSelection tabSelection,
            BookServer bookServer,
            BookLocks bookLocks
        )
        {
            _externalApi = externalApi;
            _processBookApi = processBookApi;
            _collectionModel = collectionModel;
            _tabSelection = tabSelection;
            _bookServer = bookServer;
            _bookLocks = bookLocks;
        }

        /// <summary>Register the endpoints.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // POST an AiImagesRequest to have the AI Image Editor's tools work on a book's pictures
            // without its window. Answers with a jobId. external/ai-images-status then gives
            // {state: "running" | "done" | "unknown", progress: "3/12", reply}, where the reply is an
            // AiImagesReply. On the UI thread, because "apply" depends on what the UI has open.
            apiHandler.RegisterEndpointHandler(
                "external/ai-images",
                HandleAiImages,
                handleOnUiThread: true,
                requiresSync: false
            );
            apiHandler.RegisterEndpointHandler(
                "external/ai-images-status",
                request =>
                {
                    var job = _aiImagesJob;
                    request.ReplyWithJson(
                        job != null && job.Id == request.GetParamOrNull("jobId")
                            ? job.Status
                            : new { state = "unknown" }
                    );
                },
                handleOnUiThread: false,
                requiresSync: false
            );
        }

        // The latest job of external/ai-images, or null. Only the UI thread sets it.
        private volatile AiImagesJob _aiImagesJob;

        /// <summary>
        /// Called on a background thread when the AI of a conversation has had pictures made, with the id of the
        /// conversation, the name of the model that made them, and what they cost in US dollars.
        /// </summary>
        internal Action<string, string, double> PicturesMade;

        /// <summary>Tell PicturesMade about a reply, if some pictures were made for the AI of a conversation.</summary>
        internal void ReportPicturesMade(AiImagesRequest request, AiImagesReply reply)
        {
            if (request.Action != "run" || request.Chat == null)
                return;
            if (reply.Editor is JObject editor)
            {
                if (editor["results"]?.Any() == true)
                    PicturesMade?.Invoke(
                        request.Chat,
                        (string)editor["model"]["name"],
                        (double)editor["spentUsd"]
                    );
            }
            // The run broke off after some pictures, and nobody told us what they cost.
            else if (reply.ResultFiles?.Any() == true)
                PicturesMade?.Invoke(request.Chat, null, 0);
        }

        /// <summary>Stop making pictures for the AI of this conversation, which the person has stopped.</summary>
        internal void StopFor(string chatId) => _aiImagesJob?.StopIfFor(chatId);

        /// <summary>
        /// Whether a request comes from an AI that the person has stopped. It can have been on its way then.
        /// </summary>
        internal static bool IsOfStoppedAi(BookLocks bookLocks, AiImagesRequest request) =>
            !bookLocks.MayLock(request.Chat);

        /// <summary>
        /// Answer external/ai-images. See AiImageRuns for why "apply" happens in this Bloom and the
        /// other actions do not.
        /// </summary>
        private void HandleAiImages(ApiRequest request)
        {
            if (_aiImagesJob?.IsRunning == true)
            {
                request.Failed(
                    "external/ai-images is still working on an earlier request. Try again when that is done."
                );
                return;
            }
            var job = new AiImagesJob();
            Func<Task<AiImagesReply>> work;
            try
            {
                var aiRequest = Newtonsoft.Json.JsonConvert.DeserializeObject<AiImagesRequest>(
                    request.RequiredPostJson()
                );
                if (IsOfStoppedAi(_bookLocks, aiRequest))
                {
                    request.Failed(HttpStatusCode.Forbidden, BookLockApi.kStopped);
                    return;
                }
                job.ChatId = aiRequest.Chat;
                if (aiRequest.Action == "apply")
                {
                    CheckMayApplyAiImagesNow(aiRequest);
                    work = () => Task.FromResult(ApplyAiImages(aiRequest));
                    // Holds off external/process-book, as our progress dialog holds off the user.
                    _processBookApi.IsFinishingABook = true;
                }
                else
                    work = async () =>
                    {
                        var reply = await job.RunCommand(aiRequest);
                        ReportPicturesMade(aiRequest, reply);
                        return reply;
                    };
            }
            catch (AiImageRuns.RefusedException e)
            {
                work = () => Task.FromResult(e.ToReply());
            }
            catch (Exception e)
            {
                Logger.WriteError("external/ai-images failed to start", e);
                request.Failed("external/ai-images failed: " + e.Message);
                return;
            }
            _aiImagesJob = job;
            job.Start(work);
            request.ReplyWithJson(job.Status);
        }

        /// <summary>
        /// Throw a RefusedException if we must not put pictures into this book now. Call this on the UI thread.
        /// </summary>
        internal void CheckMayApplyAiImagesNow(AiImagesRequest aiRequest)
        {
            AiImageRuns.CheckBookFolder(aiRequest);
            var folderPath = aiRequest.BookFolder;
            var whyLocked = ProcessBookApi.WhyNotProcessLockedBook(
                _bookLocks,
                folderPath,
                null,
                aiRequest.Chat
            );
            if (whyLocked != null)
                throw new AiImageRuns.RefusedException(whyLocked);
            if (_processBookApi.IsFinishingABook)
                throw new AiImageRuns.RefusedException(
                    "Bloom is busy finishing a book. Try again when it has finished."
                );
            var selected = _collectionModel.GetSelectedBookOrNull();
            var isOpenForEditing =
                _tabSelection.ActiveTab == WorkspaceTab.edit
                && ProcessBookApi.AreSameFolder(selected?.FolderPath, folderPath);
            if (isOpenForEditing && !_bookLocks.IsLocked(selected.ID))
                throw new AiImageRuns.RefusedException(
                    "This book is open in Bloom's Edit tab, and Bloom would save its older copy over the pictures. Lock the book first (external/lock-book), then try again.",
                    reason: "needs-lock"
                );
            // Bloom saves nothing to a locked book, so it does not matter that the Edit tab has it open.
            var whyNot = _processBookApi.WhyNotProcessBookNow(
                isOpenForEditing ? null : folderPath,
                null
            );
            if (whyNot != null)
                throw new AiImageRuns.RefusedException(whyNot, personMustAct: true);
        }

        /// <summary>
        /// Put results into a book, and have the UI show the book as it now is. Runs on a background
        /// thread, like ProcessBookApi.RunProcessBookJob.
        /// </summary>
        private AiImagesReply ApplyAiImages(AiImagesRequest aiRequest)
        {
            try
            {
                return ProcessBookApi.BehindProgressDialog(_ =>
                {
                    AiImagesReply reply;
                    string bookId;
                    // As in ProcessBookApi.ProcessFreshBook.
                    using (
                        BloomFileLocator.OverrideForScope(
                            BloomFileLocator.sTheMostRecentBloomFileLocator
                        )
                    )
                    {
                        var book = _bookServer.GetBookFromBookInfo(
                            new BookInfo(aiRequest.BookFolder, true, new AlwaysEditSaveContext())
                        );
                        bookId = book.ID;
                        reply = AiImageRuns.Apply(
                            book,
                            aiRequest.Results,
                            aiRequest.ReplaceChanged
                        );
                    }
                    // The AI that locked a book has us read it again when it has finished with it.
                    if (!_bookLocks.IsLocked(bookId))
                        _processBookApi.InvokeOnUiThread(() =>
                            _externalApi.ReadBookAgain(bookId, keepPlace: true)
                        );
                    return reply;
                });
            }
            finally
            {
                _processBookApi.IsFinishingABook = false;
            }
        }
    }
}
