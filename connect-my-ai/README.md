# Connect my AI

For the Bloom team; the person's Claude does not need this page. The folder teaches a Bloom user's own Claude to work on
their books. It will ship inside Bloom, so that it matches that version of Bloom. The plan is in
[docs/connect-my-ai/PLAN.md](../docs/connect-my-ai/PLAN.md), and the measurements behind it in
[WAYS-TO-ACT.md](../docs/connect-my-ai/WAYS-TO-ACT.md).

| Part | What it is |
| --- | --- |
| `SKILL.md` | what Claude reads first: the first look, the way of working for any job, and an index of everything else |
| `core/` | what holds for every job: what Bloom does to a book and when, the tools, working safely, talking with the person |
| `format/` | what a Bloom book is on disk |
| `features/` | an index of what Bloom can do and where it is in the window. Claude reads it only through `tools/features/find-feature.mjs`. `features/README.md` says how to keep it true |
| `tools/` | Node scripts that any job can use. `core/tools.md` lists them by the question that they answer |
| `skills/` | one folder for each common job, with its steps and perhaps a tool of its own |

`tools/bloom/` asks Bloom itself, through the local API of a running Bloom or a `Bloom.exe` command.

## What goes where

**The core is generic.** The person's Claude must be able to do a request that nobody planned for from the core alone. A
fact about Bloom belongs in the core or in `format/`, even when we found it while doing one kind of job, because the
next job needs it too. How Bloom chooses a theme for an old book came from the job of removing blank strips, and every
layout job needs it. Advice for one kind of request does not belong in the core.

**A skill earns its place** when all of this holds:

1. Real users ask for it often.
2. It saves much time, or prevents a mistake that we have seen.
3. A capable agent that has only the core does the job clearly worse.

| Skill | What it prevents or saves |
| --- | --- |
| `remove-empty-panes` | Text left touching the picture or the paper's edge, while all checks pass. The tools save writing some 300 lines of a pane parser. Their verdicts are suggestions: in a trial 7 of 96 were wrong, and the agent's own rehearsal found it |
| `find-misspellings` | Hundreds of false finds that are grammar. The tool saves a program that every agent wrote again, and wrote differently |
| `big-book` | Text far too small, front pages for phones in a paper book, logos lost without a word |
| `black-and-white` | Muddy or broken pictures from the usual conversion, which no command in our first version avoided |

**The first condition is assumed for all four.** John gave these requests as examples, and nobody has counted how often
users ask for them. Check it with the first users, and take out a skill that nobody needs.

Two ideas are not skills. Changing a voice in recordings has never been tried, so there is no mistake to prevent; what
we know is in `core/pictures-and-sound.md`. Adding a page of questions turned out to need only facts about Bloom, which
are in `format/adding-a-page.md` and `format/translation-groups.md`.

## Adding a skill

1. Try the request with a fresh Claude that has only the core. Write down where it was wrong or slow.
2. Put each fact about Bloom that was missing into the core or `format/`. Try again. Often that is enough.
3. If not, make `skills/<name>/SKILL.md`, with a `name` and a `description` that says when to use it. Keep to what an
   agent got wrong or could not know. End with how to tell that the job is done.
4. A tool for only this job goes in the same folder, with tests, and imports what it shares from `../../tools/lib/`.
5. Add one line to the table in `SKILL.md`: what the person wants when it should be opened. Nothing else in the core may
   depend on it.

## Writing for the person's Claude

Plain words, and the names that Bloom and the code use. The reason stands beside each instruction. Each paragraph makes
sense by itself, because Claude may land in the middle. Say what nobody has tried, and take the remark out when somebody
has. Notes for us belong in this file or in a comment in the code.

## Trying it

1. Copy a collection to a place outside your real ones, and use only the copy.
2. Start Claude Code, or the Code tab of Claude Desktop, in a folder that is **not** the BloomDesktop repo, where it
   would read our developer instructions too.
3. Paste the words that Bloom's button for this gives a person. If your Bloom does not have the button yet, write them
   yourself: the path of `SKILL.md`, the folder of the collection, and the path of a Node.
4. Ask in a user's words: "I have all these blank strips between the pictures and the text in my books. Take them out."
5. Notice where it was wrong or slow, or talked like a programmer. Fix the page that should have told it, and try again
   in a new conversation.

The tools need Node 20 or later, and the snapshots need Git.
`node --test` on the `*.test.mjs` files runs the tests: `node --test "connect-my-ai/**/*.test.mjs"`.

## Keeping it true

A page here is a promise to somebody who cannot check it. When you change how Bloom reads or writes a book, look for the
page that describes it. `format/validation.md` is generated: change `tools/validate/lib/rules.mjs` and run
`tools/validate/write-rule-docs.mjs`.

The format pages began as `docs/bloom-format` in the BloomBridge repo and were checked against Bloom's source in
December 2026. When a page and the source disagree, the source is right. Where to look:

| Page | Source |
| --- | --- |
| `core/looking-at-pages.md` | `basePage.less` (`overflow`); in the bloom-player repo `scrolling.ts` and `bloom-player-content.less`; `HydrateBookCommand.cs` |
| `core/what-a-reader-misses.md` | `AccessibilityCheckers.cs`, `accessibilityChecklist.tsx`, `LibraryPublishSteps.tsx`, `Book.RemoveBlankPages` |
| `core/what-bloom-does.md` | `Book.EnsureUpToDate`, `BookSelection.SelectBook`, `BookProcessor.cs`, `AppearanceMigrator`, `AppearanceSettings.GetThemeAndSubstituteCss`, `CreateArtifactsCommand.cs`, `PublishHelper.MakeDeviceXmatterTempBook` |
| `format/adding-a-page.md` | `Book.InsertPageAfter`, `BookStarter.SetupPage`, `SetupIdAndLineage`, `UniqueifyIds`, `HtmlDom.GetTemplateStyleSheets`, `PublishHelper.cs`, `updateVideoInContainer` in `bloomVideo.ts` |
| `format/appearance.md` | `AppearanceSettings.cs`, `src/content/appearanceThemes/`. The names of the settings were checked, and not that each has an effect in every theme |
| `format/book-folder.md` | `BookStorage.cs` (`FindBookHtmlInFolder`, `CleanupUnusedSupportFiles`, `SanitizeNameForFileSystem`), `ImageUpdater.cs`, `UrlPathString.cs` |
| `format/canvas.md` | `src/BloomBrowserUI/bookEdit/js/canvasElementManager/`, `canvasElementConstants.ts`, `getDefaultBubbleSpec` and `makeTail` in comicaljs, `FeatureRegistry.cs` (`Canvas`), `BookStorage.MigrateToLevel5CanvasElement`, `MigrateToLevel7BloomCanvas`; `HtmlDom.GetImageTransparencyMode`, `ImageGalleryApi.cs`, `motionTool.tsx` |
| `format/collection-folder.md` | `CollectionSettings.cs`, `BookCollection.LoadBooks`, `BookInfo.CheckForDuplicateInstanceIdsAndRepair`, `BookStorage.Duplicate`, `BookStorage.SetBookName`, `CollectionModel.moveBookIntoThisCollection`, `src/BloomExe/TeamCollection/` |
| `format/data-div.md` | `BookData.cs`. Its opening comment is the best description. `BookStarter.SetOriginalCopyrightAndLicense`, `BookCopyrightAndLicense.cs` |
| `format/html-structure.md` | `XmlHtmlConverter.cs`, `HtmlDom.ValidateBook`, the history above `kMaintenanceLevel` in `BookStorage.cs` |
| `format/meta-json.md` | `BookMetaData` in `BookInfo.cs`, `BookInfo.SetLicenseAndCopyrightMetadata`, `BookMetadataApi.cs`, `Book.UpdateMetadataFeatures` |
| `format/origami.md` | `origami.ts` (`closeClickHandler`, `setupLayoutMode`), `src/BloomBrowserUI/lib/split-pane/`, `BookStorage.FixProblematicSplitPaneMarginBoxes`, the "Padding" section of `basePage.less` |
| `format/pages.md` | `SizeAndOrientation.cs`, `Layout.cs`, `HtmlDom.UpdatePageNumberAndSideClassOfPages`, `BookStorage.RepairEmptyPages` |
| `format/picture-descriptions.md` | `imageDescription.tsx` (`onCheckChanged`), `EpubMaker.HandleImageDescriptions`, `AccessibilityCheckers.cs`; `narration.ts` in the bloom-player repo |
| `format/readers.md` | `ReadersApi.cs`, `DecodableReaderToolSettings.cs`, `ReaderSettings.ts`, `decodableStagesUtils.ts`, `Book.SetIsDecodable`, `BookData.UpdateToolRelatedDataFromBookInfo` |
| `format/styles.md` | `StyleEditor.ts` (`getPointSizes`), `StyleSheetLinkSorter.cs`, `BookStorage.OrderedPrefixesOfCssFilesToSort…`, `EnsureHasLinksToStylesheets`, `Book.UpdateCollectionRelatedStylesAndSettings`, `AppearanceSettings.ShouldUseCustomBookStyles` |
| `format/talking-books.md` | `audioRecording.ts`, `recordable.ts`, `AudioProcessor.cs`, `Book.AddMissingAudioDurations`, `Book.FixDuplicateAudioIdInBookPages`. `recordingmd5` is made from the browser's `innerText` without `\|`. Of 946 recorded sentences from Bloom Library, 80% matched the text in the file, and we do not know whether the rest were really changed |
| `format/translation-groups.md` | `TranslationGroupManager.cs`, `translationGroupLanguages.ts`, `TextBoxProperties.ts`, `inlineImages.ts`, `sortOutTabindexValues` in `audioRecording.ts` |
| `format/xmatter.md` | `XMatterHelper.cs`, `Book.BringXmatterHtmlUpToDate`, `customXmatterPage.tsx`, `BookData.UpdateOneElementFromDataSet`, `adjustBackgroundImageSizeToFit`, `src/content/templates/xMatter/bloom-xmatter-mixins.pug` |
