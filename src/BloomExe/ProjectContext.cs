using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;
using Autofac;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionCreating;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.FontProcessing;
using Bloom.ImageProcessing;
using Bloom.MiscUI;
using Bloom.Publish;
using Bloom.Publish.AccessibilityChecker;
using Bloom.Publish.BloomPub;
using Bloom.Publish.Epub;
using Bloom.Publish.PDF;
using Bloom.Publish.Rab;
using Bloom.Publish.Video;
using Bloom.Spreadsheet;
using Bloom.TeamCollection;
using Bloom.ToPalaso;
using Bloom.Utils;
using Bloom.web;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using Bloom.Workspace;
using BloomTests.web.controllers;
using SIL.Code;
using SIL.Extensions;
using SIL.IO;
using SIL.Reporting;

namespace Bloom
{
    public class ProjectContext : IDisposable
    {
        /// <summary>
        /// Any resources which belong only to this project will be tracked by this,
        /// and disposed of along with this ProjectContext class
        /// </summary>
        private ILifetimeScope _scope;

        /// <summary>
        /// The application-level server we registered our project-level API endpoints on. Kept so that
        /// Dispose can take them off again without having to resolve anything. See
        /// ReleaseApplicationLevelProjectState. (BL-16678)
        /// </summary>
        private BloomServer _server;

        /// <summary>
        /// The application-level BookSelection and BookRenamedEvent, which our project-level objects
        /// subscribe to. Kept so that Dispose can take those subscriptions off again, including the
        /// ones made by objects that never unsubscribe. See ReleaseApplicationLevelProjectState.
        /// (BL-17439)
        /// </summary>
        private BookSelection _bookSelection;
        private BookRenamedEvent _bookRenamedEvent;

        //		private CommandAvailabilityPublisher _commandAvailabilityPublisher;
        public Form ProjectWindow { get; private set; }

        public string SettingsPath { get; private set; }

        private CollectionLock _collectionLock;

        /// <summary>See CollectionLock.IsOpenInAnotherBloom.</summary>
        internal bool IsCollectionOpenInAnotherBloom => _collectionLock.IsOpenInAnotherBloom();

        /// <summary>
        /// Start things up so all the collection-specific objects we need can be created.
        /// </summary>
        /// <param name="projectSettingsPath"></param>
        /// <param name="parentContainer"></param>
        /// <param name="justEnoughForHtmlDialog">If true, we're aiming for the minimum init that will
        /// let us display an HTML dialog. Currently this will be the JoinTeamCollection dialog.
        /// We need the BloomServer running (so we can make API requests, including for localization).
        /// We can avoid a lot of other expensive stuff.</param>
        public ProjectContext(
            string projectSettingsPath,
            IContainer parentContainer,
            bool justEnoughForHtmlDialog = false
        )
        {
            Logger.WriteMinorEvent("starting to construct the project context");
            // Before anything in our scope can subscribe to them, so that a failure part way through
            // still lets Dispose take those subscriptions off. (BL-17439)
            _bookSelection = parentContainer.Resolve<BookSelection>();
            _bookRenamedEvent = parentContainer.Resolve<BookRenamedEvent>();
            try
            {
                // Settle which settings file we are really opening before anything uses the path. The
                // caller's may not exist: the name is not always the folder's (BL-16679).
                SettingsPath = GetRealSettingsPath(projectSettingsPath);

                _collectionLock = new CollectionLock(SettingsPath);
                // Only lock a file that is there to be locked. GetRealSettingsPath hands back the path
                // it was given when the folder holds no .bloomCollection at all, and Lock() rethrows in
                // a DEBUG build -- which would replace the clear "could not find a .bloomCollection
                // file in ..." that GetCollectionSettings throws with a bare FileNotFoundException
                // about the lock, sending the next developer to look in the wrong place. (BL-16678)
                if (RobustFile.Exists(SettingsPath))
                {
                    _collectionLock.Lock();
                    // Editing needs a writable folder; a command-line run (the harvester, font
                    // analytics, bulk upload) may only read. Check before the Team Collection
                    // manager syncs the collection's files, so that an unwritable folder is
                    // reported as such rather than as a Team Collection failure. (BL-16728)
                    if (!Program.RunningInConsoleMode)
                        FolderWriteCheck.ThrowIfCollectionFolderNotWritable(
                            Path.GetDirectoryName(SettingsPath)
                        );
                }

                // BL-8019: A couple lines down, BuildSubContainerForThisProject() starts BloomServer with the new project.
                // While we are starting (or restarting, in the case of switching collections) BloomServer we need to use
                // the WinFormsExceptionHandler mechanism, which doesn't use a browser.
                // The ProblemReportApi, which uses the browser (and therefore BloomServer) isn't available to us
                // while BloomServer is starting up. By the time WorkspaceView comes online and sets the error reporting
                // to the ProblemReportApi mechanism, BloomServer will be up and running again.
                ErrorReport.OnShowDetails = null;
                FatalExceptionHandler.UseFallback = true;

                BuildSubContainerForThisProject(SettingsPath, parentContainer);

                _scope
                    .Resolve<CollectionSettings>()
                    .CheckAndFixDependencies(
                        _scope.Resolve<BloomFileLocator>(),
                        _scope.Resolve<XMatterPackFinder>(),
                        // A command-line run (the harvester, for one) uses the collection as it
                        // finds it.
                        !Program.RunningInConsoleMode
                            && _scope.Resolve<TeamCollectionManager>().OkToEditCollectionSettings
                    );

                if (!justEnoughForHtmlDialog)
                    ProjectWindow = _scope.Resolve<Shell>();

                ToolboxView.SetupToolboxForCollection(Settings);
                _scope.Resolve<TeamCollectionManager>().Settings = Settings;
            }
            catch (Exception ex)
            {
                Logger.WriteError(ex);
                // If we fail to build the subcontainer, we have to clean up after ourselves: Program
                // assigns _projectContext only once this constructor returns, so on this path nobody
                // else has a reference to us and nobody else can dispose us. Dispose unlocks the
                // collection, so the user can try again (or at least not be locked out of the
                // collection), and disposes whatever project-scoped objects we did manage to build --
                // the Shell and its WebView2 browsers, the file watchers, and the rest of the scope.
                // Left running, those can keep Bloom from ever exiting, which is part of what left it
                // lingering as a zombie process. (BloomServer itself is application-level, resolved
                // from the parent container, so it is not ours to shut down -- but the endpoint handlers
                // we registered on it are ours to remove, and failing to is what stopped the next
                // collection from opening. See ReleaseApplicationLevelProjectState.)
                // (BL-16679, BL-16678)
                try
                {
                    Dispose();
                }
                catch (Exception disposeError)
                {
                    // Tearing down a half-built project can fail in its own right. If we let that
                    // exception out, it would replace the one that actually explains what went
                    // wrong, both for the user's problem report and for the log entry above.
                    Logger.WriteError(
                        "Error disposing a ProjectContext that failed to build",
                        disposeError
                    );
                }
                throw;
            }
        }

        /// ------------------------------------------------------------------------------------
        protected void BuildSubContainerForThisProject(
            string projectSettingsPath,
            IContainer parentContainer
        )
        {
            var commandTypes = new[]
            {
                typeof(CutCommand),
                typeof(CopyCommand),
                typeof(PasteCommand),
                typeof(UndoCommand),
            };

            var editableCollectionDirectory = Path.GetDirectoryName(projectSettingsPath);
            try
            {
                _scope = parentContainer.BeginLifetimeScope(builder =>
                {
                    //BloomEvents are by nature, singletons (InstancePerLifetimeScope)
                    builder
                        .RegisterAssemblyTypes(Assembly.GetExecutingAssembly())
                        .InstancePerLifetimeScope()
                        // Didn't work .Where(t => t.GetInterfaces().Contains(typeof(Bloom.Event<>)));
                        .Where(t => t is IEvent);

                    //Other classes which are also  singletons
                    builder
                        .RegisterAssemblyTypes(Assembly.GetExecutingAssembly())
                        .InstancePerLifetimeScope()
                        .Where(t =>
                            new[]
                            {
                                typeof(TemplateInsertionCommand),
                                typeof(EditBookCommand),
                                typeof(SelectedTabAboutToChangeEvent),
                                typeof(SelectedTabChangedEvent),
                                typeof(CollectionClosing),
                                typeof(PageListChangedEvent), // REMOVE+++++++++++++++++++++++++++
                                typeof(BookRefreshEvent),
                                typeof(BookSavedEvent),
                                typeof(PageRefreshEvent),
                                typeof(BookDownloadStartingEvent),
                                typeof(CurrentEditableCollectionSelection),
                                typeof(RelocatePageEvent),
                                typeof(QueueRenameOfCollection),
                                typeof(PageSelection),
                                typeof(LocalizationChangedEvent),
                                typeof(ControlKeyEvent),
                                typeof(BookStatusChangeEvent),
                                typeof(EditingModel),
                                typeof(EditingView),
                                typeof(PublishModel),
                                typeof(AudioRecording),
                                typeof(BookSettingsApi),
                                typeof(StylesAndFontsApi),
                                typeof(SpreadsheetApi),
                                typeof(BookMetadataApi),
                                typeof(AiImageEditorApi),
                                typeof(IndicatorInfoApi),
                                typeof(PublishToBloomPubApi),
                                typeof(PublishPdfApi),
                                typeof(PublishAudioVideoAPI),
                                typeof(PublishEpubApi),
                                typeof(RabPublishApi),
                                typeof(AccessibilityCheckApi),
                                typeof(CollectionSettingsApi),
                                typeof(E2eTestingApi),
                                typeof(FeatureStatusApi),
                                typeof(CollectionTabView),
                                typeof(CollectionApi),
                                typeof(RegistrationApi),
                                typeof(PageControlsApi),
                                typeof(ReadersApi),
                                typeof(PageTemplatesApi),
                                typeof(AddOrChangePageApi),
                                typeof(BloomWebSocketServer),
                                typeof(PerformanceMeasurement),
                                typeof(KeyboardingConfigApi),
                                typeof(ImageApi),
                                typeof(MusicApi),
                                typeof(PageListApi),
                                typeof(TalkingBookApi),
                                typeof(ToolboxApi),
                                typeof(TeamCollectionApi),
                                typeof(BrandingSettings),
                                typeof(AppApi),
                                typeof(SignLanguageApi),
                                typeof(AudioSegmentationApi),
                                typeof(FileIOApi),
                                typeof(EditingViewApi),
                                typeof(ImageGalleryApi),
                                typeof(AnalyticsApi),
                                typeof(ProblemReportApi),
                                typeof(FontsApi),
                                typeof(BulkBloomPubCreator),
                                typeof(PublishApi),
                                typeof(LibraryPublishApi),
                                typeof(AccountApi),
                                typeof(GatewayApi),
                                typeof(AvatarApi),
                                typeof(WorkspaceApi),
                                typeof(BookCollectionHolder),
                                typeof(WorkspaceTabSelection),
                                typeof(CopyrightAndLicenseApi),
                                typeof(ExternalApi),
                                typeof(ExternalPrograms.BloomUIState),
                                typeof(ExternalPrograms.BookLocks),
                                typeof(ExternalPrograms.BookLockApi),
                                typeof(ExternalPrograms.ProcessBookApi),
                                typeof(ExternalPrograms.AiImagesApi),
                                typeof(AiChat.AiChatApi),
                                typeof(BrandingPreviewApi),
                                typeof(GameThemeEditorApi),
                                typeof(PublishView),
                            }.Contains(t)
                        );

                    builder
                        .RegisterAssemblyTypes(Assembly.GetExecutingAssembly())
                        .InstancePerLifetimeScope()
                        // Mono 5's compiler requires this to be a lambda expression, not a method group.
                        // Otherwise compiling fails with "error CS0122: 'PolyfillExtensions.Contains(string, char)' is inaccessible due to its protection level".
                        .Where((arg) => commandTypes.Contains(arg))
                        .As<ICommand>();

                    //This deserves some explanation:
                    //*every* collection has a "*.BloomCollection" settings file. But the one we make the most use of is the one editable collection
                    //That's why we're registering it... it gets used all over. At the moment (May 2012), we don't ever read the
                    //settings file of the collections we're using for sources.
                    // It's important to create the TC manager before we create CollectionSettings, as its constructor makes sure
                    // we have a current version of the file that CollectionSettings is built from.
                    builder
                        .Register<TeamCollectionManager>(c => new TeamCollectionManager(
                            projectSettingsPath,
                            c.Resolve<BloomWebSocketServer>(),
                            c.Resolve<BookStatusChangeEvent>(),
                            c.Resolve<BookSelection>(),
                            c.Resolve<CollectionClosing>(),
                            c.Resolve<BookCollectionHolder>(),
                            _collectionLock,
                            c.Resolve<BookRenamedEvent>()
                        ))
                        .InstancePerLifetimeScope();
                    builder
                        .Register<ITeamCollectionManager>(c => c.Resolve<TeamCollectionManager>())
                        .InstancePerLifetimeScope();
                    builder
                        .Register<CollectionSettings>(c =>
                        {
                            c.Resolve<TeamCollectionManager>();
                            return GetCollectionSettings(projectSettingsPath);
                        })
                        .InstancePerLifetimeScope();
                    // (There used to be a try/catch around the three registrations above whose catch
                    // just returned. Registering doesn't run any of these lambdas, so it could hardly
                    // fire; if it ever did, returning here abandoned every registration below, and the
                    // user got an Autofac ComponentNotRegisteredException naming some unrelated type
                    // instead of the real cause. The constructor now disposes and reports properly, so
                    // letting the exception out is both safe and much easier to diagnose. BL-16678)

                    builder
                        .Register<CollectionModel>(c => new CollectionModel(
                            editableCollectionDirectory,
                            c.Resolve<CollectionSettings>(),
                            c.Resolve<BookSelection>(),
                            c.Resolve<SourceCollectionsList>(),
                            c.Resolve<BookCollection.Factory>(),
                            c.Resolve<EditBookCommand>(),
                            c.Resolve<CreateFromSourceBookCommand>(),
                            c.Resolve<BookServer>(),
                            c.Resolve<CurrentEditableCollectionSelection>(),
                            c.Resolve<BookThumbNailer>(),
                            c.Resolve<TeamCollectionManager>(),
                            c.Resolve<BloomWebSocketServer>(),
                            c.Resolve<BookCollectionHolder>(),
                            c.Resolve<LocalizationChangedEvent>()
                        ))
                        .InstancePerLifetimeScope();

                    // Keep in sync with OptimizedFileLocator: it wants to return the object created here.
                    builder
                        .Register<IChangeableFileLocator>(c => new BloomFileLocator(
                            c.Resolve<CollectionSettings>(),
                            c.Resolve<XMatterPackFinder>(),
                            GetFactoryFileLocations(),
                            GetFoundFileLocations(),
                            GetAfterXMatterFileLocations()
                        ))
                        .InstancePerLifetimeScope();

                    builder.Register<LanguageSettings>(c =>
                    {
                        var librarySettings = c.Resolve<CollectionSettings>();
                        var preferredSourceLanguagesInOrder = new List<string>();
                        preferredSourceLanguagesInOrder.Add(librarySettings.Language2.Tag);
                        if (
                            !String.IsNullOrEmpty(librarySettings.Language3.Tag)
                            && librarySettings.Language3.Tag != librarySettings.Language2.Tag
                        )
                            preferredSourceLanguagesInOrder.Add(librarySettings.Language3.Tag);

                        return new LanguageSettings(
                            librarySettings.Language1.Tag,
                            preferredSourceLanguagesInOrder
                        );
                    });
                    builder.Register<XMatterPackFinder>(c =>
                    {
                        var locations = new List<string>();
                        locations.Add(BloomFileLocator.GetFactoryXMatterDirectory());
                        locations.Add(XMatterAppDataFolder);
                        locations.Add(XMatterCommonDataFolder);
                        return new XMatterPackFinder(locations);
                    });

                    builder
                        .Register<SourceCollectionsList>(c =>
                        {
                            var l = new SourceCollectionsList(
                                c.Resolve<Book.Book.Factory>(),
                                c.Resolve<BookStorage.Factory>(),
                                editableCollectionDirectory,
                                SourceRootFolders()
                            );
                            return l;
                        })
                        .InstancePerLifetimeScope();

                    builder
                        .Register<ITemplateFinder>(c =>
                        {
                            return c.Resolve<SourceCollectionsList>();
                        })
                        .InstancePerLifetimeScope();

                    builder.RegisterType<BloomLibraryBookApiClient>().AsSelf().SingleInstance();

                    // The avatar cache holds an in-memory known-photo map and disk cache shared across
                    // the app (account menu + Team Collection avatars); it must be a single shared
                    // instance, not one-per-lifetime-scope, so a child-scope resolve can't get a second
                    // copy with a stale map.
                    //
                    // Register with an explicit factory rather than RegisterType<AvatarCache>(). Its
                    // constructor has an OPTIONAL `string cacheFolder = null` parameter (a test seam),
                    // and a plain string IS registered in this container (editableCollectionDirectory,
                    // just below). Autofac injects a registered service into an optional parameter when
                    // one exists, so RegisterType would hand AvatarCache the collection directory as its
                    // cache folder -- scattering avatar cache files into the user's collection folder and
                    // defeating the "app-wide, survives restart" design. `new AvatarCache()` forces the
                    // parameterless path so it uses the intended app-data folder.
                    builder.Register(c => new AvatarCache()).AsSelf().SingleInstance();

                    // Enhance: may need some way to test a release build in the sandbox.
                    builder.Register(c => CreateBloomS3Client()).AsSelf().SingleInstance();
                    builder.RegisterType<BookUpload>().AsSelf().SingleInstance();

                    //TODO: this gave a stackoverflow exception
                    //				builder.Register<WorkspaceModel>(c => c.Resolve<WorkspaceModel.Factory>()(rootDirectoryPath)).InstancePerLifetimeScope();
                    //so we're doing this
                    builder
                        .Register(c => editableCollectionDirectory)
                        .InstancePerLifetimeScope();

                    builder.RegisterType<CreateFromSourceBookCommand>().InstancePerLifetimeScope();
                    builder.Register<Func<WorkspaceView>>(c =>
                        () =>
                        {
                            var factory = c.Resolve<WorkspaceView.Factory>();

                            // Removing this check because finding "web" anywhere in the path is problematic.
                            // This was discovered by a user whose username included "web" (https://jira.sil.org/browse/BL-688)
                            // It appears this code block was for some experimental development but no longer works anyway.
                            //					if (projectSettingsPath.ToLower().Contains("web"))
                            //					{
                            //						return factory(c.Resolve<WebLibraryView>());
                            //					}
                            //					else
                            //					{
                            WorkspaceView wsv = factory();
                            return wsv;
                            //					}
                        }
                    );

                    builder.RegisterType<AccessibilityCheckWindow>();
                });

                /*
                this is from spike, which worked, but we aren't using (yet)
                var allCommands = from c in commandTypes select _scope.Resolve(c) as ICommand;
                _commandAvailabilityPublisher = new CommandAvailabilityPublisher(allCommands);
                */
                Logger.WriteMinorEvent("completed initializing project context");
            }
            catch (FileNotFoundException error)
            {
                MessageBox.Show(
                    "Bloom was not able to find all its bits. This sometimes happens when upgrading to a newer version. To fix it, please run the installer again and choose 'Repair', or uninstall and reinstall. We truly value your time and apologize for wasting it. The error was:"
                        + Environment.NewLine
                        + Environment.NewLine
                        + error.Message,
                    "Bloom Installation Problem",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                ProgramExit.Exit();
                // Don't fall through. This used to, straight into code that dereferences the _scope we
                // just failed to build, so what the user and Sentry actually got was a
                // NullReferenceException naming nothing useful instead of the missing file. Throwing
                // lets our constructor dispose us and the real exception reach the log and the report.
                // (BL-16678)
                throw;
            }

            // Remember the server in a field as well: it is application-level, so the endpoint handlers
            // we are about to register on it outlive us, and Dispose has to be able to take them off
            // again even when resolving things has stopped working. See
            // ReleaseApplicationLevelProjectState. (BL-16678)
            var server = _server = parentContainer.Resolve<BloomServer>();
            var collectionSettings = _scope.Resolve<CollectionSettings>();
            server.SetCollectionSettingsDuringInitialization(collectionSettings);
            // Let the application-level CommonApi (which can't take a project dependency in its
            // constructor) report this collection's folder via common/instanceInfo, so external tools
            // can pick the right running Bloom when several are open.
            web.controllers.CommonApi.CurrentCollectionSettings = collectionSettings;
            ExternalPrograms.BloomUIState.Current = _scope.Resolve<ExternalPrograms.BloomUIState>();
            ExternalPrograms.BookLocks.Current = _scope.Resolve<ExternalPrograms.BookLocks>();
            server.EnsureListening();

            // A few APIs are now registered in the constructor of ApplicationContainer
            _scope.Resolve<AudioRecording>().RegisterWithApiHandler(server.ApiHandler);

            _scope
                .Resolve<BloomWebSocketServer>()
                .Init(BloomServer.WebSocketPort.ToString(CultureInfo.InvariantCulture));
            HelpLauncher.RegisterWithApiHandler(server.ApiHandler);
            ToolboxView.RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PageTemplatesApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AddOrChangePageApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PublishApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PublishToBloomPubApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<RabPublishApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PublishPdfApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PublishAudioVideoAPI>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PublishEpubApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AccessibilityCheckApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<CollectionSettingsApi>().RegisterWithApiHandler(server.ApiHandler);
            // Endpoints that exist only to support end-to-end/visual-regression testing. They let a
            // caller do things no real user should, so we register them only when Bloom was launched
            // in e2e test mode (--e2e); a normal run never exposes them, in any build configuration.
            if (Program.RunningE2eTests)
                _scope.Resolve<E2eTestingApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<FeatureStatusApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<CollectionApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<RegistrationApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<BookCommandsApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<SpreadsheetApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PageControlsApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<KeyboardingConfigApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<BookSettingsApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<StylesAndFontsApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<BookMetadataApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AiImageEditorApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<IndicatorInfoApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<ImageApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<ReadersApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<MusicApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PageListApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<TalkingBookApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<ToolboxApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<TeamCollectionApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AppApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<SignLanguageApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AudioSegmentationApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<ProblemReportApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<CopyrightAndLicenseApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<GameThemeEditorApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<FileIOApi>().RegisterWithApiHandler(server.ApiHandler);
            // ProgressDialogApi is registered once, application-wide, by ApplicationContainer: a
            // progress dialog has to be possible before any collection is open. Registering it
            // here as well would be a duplicate key in the endpoint dictionary, which throws --
            // and application-level registrations are deliberately NOT cleared between
            // collections, so the second one would never go away. This is the same arrangement as
            // CommonApi and NewCollectionWizardApi, which likewise appear only there.
            _scope.Resolve<EditingViewApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<ImageGalleryApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<LibraryPublishApi>().RegisterWithApiHandler(server.ApiHandler);
            var accountApi = _scope.Resolve<AccountApi>();
            accountApi.RegisterWithApiHandler(server.ApiHandler);
            accountApi.RestoreSavedLoginIfAny();
            _scope.Resolve<GatewayApi>().RegisterWithApiHandler(server.ApiHandler);
            // Register the avatar endpoint. (The persisted known-photo map that gives a previously
            // logged-in user their nicer avatar source across restarts is loaded lazily by AvatarCache
            // on its first use -- serving the first avatar request -- not eagerly here.)
            _scope.Resolve<AvatarApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<PerformanceMeasurement>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<FontsApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<WorkspaceApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<ExternalApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope
                .Resolve<ExternalPrograms.ProcessBookApi>()
                .RegisterWithApiHandler(server.ApiHandler);
            _scope
                .Resolve<ExternalPrograms.AiImagesApi>()
                .RegisterWithApiHandler(server.ApiHandler);
            _scope
                .Resolve<ExternalPrograms.BookLockApi>()
                .RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AiChat.AiChatApi>().RegisterWithApiHandler(server.ApiHandler);
            // What the last Bloom had no time for.
            if (!Program.RunningUnitTests)
                AiChat.AiTranscriptSender.Default.SendWaiting();
            _scope.Resolve<BrandingPreviewApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<LoggerApi>().RegisterWithApiHandler(server.ApiHandler);
            _scope.Resolve<AnalyticsApi>().RegisterWithApiHandler(server.ApiHandler);
        }

        public static string[] SourceRootFolders()
        {
            return new string[]
            {
                BloomFileLocator.FactoryCollectionsDirectory,
                GetInstalledCollectionsDirectory(),
            };
        }

        /// <summary>
        /// The settings file we should really open: the one asked for, or, when that isn't there, the
        /// .bloomCollection that actually is in the same folder. Returns the path it was given when
        /// there is nothing better to offer.
        /// </summary>
        /// <remarks>
        /// The two differ whenever a caller worked the file name out from the folder name, which is not
        /// always what the settings file is called: renaming a collection folder leaves the old file
        /// name behind, and a collection whose name ends with a period gets a folder without it,
        /// because Windows drops trailing periods when it creates a folder (BL-16679). Also, the
        /// TeamCollection manager may have deleted the file while syncing settings.
        /// </remarks>
        internal static string GetRealSettingsPath(string projectSettingsPath)
        {
            // Spell the path the way the disk does, here rather than trusting each caller to have done
            // it: this is the one place every ProjectContext passes through, including the command-line
            // entry points (creating artifacts, bulk upload, font analytics), which never went through
            // Program's normalization. A folder name with a trailing period opens files perfectly well
            // -- Windows normalizes for file APIs -- so without this the un-normalized spelling
            // survives into the FileSystemWatchers, which is the original bug. (BL-16679)
            projectSettingsPath = MiscUtils.GetFullPath(projectSettingsPath);
            if (RobustFile.Exists(projectSettingsPath))
                return projectSettingsPath;
            var folder = Path.GetDirectoryName(projectSettingsPath);
            // Note that TryGetSettingsFilePath wants the FOLDER; it was once passed the settings file
            // path here, which just threw DirectoryNotFoundException, so this repair never worked.
            if (
                !string.IsNullOrEmpty(folder)
                && Directory.Exists(folder)
                && CollectionSettings.TryGetSettingsFilePath(folder, out var realPath)
            )
            {
                return realPath;
            }
            return projectSettingsPath;
        }

        // Get the collection settings. Passed the expected path, but if not found,
        // will look for any other bloomCollection file in the folder.
        public static CollectionSettings GetCollectionSettings(string projectSettingsPath)
        {
            projectSettingsPath = GetRealSettingsPath(projectSettingsPath);
            if (!RobustFile.Exists(projectSettingsPath))
            {
                // There is no collection here to load. Say so, rather than carrying on: the
                // CollectionSettings constructor treats a path that doesn't exist as "make me a new
                // collection there", so we would silently write a default .bloomCollection into the
                // folder (and create the folder) instead of reporting the problem.
                throw new FileNotFoundException(
                    $"Bloom could not find a .bloomCollection file in {Path.GetDirectoryName(projectSettingsPath)}",
                    projectSettingsPath
                );
            }

            return new CollectionSettings(projectSettingsPath);
        }

        internal static BloomS3Client CreateBloomS3Client()
        {
            return new BloomS3Client(BookUpload.UploadBucketNameForCurrentEnvironment);
        }

        /// <summary>
        /// Give the locations of the bedrock files/folders that come with Bloom. These will have priority.
        /// (But compare GetAfterXMatterFileLocations, for further paths that are searched after factory XMatter).
        /// </summary>
        public static IEnumerable<string> GetFactoryFileLocations()
        {
            //bookLayout has basepage.css. We have it first because it will find its way to many other folders, but this is the authoritative one
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                BloomFileLocator.BrowserRoot,
                "bookLayout"
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                BloomFileLocator.BrowserRoot
            );

            //hack to get the distfiles folder itself
            yield return Path.GetDirectoryName(
                FileLocationUtilities.GetDirectoryDistributedWithApplication("localization")
            );

            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                BloomFileLocator.BrowserRoot
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/js")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/js/toolbar")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/css")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/html")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/html/font-awesome/css")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/img")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "images")
            );
            foreach (var dir in ToolboxView.GetToolboxServerDirectories())
                yield return dir;
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/StyleEditor")
            );

            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "collectionsTab/collectionsTabBookPane")
            );

            var x = FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "performance")
            );

            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "performance")
            );

            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "themes/bloom-jqueryui-theme")
            );

            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "lib")
            );
            // not needed: yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(Path.Combine(BloomFileLocator.BrowserRoot,"lib/localizationManager"));
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "lib/long-press")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "lib/split-pane")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "lib/ckeditor/skins/icy_orange")
            );
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "bookEdit/toolbox/talkingBook")
            );
            yield return BloomFileLocator.GetFactoryXMatterDirectory();
            yield return BloomFileLocator.GetProjectSpecificInstalledXMatterDirectory();
            yield return FileLocationUtilities.GetDirectoryDistributedWithApplication(
                Path.Combine(BloomFileLocator.BrowserRoot, "publish/ePUBPublish")
            );
        }

        /// <summary>
        /// Per BL-785, we want to search xMatter/*-XMatter folders (handled by the XMatterPackFinder) before we search
        /// the template folders.
        /// </summary>
        /// <returns></returns>
        public static IEnumerable<string> GetAfterXMatterFileLocations()
        {
            var templatesDir = BloomFileLocator.FactoryTemplateBookDirectory;

            yield return templatesDir;

            foreach (var templateDir in SafeGetDirectories(templatesDir))
            {
                yield return templateDir;
            }

            yield return BloomFileLocator.FactoryCollectionsDirectory;
        }

        /// <summary>
        /// Give the locations of files/folders that the user has installed (plus sample shells)
        /// </summary>
        public static IEnumerable<string> GetFoundFileLocations()
        {
            if (Directory.Exists(BloomFileLocator.SampleShellsDirectory))
            {
                foreach (var dir in SafeGetDirectories(BloomFileLocator.SampleShellsDirectory))
                {
                    yield return dir;
                }
            }

            foreach (var p in GetUserInstalledDirectories())
                yield return p;

            //			ENHANCE: Add, in the list of places we look, this library's "regional library" (when such a concept comes into being)
            //			so that things like IndonesiaA5Portrait.css work just the same as the Factory "A5Portrait.css"
            //			var templateCollectionList = parentContainer.Resolve<SourceCollectionsList>();
            //			foreach (var repo in templateCollectionList.RepositoryFolders)
            //			{
            //				foreach (var directory in Directory.GetDirectories(repo))
            //				{
            //					yield return directory;
            //				}
            //			}
        }

        // This variable is intended to be private to IsTemplateBookFolder(). If for any reason some other method
        // needs to use it, bear in mind that a Dictionary is not thread-safe, and see comments on thread safety of
        // IsTemplateBookFolder
        static Dictionary<string, bool> _mapPathToIsTemplateFolder = new Dictionary<string, bool>();

        // Be careful about thread safety here. This method could be called on any thread that first needs to initialize
        // _userInstalledDirctories. The code that does that makes sure it is initialized on only one thread.
        // If anything else uses this method, it needs to somehow ensure thread safety for access to _mapPathToIsTemplateFolder,
        // while making sure that whatever locking ensures that can't produce a deadlock with the locking code for
        // initializing _userInstalledDirctories.
        static bool IsTemplateBookFolder(string path)
        {
            // Whether a particular book is a template can only change once it's created if a user
            // messes with the files. If they do that and this causes a problem they should be savvy
            // enough to restart Bloom. We possibly do this test on a lot of books, so caching the
            // results is a significant help.
            bool result;
            if (_mapPathToIsTemplateFolder.TryGetValue(path, out result))
                return result;
            var metaData = BookMetaData.FromFolder(path) ?? new BookMetaData();
            result = metaData.IsSuitableForMakingShells || metaData.IsSuitableForMakingTemplates;
            _mapPathToIsTemplateFolder[path] = result;
            return result;
        }

        // BL-8893 Sometimes users can get into a state where a template directory Bloom thinks it should
        // look in is closed to Bloom by system permissions. In that case, skip that directory.
        internal static IEnumerable<string> SafeGetDirectories(string pathToSearch)
        {
            try
            {
                return Directory.GetDirectories(pathToSearch);
            }
            catch (UnauthorizedAccessException uaex)
            {
                Logger.WriteError("Bloom folder access problem: ", uaex);
                return new List<string>();
            }
            catch (DirectoryNotFoundException dnfex)
            {
                Logger.WriteError("Bloom couldn't find a folder: ", dnfex);
                return new List<string>();
            }
        }

        // Lock to ensure only one thread initializes _userInstalledDirectories.
        // Any access to _userInstalledDirectories must lock this.
        private static object _userInstalledDirectoriesLock = new object();
        private static List<string> _userInstalledDirectories;

        public static void ClearUserInstalledDirectoriesCache()
        {
            lock (_userInstalledDirectoriesLock)
            {
                _userInstalledDirectories = null;
            }
        }

        public static IEnumerable<string> GetUserInstalledDirectories()
        {
            lock (_userInstalledDirectoriesLock)
            {
                // Only one thread may initialize this list. For one thing, initializing it is expensive
                // and we don't want it happening in multiple overlapping threads. For another, the
                // initialization uses _mapPathToIsTemplateFolder, which is not thread-safe.
                // Once the list is initialized, it never gets changed (only re-created, after
                // ClearUserInstalledDirectoriesCache() is called) so I believe it is safe to access
                // it without the lock; and I'm very unsure of the implications of holding a lock
                // while yielding a result.
                if (_userInstalledDirectories == null)
                {
                    _userInstalledDirectories = GetUserInstalledDirectoriesInternal().ToList();
                }
            }

            // We do this rather than just returning the list so that if something makes it necessary
            // to clear the cache, we can give a different answer the next time the enumeration
            // is evaluated.
            foreach (var d in _userInstalledDirectories)
                yield return d;
        }

        private static IEnumerable<string> GetUserInstalledDirectoriesInternal()
        {
            //Note: This is ordering may no be sufficient. The intent is to use the versino of a css from
            //the template directory, to aid the template developer (he/she will want to make tweaks in the
            //original, not the copies with sample data). But this is very blunt; we're throwing in every
            //template we can find; so the code which uses this big pot could easily link to the wrong thing
            //if 2 templates used the same name ("styles.css") or if there were different versions of the
            //template on the machine ("superprimer1/superprimer.css" and "superprimer2/superprimer.css").
            //Tangentially related is the problem of a stylesheet of a template changing and messing up
            //a users's existing just-fine document. We have to somehow address that, too.
            if (Directory.Exists(GetInstalledCollectionsDirectory()))
            {
                foreach (var dir in SafeGetDirectories(GetInstalledCollectionsDirectory()))
                {
                    yield return dir;

                    //more likely, what we're looking for will be found in the book folders of the collection
                    foreach (var templateDirectory in SafeGetDirectories(dir))
                    {
                        // Per discussion in BL-6031, we only want to search template books.
                        // For example, if the user downloads a new version of Story Primer,
                        // with a new Story Primer.css, and opens a book that uses that
                        // style sheet, we want them to get the updated style sheet. But if
                        // they just download a new book made from Story Primer, we don't want
                        // them to get an updated (or obsolete) style sheet from there.
                        if (ProjectContext.IsTemplateBookFolder(templateDirectory))
                            yield return templateDirectory;
                    }
                }

                // add those directories from collections which are just pointed to by shortcuts
                foreach (
                    var shortcut in Directory.GetFiles(
                        GetInstalledCollectionsDirectory(),
                        "*.lnk",
                        SearchOption.TopDirectoryOnly
                    )
                )
                {
                    var collectionDirectory = Shortcut.Resolve(shortcut);
                    if (Directory.Exists(collectionDirectory))
                    {
                        foreach (var templateDirectory in SafeGetDirectories(collectionDirectory))
                        {
                            if (ProjectContext.IsTemplateBookFolder(templateDirectory))
                                yield return templateDirectory;
                        }
                    }
                }
            }
        }

        /// <summary>
        /// Where installed collections live (Collections in AppDataPath), worked out without making
        /// any folder; GetInstalledCollectionsDirectory makes it.
        /// </summary>
        public static string InstalledCollectionsPath => Path.Combine(AppDataPath, "Collections");

        /// <summary>
        /// InstalledCollectionsPath, made (with the folders above it) if it isn't there yet.
        /// </summary>
        public static string GetInstalledCollectionsDirectory()
        {
            //we want this path of directories sitting there, waiting for the user
            var collections = InstalledCollectionsPath;
            Directory.CreateDirectory(collections);
            return collections;
        }

        public static string XMatterAppDataFolder
        {
            get
            {
                //we want this path of directories sitting there, waiting for the user
                var d = Path.Combine(AppDataPath, "XMatter");
                Directory.CreateDirectory(d);
                return d;
            }
        }

        public CollectionSettings Settings
        {
            get { return _scope.Resolve<CollectionSettings>(); }
        }

        /// <summary>
        /// The folder in common data (e.g., ProgramData/SIL/Bloom/XMatter) where Bloom looks for shared XMatter files.
        /// This is also where older versions of Bloom installed XMatter.
        /// This folder might not exist! And may not be writeable!
        /// </summary>
        public static string XMatterCommonDataFolder
        {
            get { return GetBloomCommonDataFolder().CombineForPath("XMatter"); }
        }

        internal BloomFileLocator OptimizedFileLocator
        {
            get { return (BloomFileLocator)_scope.Resolve<IChangeableFileLocator>(); }
        }

        public BookServer BookServer
        {
            get { return _scope.Resolve<BookServer>(); }
        }

        internal AiImageEditorApi AiImageEditorApi => _scope.Resolve<AiImageEditorApi>();

        public BookThumbNailer ThumbNailer => _scope.Resolve<BookThumbNailer>();

        public TeamCollectionManager TeamCollectionManager =>
            _scope.Resolve<TeamCollectionManager>();

        /// <summary>
        /// Where Bloom keeps its per-user data (SIL\Bloom in the user's local app data), worked out
        /// without making any folder; GetBloomAppDataFolder makes it.
        /// </summary>
        public static string AppDataPath =>
            Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "SIL",
                "Bloom"
            );

        /// <summary>
        /// AppDataPath, made (with the folders above it) if it isn't there yet.
        /// </summary>
        public static string GetBloomAppDataFolder()
        {
            var d = AppDataPath;
            Directory.CreateDirectory(d);
            return d;
        }

        /// <summary>
        /// Get the directory where common application data is stored for Bloom. Note that this may not exist,
        /// and should not be assumed to be writeable. (We don't ensure it exists because Bloom typically
        /// does not have permissions to create folders in CommonApplicationData.)
        /// </summary>
        /// <returns></returns>
        public static string GetBloomCommonDataFolder()
        {
            return Environment
                .GetFolderPath(Environment.SpecialFolder.CommonApplicationData)
                .CombineForPath("SIL")
                .CombineForPath("Bloom");
        }

        private static void ResetToFallbackHandler()
        {
            ErrorReport.OnShowDetails = null;
            FatalExceptionHandler.UseFallback = true;
        }

        /// <summary>
        /// Undo the marks a project leaves on objects that outlive it: the API endpoint handlers it
        /// registered on the application-level server, the collection it advertised to the
        /// application-level CommonApi, and its subscriptions to the application-level BookSelection
        /// and BookRenamedEvent. Safe to call repeatedly, and with nulls.
        /// </summary>
        /// <remarks>
        /// This is not just tidiness. The next project registers the same endpoint patterns, and
        /// RegisterEndpointHandler throws on a duplicate key -- deliberately, since a real double
        /// registration is a programming error. So handlers left behind by a project that failed to
        /// finish being built make every later collection in that run fail too, with an error naming
        /// whichever endpoint happens to be registered first ("An item with the same key has already
        /// been added. Key: audio/startrecord"), until Bloom is restarted. That is BL-16678, and it is
        /// why this is done from a field rather than by resolving the server, and outside any try that
        /// something else could fail out of first.
        ///
        /// Note that we deliberately do NOT clear the server's own CurrentCollectionSettings. Several
        /// places in BloomServer read it unguarded to serve files relative to the collection folder, so
        /// between one project closing and the next opening -- which is exactly when the Open/Create
        /// Collections dialog is up -- settings describing the collection we just left are a better
        /// answer than null. The next project overwrites them.
        /// </remarks>
        internal static void ReleaseApplicationLevelProjectState(
            BloomServer server,
            BookSelection bookSelection,
            BookRenamedEvent bookRenamedEvent
        )
        {
            // These two outlast every collection, and objects belonging to this one subscribed to them
            // (some, such as WorkspaceModel and PageTemplatesApi, never unsubscribe). Left subscribed,
            // they would go on reacting to book selection and renames after the workspace reopens for
            // a UI language change, a Collection Settings restart or a Team Collection reload. This
            // comes before the server check because our scope can subscribe before we resolve the
            // server. Null, like a null server, means a second Dispose, which must leave alone the
            // subscribers of whatever project is live by then. (BL-17439)
            bookSelection?.ClearProjectLevelSubscribers();
            bookRenamedEvent?.ClearProjectLevelSubscribers();

            // No server means we failed before we ever got hold of one, so we had not registered any
            // handlers and had not advertised our collection either -- there is nothing of ours to take
            // back. Bailing out first also keeps a second Dispose() the no-op it has always been,
            // rather than letting it clear settings that by then belong to a live project.
            if (server == null)
                return;

            // So that common/instanceInfo doesn't report a collection we are not in. Unlike the
            // server's copy, this one is read as "which collection is current", and the collection
            // chooser uses it to decide what to highlight.
            web.controllers.CommonApi.CurrentCollectionSettings = null;
            ExternalPrograms.BloomUIState.Current = null;
            ExternalPrograms.BookLocks.Current = null;

            try
            {
                server.ApiHandler.ClearProjectLevelHandlers();
            }
            catch (ObjectDisposedException)
            {
                // During application shutdown, WinForms can fire Application.ApplicationExit (for
                // example as a worker thread's message context is torn down while publish artifacts are
                // being created, as in the harvester's CreateArtifacts flow). That disposes the
                // ApplicationContainer, so the server and its API handlers may already be gone, in
                // which case there is nothing project-scoped left to clean up.
            }
            catch (Exception e)
            {
                // Anything else is unexpected, so say so -- but this is called from Dispose, ahead of
                // disposing our scope, and letting it out would skip that. (Before this method existed,
                // that was guaranteed by a finally.)
                Logger.WriteError("Error clearing a project's application-level API handlers", e);
            }
        }

        /// ------------------------------------------------------------------------------------
        public void Dispose()
        {
            // Disposing ProjectContext disables api functionality and disposes WorkspaceModel/View, BloomServer, et al.,
            // so we need to resort to our fallback error handler.
            ResetToFallbackHandler();

            // Give the application-level objects back the state they had before this project existed.
            // This runs before anything below that could throw, and without resolving anything, because
            // it is the one part of our teardown that the *next* collection the user opens depends on.
            // (BL-16678)
            //
            // The order also matters, and is why this comes before disposing the scope. Browsers could
            // still be running and trying to call APIs while we are shutting down. Disposing the scope
            // disposes the browsers, after which they shouldn't be able to make requests, but some
            // requests might still be queued up in the server. If we clear the project level handlers
            // first, then those requests could fail because no handler is registered. If we dispose the
            // scope first, then those requests will find the handlers, but they may rely on objects that
            // have been disposed. On the whole, I think it's best to clear the handlers first; that way,
            // at least we avoid mysterious errors in the API handlers due to disposed objects.
            ReleaseApplicationLevelProjectState(_server, _bookSelection, _bookRenamedEvent);
            _server = null;
            _bookSelection = null;
            _bookRenamedEvent = null;

            // Unlock after that, not before: CollectionLock.Unlock rethrows in a DEBUG build, and on the
            // ordinary collection-switch path nothing catches it -- so unlocking first meant a failing
            // unlock could leave the project's API handlers registered, which is the state this whole
            // change exists to prevent. (BL-16678)
            if (_collectionLock != null)
            {
                _collectionLock.Unlock();
            }

            // We can be disposed without a scope: our constructor disposes us if it fails, and it can
            // fail in (or even before) BuildSubContainerForThisProject. Unlocking the collection above
            // is then all there is to do. This also makes Dispose safe to call twice. (BL-16679)
            if (_scope == null)
            {
                GC.SuppressFinalize(this);
                return;
            }

            _scope.Dispose();
            _scope = null;

            //REVIEW: by debugging, I see that _httpServer is already (and properly) disposed of by the
            //_scope.Dispose() above.
            //
            //			if (_httpServer != null)
            //				_httpServer.Dispose();
            //			_httpServer = null;

            //			if(_commandAvailabilityPublisher != null)
            //				_commandAvailabilityPublisher.Dispose();
            //			_commandAvailabilityPublisher = null;

            GC.SuppressFinalize(this);
        }
    }
}
