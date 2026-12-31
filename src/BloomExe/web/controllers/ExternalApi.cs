using System;
using Bloom.AiChat;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.ExternalPrograms;
using Bloom.SubscriptionAndFeatures;
using Bloom.WebLibraryIntegration;
using Bloom.Workspace;
using SIL.Reporting;

namespace Bloom.web.controllers
{
    /// <summary>
    /// API functions which are called from outside of Bloom. More of them are in Bloom.ExternalPrograms.
    /// </summary>
    public class ExternalApi
    {
        private BloomLibraryBookApiClient _bloomLibraryBookApiClient;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly CollectionSettings _collectionSettings;
        private readonly AvatarCache _avatarCache;
        private readonly BookLocks _bookLocks;

        // Called by autofac, which creates the one instance and registers it with the server.
        public ExternalApi(
            BloomLibraryBookApiClient bloomLibraryBookApiClient,
            CollectionModel collectionModel,
            EditingModel editingModel,
            WorkspaceTabSelection tabSelection,
            CollectionSettings collectionSettings,
            AvatarCache avatarCache,
            BookLocks bookLocks
        )
        {
            _bookLocks = bookLocks;
            _bloomLibraryBookApiClient = bloomLibraryBookApiClient;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _tabSelection = tabSelection;
            _collectionSettings = collectionSettings;
            _avatarCache = avatarCache;
        }

        /// <summary>
        /// BloomBridge is not supported on Team Collections. Operating on a TC safely would require
        /// honoring checkout state, preserving each book's TeamCollection.status file, and telling the
        /// TC about renames (and recording them in history) — none of which the external write
        /// endpoints do. Rather than silently corrupt a shared collection, the mutating endpoints
        /// (add/update/process-book) fail fast when the open collection is a Team Collection. Returns
        /// true (and fails the request) if we refused; false if it is safe to proceed.
        /// </summary>
        internal bool RefuseIfTeamCollection(ApiRequest request, string endpoint)
        {
            if (_collectionModel.IsEditableCollectionATeamCollection)
            {
                request.Failed(
                    endpoint
                        + " is not supported on Team Collections. BloomBridge can only be used with a "
                        + "regular (non-Team) collection."
                );
                return true;
            }
            return false;
        }

        /// <summary>
        /// Handle external/login, which bloomlibrary.org posts to after the user signs in there:
        /// record the login in the client, which also saves it in the user's settings.
        /// </summary>
        /// <param name="avatarCache">where to register the user's picture, or null if this Bloom
        /// will not show it (the "login" command)</param>
        internal static void HandleLogin(
            ApiRequest request,
            BloomLibraryBookApiClient bloomLibraryBookApiClient,
            AvatarCache avatarCache
        )
        {
            if (request.HttpMethod == HttpMethods.Post)
            {
                var requestData = DynamicJson.Parse(request.RequiredPostJson());
                string token = requestData.sessionToken;
                string email = requestData.email;
                string userId = requestData.userId;
                // photoUrl (the user's Google/Firebase profile picture) is OPTIONAL and read
                // defensively: the website and desktop deploy independently, so an older blorg
                // build will not send this field at all. A missing/null value is normal and
                // simply means "no picture" (the avatar falls back to Gravatar/initials). Only
                // THIS field gets this lenient treatment; the others keep the fail-fast behavior.
                //
                // Accept either casing. Firebase's own user property is `photoURL` (capital URL)
                // while our other fields are camelCase, so a website build that forwards
                // `user.photoURL` verbatim is an easy and likely mismatch. Tolerating both spellings
                // (checking IsDefined, which is case-sensitive, for each) means the nicer avatar
                // lights up regardless of which the website happens to send.
                string photoUrl = null;
                if (requestData.IsDefined("photoUrl"))
                    photoUrl = (string)requestData.photoUrl;
                else if (requestData.IsDefined("photoURL"))
                    photoUrl = (string)requestData.photoURL;
                //Debug.WriteLine("Got login data " + email + " with token " + token + " and id " + userId);

                // Register the logged-in user's profile picture (if any) in the person-keyed
                // avatar cache BEFORE SetLoginData, because SetLoginData broadcasts the new login
                // state, which prompts the front end to request the avatar. Registering first
                // guarantees that request resolves to the Google photo rather than racing ahead
                // and caching Gravatar. When photoUrl is absent/empty this is a no-op and the
                // avatar falls back to Gravatar/initials.
                if (!string.IsNullOrEmpty(photoUrl) && avatarCache != null)
                {
                    avatarCache.SetKnownPhotoUrl(AvatarCache.Md5OfEmail(email), photoUrl);
                }

                bloomLibraryBookApiClient.SetLoginData(
                    email,
                    userId,
                    token,
                    BookUpload.Destination
                );

                request.PostSucceeded();

                Shell.ComeToFront();
            }
            else if (request.HttpMethod == HttpMethods.Options)
            {
                // blorg will send an OPTIONS request; if we don't respond successfully, things go badly.
                request.PostSucceeded();
            }
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler.RegisterEndpointHandler(
                "external/login",
                request => HandleLogin(request, _bloomLibraryBookApiClient, _avatarCache),
                false
            );

            // This is called from outside Bloom (e.g. bloomlibrary.org) to bring the Bloom window to the front.
            apiHandler.RegisterEndpointHandler(
                "external/bringToFront",
                request =>
                {
                    if (request.HttpMethod == HttpMethods.Post)
                    {
                        request.PostSucceeded();

                        Shell.ComeToFront();
                    }
                    else if (request.HttpMethod == HttpMethods.Options)
                    {
                        // blorg will send an OPTIONS request; if we don't respond successfully, things go badly.
                        request.PostSucceeded();
                    }
                },
                false
            );

            // Called by an external utility (e.g. BloomBridge) after it has written or
            // overwritten a book folder in this collection on disk. We make the running Bloom show the
            // current state of that book: a brand-new book is added to the collection list; a re-imported
            // existing book has its display refreshed. If the re-imported book happens to be the one open
            // in the Edit tab, we throw away any unsaved edits and reload it from disk.
            // With keepPlace: true, for a small change to a book that the user is working on, we then
            // go back to the page that was open, and show no toast. This also ends the lock that an AI
            // put on the book with external/lock-book (see BookLocks).
            //
            // This must run on the UI thread because it can reload the Edit tab's view.
            apiHandler.RegisterEndpointHandler(
                "external/update-book",
                HandleUpdateBook,
                handleOnUiThread: true
            );

            // Called by an external utility to make the running Bloom select a particular book in the
            // collection (the one whose 'id' is supplied). This changes the current selection just as if
            // the user had clicked the book in the collection list.
            //
            // We only honor this when the Collection tab is active. Changing the selection while the user
            // is mid-edit would silently discard their unsaved page edits (EditingModel.OnBookSelectionChanged
            // clears _havePageToSave and tears down the live editor) and could leave the Edit tab in a bad
            // state. So if we're not on the Collection tab, we ignore the request rather than risk havoc.
            //
            // This must run on the UI thread because changing the selection updates the UI.
            apiHandler.RegisterEndpointHandler(
                "external/select-book",
                HandleSelectBook,
                handleOnUiThread: true
            );

            // Called by an external utility (e.g. BloomBridge's "keep this book" flow) to
            // copy a book folder from an arbitrary location on disk into the open collection and select
            // it. The source folder need NOT be in the collection; it is copied in (the source is left
            // untouched), the collection list is reloaded so the new book appears, and it becomes the
            // current selection. The reply includes the new book's 'id' so the caller can later target
            // it with external/select-book or external/update-book.
            //
            // Like external/select-book this reloads the collection and changes the selection, so we only
            // honor it while the Collection tab is active (otherwise we'd risk discarding the user's
            // unsaved edits). This must run on the UI thread because it updates the UI.
            apiHandler.RegisterEndpointHandler(
                "external/add-book",
                HandleAddBook,
                handleOnUiThread: true
            );

            // Called by an external utility (e.g. BloomBridge) to discover which languages
            // the open collection is set up for, so it can tag the book content it generates correctly.
            // Returns the collection's L1/L2/L3 language tags; L3Code is null when the collection has no
            // third language. This is read-only, so it does not need the UI thread.
            apiHandler.RegisterEndpointHandler(
                "external/collection-languages",
                HandleCollectionLanguages,
                handleOnUiThread: false
            );

            // GET the words that the user pastes into their own AI so that it can work on the books in
            // this collection (see AssistantSkills). The Assistant sidebar copies them. This needs the same
            // subscription as the sidebar, and it is off when that is.
            apiHandler.RegisterEndpointHandler(
                "external/assistant-prompt",
                request =>
                    HandleAssistantPrompt(
                        request,
                        _collectionSettings,
                        _collectionModel.IsEditableCollectionATeamCollection,
                        AssistantPrograms.Default.AreInstalled
                    ),
                handleOnUiThread: false,
                requiresSync: false
            );
        }

        /// <summary>
        /// Answer external/assistant-prompt, or say, to an AI or a person, that it needs a subscription or some programs,
        /// or does not work in a Team Collection.
        /// </summary>
        /// <param name="hasPrograms">see AssistantPrograms</param>
        internal static void HandleAssistantPrompt(
            ApiRequest request,
            CollectionSettings settings,
            bool inTeamCollection,
            bool hasPrograms
        )
        {
            if (!AiChatApi.IsTurnedOn)
            {
                request.Failed(
                    "The Assistant, with which a person uses their own AI on their books, is an experimental feature, and it is turned off. A person can turn it on in Bloom: click Settings in the Collections tab, then Experimental, and tick AI Assistant."
                );
                return;
            }
            // The Assistant sidebar is off there for the same reason (see AiChatApi).
            if (inTeamCollection)
            {
                request.Failed(
                    "Using your own AI with Bloom does not work with Team Collections yet, and the collection that is open in Bloom is a Team Collection. An AI must not change the books in it, because Bloom could save its older copy of a book over the AI's work. A person can open a collection that is not a Team Collection, and use their AI there."
                );
                return;
            }
            var feature = FeatureStatus.GetFeatureStatus(
                settings.Subscription,
                FeatureName.AiAssistant
            );
            if (!feature.Enabled)
                request.Failed(
                    $"Using your own AI with Bloom needs a Bloom subscription of the {feature.SubscriptionTier} tier or higher, and this collection does not have one. A person can enter a subscription code in Bloom, under Settings."
                );
            else if (!hasPrograms)
                request.Failed(
                    "Using your own AI with Bloom needs two programs that are not on this computer yet, Node and Git. A person can download them in Bloom: open the Assistant at the right edge of the window, and click Download."
                );
            else
                request.ReplyWithJson(
                    new { words = AssistantSkills.GetWordsToPaste(settings.FolderPath) }
                );
        }

        private void HandleCollectionLanguages(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }

            // Language1/Language2 are always present; Language3 is optional.
            request.ReplyWithJson(
                new
                {
                    L1Code = _collectionSettings.Language1?.Tag,
                    L2Code = _collectionSettings.Language2?.Tag,
                    L3Code = string.IsNullOrEmpty(_collectionSettings.Language3?.Tag)
                        ? null
                        : _collectionSettings.Language3.Tag,
                }
            );
        }

        private void HandleAddBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/add-book only supports POST");
                return;
            }

            string folderPath = null;
            try
            {
                // Parse with Newtonsoft rather than Bloom's DynamicJson because the body contains a
                // Windows path, and DynamicJson's JSON->XML conversion chokes on the backslashes.
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                folderPath = (string)data["path"];
                if (string.IsNullOrEmpty(folderPath))
                {
                    request.Failed("external/add-book requires a book 'path'");
                    return;
                }

                // Adding a book reloads the collection and changes the current selection, which would
                // discard the user's unsaved edits if they were mid-edit. Only do it from the Collection
                // tab, matching external/select-book.
                if (_tabSelection.ActiveTab != WorkspaceTab.collection)
                {
                    request.Failed(
                        "external/add-book is only allowed while the Collection tab is active"
                    );
                    return;
                }

                if (RefuseIfTeamCollection(request, "external/add-book"))
                    return;

                var newBook = _collectionModel.AddBookFromFolder(folderPath);
                if (newBook == null)
                {
                    request.Failed(
                        "external/add-book copied the book but could not locate it in the collection afterward"
                    );
                    return;
                }

                // Intentionally NOT localized: operator-facing notification driven by an external tool.
                var timestamp = DateTime.Now.ToString("h:mm:ss tt");
                ToastService.ShowToast(
                    text: $"Added book \"{newBook.Title}\" ({timestamp})",
                    durationSeconds: 180
                );

                // Report the new book's id and final on-disk location so the caller can target it later.
                request.ReplyWithJson(
                    new
                    {
                        id = newBook.ID,
                        bookFolderPath = newBook.FolderPath,
                        htmPath = newBook.GetPathHtmlFile(),
                    }
                );
            }
            catch (Exception e)
            {
                Logger.WriteError("external/add-book failed for path " + folderPath, e);
                request.Failed("external/add-book failed: " + e.Message);
            }
        }

        private void HandleSelectBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/select-book only supports POST");
                return;
            }

            string id = null;
            try
            {
                // Parse with Newtonsoft rather than Bloom's DynamicJson for consistency with updateBook
                // (DynamicJson's JSON->XML conversion can choke on Windows paths and other content).
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                id = (string)data["id"];
                if (string.IsNullOrEmpty(id))
                {
                    request.Failed("external/select-book requires a book 'id'");
                    return;
                }

                // Only change the selection when the Collection tab is active. If the user is editing
                // or publishing, quietly ignore the request rather than discard their work or disrupt
                // their current tab. We still report success so the caller isn't treated as an error.
                if (_tabSelection.ActiveTab != WorkspaceTab.collection)
                {
                    Logger.WriteEvent(
                        "external/select-book ignored for book id "
                            + id
                            + " because the Collection tab is not active (ActiveTab="
                            + _tabSelection.ActiveTab
                            + ")"
                    );
                    request.PostSucceeded();
                    return;
                }

                var editableCollection = _collectionModel.TheOneEditableCollection;
                var collectionPath = editableCollection.PathToDirectory;
                var bookInfo = _collectionModel.BookInfoFromCollectionAndId(collectionPath, id);
                if (bookInfo == null)
                {
                    request.Failed("external/select-book could not find a book with id " + id);
                    return;
                }

                _collectionModel.SelectBook(_collectionModel.GetBookFromBookInfo(bookInfo));

                request.PostSucceeded();
            }
            catch (Exception e)
            {
                Logger.WriteError("external/select-book failed for book id " + id, e);
                request.Failed("external/select-book failed: " + e.Message);
            }
        }

        private const string kTakenBackMessage =
            "The person took this book back while you were working on it, and may have changed it since. Bloom did not read it again, and it will save its own copy over your change. Ask the person whether you should go on with this book. If they say yes, lock it again, look at the book as it is then, and make your change again.";

        private const string kNotLockedMessage =
            "The person has this book open in Bloom's Edit tab, and it is not locked, so they may have typed something that Bloom has not saved. Bloom did not read the book again. Lock it (external/lock-book), look at the book as it is then, and make your change again.";

        /// <summary>
        /// Have Bloom show the present state on the disk of a book in the open collection. Call it on
        /// the UI thread.
        /// </summary>
        /// <param name="keepPlace">whether to go back to the page that is open in the Edit tab, if it is of
        /// this book</param>
        /// <returns>what the collection now knows about the book, or null if it is not there</returns>
        internal BookInfo ReadBookAgain(string id, bool keepPlace)
        {
            string pageToReturnTo = null;
            // Look at the selected book even if the collection does not know the book: when the
            // folder of the selected book has been renamed, the collection may have lost it.
            var isSelected = _collectionModel.GetSelectedBookOrNull()?.ID == id;
            if (isSelected)
            {
                // It's the book currently open in the Edit tab. Discard any unsaved edits to it
                // and reload it from disk. We do NOT touch the editor for any other book, so a
                // user editing an unrelated book never loses work.
                // When the Edit tab is live, this leaves it for the Collection tab.
                if (keepPlace && _tabSelection.ActiveTab == WorkspaceTab.edit)
                    pageToReturnTo = _editingModel.CurrentPage?.Id;
                _editingModel.ReloadCurrentBookDiscardingEdits();
            }
            // Re-read the collection so the list (titles, sort order) reflects the new content, and
            // a new book shows up in it.
            _collectionModel.ReloadEditableCollection();
            var bookInfo = _collectionModel.BookInfoFromCollectionAndId(
                _collectionModel.TheOneEditableCollection.PathToDirectory,
                id
            );
            // GetBookFromBookInfo returns the current selection (already reloaded above) when this
            // is the selected book, otherwise a fresh Book read from disk; either way the thumbnail
            // reflects the new content.
            if (bookInfo != null)
                _collectionModel.UpdateThumbnailAsync(
                    _collectionModel.GetBookFromBookInfo(bookInfo)
                );

            if (pageToReturnTo != null)
                _editingModel.ReturnToPageAfterReload(pageToReturnTo);
            else if (keepPlace && isSelected && _tabSelection.ActiveTab == WorkspaceTab.publish)
                _editingModel.OpenPublishTabAgain();
            return bookInfo;
        }

        private void HandleUpdateBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the login endpoint does).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/update-book only supports POST");
                return;
            }

            string id = null;
            try
            {
                // Note: we parse with Newtonsoft rather than Bloom's DynamicJson because the body
                // typically contains a Windows folderPath, and DynamicJson's JSON->XML conversion
                // throws on the backslashes in such paths.
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                id = (string)data["id"];
                if (string.IsNullOrEmpty(id))
                {
                    request.Failed("external/update-book requires a book 'id'");
                    return;
                }

                if (RefuseIfTeamCollection(request, "external/update-book"))
                    return;

                var keepPlace = (bool?)data["keepPlace"] ?? false;
                var added =
                    _collectionModel.BookInfoFromCollectionAndId(
                        _collectionModel.TheOneEditableCollection.PathToDirectory,
                        id
                    ) == null;

                // Only an AI asks for keepPlace. BloomBridge means to replace the book.
                if (keepPlace && _bookLocks.WasTakenBack(id))
                {
                    request.Failed(kTakenBackMessage);
                    return;
                }
                // The lock had Bloom save what the person typed. Without one, we would throw that away. The lock can
                // have gone because the person opened the collection again meanwhile.
                if (
                    keepPlace
                    && _tabSelection.ActiveTab == WorkspaceTab.edit
                    && _collectionModel.GetSelectedBookOrNull()?.ID == id
                    && !_bookLocks.IsLocked(id)
                )
                {
                    request.Failed(kNotLockedMessage);
                    return;
                }
                // Before we read the book, because a locked book is not brought up to date.
                _bookLocks.ReleaseToReadAgain(id);
                var bookInfo = ReadBookAgain(id, keepPlace);

                if (bookInfo == null)
                {
                    // Even after reloading the collection we cannot find a book with this id on disk.
                    // The update did not land, so report failure rather than a false-positive
                    // "Added/Updated" notification that would hide the real problem from the caller.
                    request.Failed("external/update-book could not find a book with id " + id);
                    return;
                }

                if (keepPlace)
                {
                    request.PostSucceeded();
                    return;
                }

                string title = bookInfo.Title ?? bookInfo.QuickTitleUserDisplay ?? "";
                // Intentionally NOT localized: this is a developer/operator-facing notification driven by
                // an external automation tool. We include a timestamp and keep the toast up for a few
                // minutes so the user can see, after the fact, that (and when) an external update landed.
                var timestamp = DateTime.Now.ToString("h:mm:ss tt");
                var verb = added ? "Added" : "Updated";
                var message = $"{verb} book \"{title}\" ({timestamp})";
                ToastService.ShowToast(text: message, durationSeconds: 180);

                request.PostSucceeded();
            }
            catch (Exception e)
            {
                Logger.WriteError("external/update-book failed for book id " + id, e);
                request.Failed("external/update-book failed: " + e.Message);
            }
        }
    }
}
