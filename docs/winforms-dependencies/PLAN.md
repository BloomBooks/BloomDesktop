# Getting rid of WinForms

*Master as of 2026-10-30 (07b63183ac): libpalaso 18.0.0, L10NSharp 12.0.0-beta0006, WebView2
1.0.1518.46. The sections "Our own WinForms code" and "How many PRs" were measured on 2026-12-17
(7306984ea7).*

WinForms is in Bloom for two reasons: our own code uses it, and third-party packages bring it in.
Each has its own sections below.

**Scope: Bloom 6.7.** Each release takes a few steps away from WinForms. In 6.7 we aim to do
everything except the move to Electron itself.

**Direction: Electron, in a later release.** Electron will then own the windows, menus, dialogs,
clipboard and browser, and the C# will run beside it with no UI, serving the same local HTTP API and
web socket that the front end uses today. This decides where each WinForms feature goes in 6.7: to the
front end, or behind a small interface that Electron can take over. Do not port one to another .NET UI
toolkit.

At the end of 6.7, WinForms should be left only in the windows that hold a browser, and in the insides
of a few wrappers ("What stays on WinForms until Electron"). BloomExe will still set `UseWindowsForms`,
but SIL.Windows.Forms, SIL.Media and L10NSharp.Windows.Forms should be gone.

## Our own WinForms code

161 C# files in BloomExe mention `System.Windows.Forms` or `SIL.Windows.Forms`, counting Designer
files. WebView2PdfMaker and BloomFreezeDoctor also set `UseWindowsForms`.

### Classes that nothing uses

These have no callers and can be deleted now: `BloomMetadataEditorDialog`, `TransparentPanel`,
`BulkUploadProgressDlg`, `BetterSplitContainer`, and `FixedToolStripRenderer` (nested in
`Edit/EditingView.cs`).

### Dialogs that become React

Each of these can be ported while Bloom still runs on WinForms. A port should show the dialog inside
the page that is already open wherever there is one, because `ReactDialog` is itself a WinForms
`Form`. C# that opens a dialog and waits for `ShowDialog` to return has to change too: without
WinForms no message loop runs while it waits. Line counts include Designer files.

| Dialog | Lines | Replacement, and what to watch for |
|---|---|---|
| `NewCollectionWizard`, with `CollectionNameControl`, `LanguageLocationControl`, `LanguageFontDetails` and everything in `Wizard/` | about 2,100 | A React wizard. The language page is already React. The wizard also opens from the collection chooser, before any collection is open. Its language menu is the only user of the `ToolStrip` code in `WorkspaceView.cs` and `Extensions.cs`, so that code goes too. |
| `BloomPackInstallDialog` | about 570 | React. It runs from `Program.cs` before a collection is open. |
| `ProgressDialogForeground`, `ProgressDialogBackground`, `MessageLabelProgress` | about 490 | `BrowserProgressDialog`, which already exists. There are 7 call sites. The one in `CLI/ChangeLayoutCommand.cs` has no page to show progress in and should write to the console. |
| `JpegWarningDialog` | about 290 | React, shown by the front end. C# now calls it in the middle of `ShouldBailOutBecauseUserAgreedNotToUseJpeg` and waits for the answer, so the front end has to ask first. |
| `ConfigurationDialog` | about 195 | React. It hosts a template's own `configuration.html`; the one we ship is the Wall Calendar's. `Configurator.cs` also makes a second browser to run the configuration script. |
| `LicenseDialog` | about 195 | React. It shows at startup (`Program.cs`) and from `Publish/PublishModel.cs`. |

### What stays on WinForms until Electron

Electron will replace these, so in 6.7 we only make them thinner.

| Stays | What to do in 6.7 |
|---|---|
| `Shell`, `WorkspaceView`, `ReactControl` | Move what `WorkspaceView` does, besides being a control, to ordinary classes. |
| `Browser`, `WebView2Browser`, `BloomWebView2` | Move the scripts that C# runs in the visible page out (next section). |
| `ReactDialog` (11 places create one) | Show the dialog inside the page wherever a page is open. The few that appear before a collection is open, such as the collection chooser and registration, stay. |
| `OffScreenBrowser`, `HtmlThumbNailer`, and the hidden browsers in `SpreadsheetImporter` and `Configurator` | Put them behind one interface that does not mention `Control`. |
| `RecordVideoWindow`, `SplashScreen`, `AccessibilityCheckWindow`, WebView2PdfMaker, the Freeze Doctor's `StatusForm` | Nothing. |
| The insides of `BloomClipboard`, `BloomOpenFileDialog` and `BloomFolderChooser`, and message boxes shown before the server works | Route every caller through the wrapper. |

### Scripts that C# runs in the page

C# runs JavaScript directly in the visible page from about 15 places, 12 of them in
`Edit/EditingView.cs`. In 6.7 each one becomes a web socket message, or the front end does the work
itself, because in Electron the page will belong to another process. Scripts that C# runs in hidden browsers (`BookProcessor`, `PublishHelper`,
`SpreadsheetImporter`, `HtmlThumbNailer`, `Configurator`) stay as they are.

### WinForms calls in the rest of the C# code

Counts are matching lines in BloomExe, without Designer files and comment lines.

| Call | Where | Replacement |
|---|---|---|
| `Invoke`, `BeginInvoke`, `InvokeRequired` | 139 lines, 58 files; some are ordinary delegate calls | One interface of our own that runs work on a single main thread. WinForms implements it for now. `ToPalaso/SafeInvoke.cs` takes a `Control` and changes with it. |
| `Application.Idle` | 55 lines, 16 files | The same interface. Most uses mean "do this after the current request finishes". |
| `Application.DoEvents` | 19 lines, 10 files; 7 lines are in `ProgressDialogForeground` | Async code. The three in `WebView2Browser.cs` wait for the browser and are the hard ones. |
| `Application.OpenForms` | 17 lines, 15 files | Mostly gone, since C# will have no windows. Until then, a reference to the main window that we hold. |
| `Application.ProductName`, `ExecutablePath` and similar | 15 lines, 13 files | Assembly and `Environment` properties. |
| `MessageBox.Show` | about 50 lines; the other 15 matches are `BloomMessageBox`, which is already React | `BloomMessageBox` where a page can show it. Messages that appear before the server works (`Program.cs`) and the WebView2 checks stay native, behind one method. |
| WinForms `Timer` | 12 files match `new Timer` or `Forms.Timer` | A timer that fires on the UI thread through the same interface. |
| Clipboard | `Utils/BloomClipboard.cs`, and one direct call in `web/controllers/CommonApi.cs` | Already behind `BloomClipboard`. Move the direct call there, and replace the `PortableClipboard` inside it, which comes from SIL.Windows.Forms. |
| File and folder pickers | `BloomOpenFileDialog`, `BloomFolderChooser`, and a `SaveFileDialog` in `Utils/MiscUtils.cs` | Already behind wrappers, except the `SaveFileDialog`, which needs one. |
| `Control.ModifierKeys` | 5 files | The front end sends which keys are down. |
| `WndProc`, `ProcessCmdKey` | `Shell`, `BloomWebView2`, `RecordVideoWindow`, `NewCollectionWizard` | Goes with each window. |

## Where WinForms enters through dependencies

Four NuGet packages in BloomExe are WinForms or Windows-desktop-only: three declare a WindowsDesktop
framework reference in `project.assets.json`, and WebView2 is used through its WinForms control.
Everything else in the graph is netstandard or plain net8.0.

| Package | Why it's WinForms | How much of Bloom touches it |
|---|---|---|
| SIL.Windows.Forms | net8.0-windows only; has ClearShare `Metadata` and the image-bearing licenses (`CreativeCommonsLicense`, `CustomLicense`, `ILicenseWithImage`), `PalasoImage`, `ImageUtils`, `Registration`, `PortableClipboard`, `ProgressDialog`, `ConfirmRecycleDialog`, `UniqueToken`, `WinFormsErrorReporter`. Also the source of the Enchant.Net compat shim. | 50 non-Designer files in BloomExe, 13 in BloomTests. The big one. |
| SIL.Media | net8.0-windows only; wraps NAudio (Windows) and ALSA (Linux). No macOS backend at all. | One file, `Edit/AudioRecording.cs` (`AudioRecorder`, `RecordingDevice`) |
| L10NSharp.Windows.Forms | The `L10NSharpExtender` designer component. A direct reference at **12.0.0-beta0006**, matching core L10NSharp; SIL.Windows.Forms would otherwise bring 11.0.1 | 11 Designer files plus `NewCollectionWizard.cs`, and `using L10NSharp.Windows.Forms` in `Program.cs` and `Workspace/WorkspaceView.cs`. The core `LocalizationManager` API lives in the netstandard `L10NSharp` package, so this goes away with our own WinForms dialogs. |
| Microsoft.Web.WebView2 | The package is fine; we use its WinForms wrapper control | `BloomWebView2.cs`, `WebView2Browser.cs`, and the WebView2PdfMaker project |

## What each one takes to remove

### SIL.Windows.Forms: bring what we need into Bloom

Getting changes into libpalaso is slow, and none are needed. We copy the small amount of code that we
use into Bloom, and drop the package. SIL.Core and SIL.WritingSystems stay, because they do not depend
on WinForms.

| Piece | What to do |
|---|---|
| `PalasoImage`, and the image half of `PortableClipboard` | Copy into Bloom as `BloomImage`. See "The image code" below. |
| `Metadata`, `CreativeCommonsLicense`, `CustomLicense`, `ILicenseWithImage` | Switch to `MetadataCore`, `CreativeCommonsLicenseInfo` and `CustomLicenseInfo`, which SIL.Core already has. See "The image code" below. |
| `UniqueToken` | Copy it, or write our own named mutex (`Program.cs`). |
| `ConfirmRecycleDialog` | `Recycle` becomes `PathUtilities.DeleteToRecycleBin` from SIL.Core. `JustConfirm` becomes a React dialog. |
| `ShowReleaseNotesDialog` | A React dialog. `BloomIntegrityChecker.cs` also uses it, when the installation is damaged, so that use needs a native message or the default browser. |
| `WinFormsErrorReporter`, `WinFormsExceptionHandler` | Our own last-resort reporter. They are used when the HTML error reporter fails. |
| `Registration.Default` | Read the old settings ourselves. It is used only to carry registration details forward from old versions. |
| `FormSettings` | Our own type for the main window's size and position. It is saved in user settings, so check that an upgrade keeps or safely resets it. |
| `FormForUsingPortableClipboard`, `BetterLabel`, `LogBox` | Go away with our dialogs. `Shell` can derive from `Form`. |

### The image code

Two goals meet here. Dropping SIL.Windows.Forms needs `PalasoImage` and `Metadata` replaced. Running on
Mac and Linux needs System.Drawing replaced, because it throws there. Copying `PalasoImage` into Bloom
comes first, because then the System.Drawing work can change it freely.

**Step 1: copy `PalasoImage` into Bloom as `BloomImage`, changing no behavior.**

- It is one 632-line file that uses System.Drawing and no WinForms. Put it in `Bloom.ImageProcessing`,
  and rename the class, because it is no longer libpalaso's. 13 BloomExe files name it (50 lines), and
  the tests have about 40 more lines.
- Bring `PalasoImageTests.cs` (232 lines), as `BloomImageTests.cs`, and its test images. They check that
  1-bit, 8-bit and 32-bit PNGs keep their bit depth, and that files are not left locked.
- Bring the Windows image code behind `PortableClipboard` (about 200 lines) into `BloomClipboard`,
  because it takes and returns libpalaso's `PalasoImage`.
- Leave `Metadata` as libpalaso's in this step.
- Keep libpalaso's copyright and MIT license notice in the copied files.

**Step 2: switch from `Metadata` to `MetadataCore`.** This can happen beside the System.Drawing work.

- `MetadataCore` reads image files with the same code as `Metadata`. The difference is that it makes
  `CreativeCommonsLicenseInfo` and `CustomLicenseInfo`, which have no badge picture.
- Add the seven badge images to Bloom, with a function that picks one for a license.
- Every book holds its badge as `license.png`. Make our seven files by saving the badges with today's
  code, not from libpalaso's resource PNGs, so that existing books' files do not change.
- `CopyrightAndLicenseApi.cs` tests `is CreativeCommonsLicense` and `is CustomLicense`. Those tests
  must change in the same PR, or they silently become false.

**Step 3: replace System.Drawing.**

`System.Drawing.Color`, `Size`, `Point` and `Rectangle` are not a problem. They are in
System.Drawing.Primitives, which works on every platform. What has to go is `Image`, `Bitmap`,
`Graphics`, `ImageFormat` and the like, from System.Drawing.Common. Most of that is in a few files;
counts are mentions of those types:

| File | Mentions | What it does with them |
|---|---|---|
| `ImageProcessing/ImageUtils.cs` | 130 | Format, transparency and color checks; resizing; cropping; saving |
| `ImageProcessing/RuntimeImageProcessor.cs` | 37 | Smaller and transparent copies for display |
| `Book/BookCompressor.cs` | 29 | Shrinking images for BloomPUBs |
| `HtmlThumbNailer.cs` | 22 | Turning a browser screenshot into a thumbnail |
| `Book/BookStorage.cs` | 18 | QR codes (`ArtQRCode`), image checks |
| `Edit/EditingView.cs` | 16 | Pasting and changing pictures |
| `BookThumbNailer.cs`, `web/controllers/AiImageEditorApi.cs` | 15 each | Cover thumbnails; images sent to and from the AI editor |
| `web/controllers/ImageApi.cs` | 12 | Image information for the front end |
| `Spreadsheet/SpreadsheetIO.cs` | 9 | Pictures in spreadsheets, through EPPlus |
| `JpegWarningDialog.cs`, `RabProjectService.cs`, `ProblemReportApi.cs` | 6–7 each | Line drawing check; app icons; screenshots |

About ten more files have three or fewer. The WinForms windows also use these types, and those uses go
away with the windows. SIL.Core.Desktop's `RobustImageIO`, called in 14 places, takes and returns
System.Drawing types, so it needs replacing too.

A suggested way through it:

1. **Stop callers from using `BloomImage.Image`** to ask about the picture or to save it. This comes
   before the library change, and ships on its own because System.Drawing stays inside.
   `BloomImage` has its own `Width`, `Height`, `Size`, `Format`, `IsIndexed`, `IsIndexedAndOpaque`,
   `HasTransparency()`, `SaveAs()` and `CurrentFilePath` members, and callers use them. The uses of
   `Image` that remained drew, resized, recolored or cloned the pixels (in `ImageUtils`,
   `RuntimeImageProcessor`, `BookThumbNailer` and `BookCompressor`), or handed the picture to Windows
   (`BloomClipboard`, `JpegWarningDialog`). Item 3 replaces those.
2. **Use Magick.NET for all image work.** See "Library choice" below for the test that led to this.
   It has replaced `gm.exe`: `ImageUtils.TryConvertImageFile` does the resizing, cropping, mirroring
   and rotating, metadata stripping and JPEG conversion in Bloom's own process, and
   `TryGetImageSize` reads a file's size with it. The pixel work that still goes through
   `BloomImage.Image` and GDI+ moves to Magick.NET in item 3.
3. **Change what is inside `BloomImage` and `ImageUtils`**, then the other files. This takes two PRs.
   - The first makes `BloomImage` hold a Magick.NET picture, and moves `ImageUtils`' checks and
     conversions to Magick.NET: transparency, line-art detection, palettes, the resize fallback and
     see-through backgrounds. `BloomImage` reads a file with Magick.NET, identifies its format with
     `ImageUtils.GetImageFileFormat`, and turns a photo upright when its EXIF orientation turns it,
     so that an imported photo keeps its rotation. A CMYK JPEG from Adobe software named `.png`
     loads and keeps its credits. Devin's two threads on PR 9313 describe those cases
     ([rotation](https://github.com/BloomBooks/BloomDesktop/pull/9313#discussion_r4971006017),
     [CMYK](https://github.com/BloomBooks/BloomDesktop/pull/9313#discussion_r4971024750)).
   - The second moves the code that draws with `BloomImage`'s picture to Magick.NET: cover, page and
     ePUB thumbnails, BloomPUB image shrinking and the JPEG warning. Only the clipboard still needs a
     System.Drawing copy of a `BloomImage`, because Windows takes a bitmap, and the conversions for it
     are in `BloomClipboard`.

   These still use System.Drawing.Common, each in a PR of its own: page screenshots and their
   thumbnails (`HtmlThumbNailer`, `WebView2Browser`, `PageTemplatesApi`), QR codes (`BookStorage`,
   `CollectionSettingsApi`), the smaller uses (`SpreadsheetIO`, `RabProjectService`,
   `EditingView.AddImageFromUrlAsync`, `CollectionApi` and the `ImageUtils` helpers they call), and
   fonts (`FontsApi`, `FontFileFinder`, `EditingModel`).
4. **Forbid System.Drawing.Common's types** in `src/BloomExe/BannedSymbols.txt`, one finished area at a
   time if possible, so that they do not come back.

#### Library choice

On 2026-12-17 we ran each of Bloom's image operations on 19 images three ways: today's code (GDI+ or
`gm.exe`), Magick.NET 15.1.2 (Q8, single-threaded package) and SkiaSharp 4.159.0. Times are the median
of five runs on a Windows desktop.

| Operation | Today (ms) | Magick.NET (ms) | SkiaSharp (ms) |
|---|---|---|---|
| Shrink an 8 MP JPEG photo | 132 (`gm.exe`) | 104 | 73 |
| Shrink a 27 MP JPEG to 4K | 695 | 637 | 626 |
| Shrink a 6 MP PNG painting | 541 | 565 | 238 |
| Shrink 1-bit line art | 119 | 177 | 51 |
| 500 px thumbnail, JPEG photo | 29 (GDI+) | 38 | 55 |
| 500 px thumbnail, line-art PNG | 20 | 141–208 | 34 |
| Crop a JPEG | 101 | 54 | 58 |
| Read width and height of a 27 MP JPEG | 92 | 1.7 | under 0.1 |

What we found:

- **Matching today's output.** Magick.NET's `Scale` gives the same pixels as `gm.exe -scale` for PNGs.
  SkiaSharp's output is close (33–48 dB PSNR) but not identical. Side by side at 2×, none of the three
  could be told apart.
- **PNGs with a palette.** Magick.NET keeps 4-bit and 8-bit palettes when it re-saves a PNG. SkiaSharp
  cannot write a palette, so a 57 KB 4-bit PNG grew to 197 KB.
- **TIFF.** Magick.NET reads it. SkiaSharp does not.
- **JPEG quality.** Magick.NET keeps a JPEG's quality settings when it shrinks one, as `gm.exe` does
  today. SkiaSharp does not.
- **CMYK JPEGs.** Magick.NET and SkiaSharp decode the same pixels. Both differ from GDI+. The test file
  had no color profile, so a real CMYK photo from a print shop still needs checking.

So Bloom uses Magick.NET alone. SkiaSharp is faster at shrinking PNGs and at making PNG thumbnails,
but Bloom would need Magick.NET anyway for TIFF, palettes and JPEG settings, and two libraries means
choosing one per operation and testing two sets of differences from today's output. If PNG thumbnails
turn out too slow inside Bloom, try Magick.NET's multi-threaded (OpenMP) package before adding
anything. Not tested yet: memory use, 16-bit PNGs, photos with embedded color profiles.

- **License**, read on 2026-12-17. None of the three objects to Bloom being sold.
  - SkiaSharp 4.159.0: MIT, and the libraries inside it can all be used under permissive terms. We ship
    its notices file.
  - Magick.NET 15.1.2: Apache 2.0, but its native DLL has ImageMagick and about 40 other libraries
    inside. Eleven are LGPL, including libheif, libraw, librsvg, pango and glib. Bloom ships its
    `Notice.txt` as `Magick.NET-Notice.txt`, and `DistFiles/license.md` says that LGPL code is used,
    that the native DLL is a separate file that a user can replace, and where each LGPL library's
    source is.
  - ImageSharp 4.1.4: free under Apache 2.0 for open source software and for nonprofits. Release
    builds fail without a license key, which is free to us but expires and has to be renewed. A
    company that builds a closed-source product from Bloom's code may have to buy its own license.
- **GraphicsMagick.** Magick.NET does the jobs `gm.exe` did (resizing, cropping, stripping metadata),
  so Bloom no longer ships `lib/gm`. Magick.NET's Mac packages are for Apple silicon only, which is
  fine because Intel Macs are not a target.

The roadmap card is [Cross-platform image handling](https://app.notion.com/p/Cross-platform-image-handling-2ff4bb19df12803e8a5fc9ae5b2aed0c).

### SIL.Media: needs a replacement, not a port

Recording is the only thing we use it for, and there is no macOS implementation to port. Options:

- A cross-platform native audio library (PortAudio bindings, miniaudio, OpenTK.Audio).
- Record in the browser and post the audio to the server. This removes the native dependency
  entirely and will work in Electron too, so evaluate it first. `MediaRecorder` does not
  produce WAV, so the audio needs converting.

We also reference NAudio directly. Besides feeding SIL.Media, it is used once ourselves:
`Mp3FileReader` in `Utils/MiscUtils.cs` to get an MP3's duration, which TagLibSharp or the ffmpeg we
already ship can do.

### WebView2: stays until Electron

WebView2 is Windows-only whichever wrapper we use, and Electron brings its own Chromium. Everything in
`WebView2Browser` and `IBrowser`, and the WebView2PdfMaker process that calls `PrintToPdfAsync`, goes
away with it. Bloom will then ship a Chromium version that we choose, so the code that supports old
WebView2 versions can go too.

## Not WinForms, but Windows-only just the same

These block cross-platform even after WinForms is gone, so they belong on the same list.

- **System.Drawing.Common** is imported by 63 non-Designer files (68 counting fully qualified
  names) and comes transitively through SIL.Core.Desktop, QRCoder, EPPlus.System.Drawing,
  sillsdev.dotImpose, and SIL.Windows.Forms. On .NET 7+ it throws on non-Windows.
  - QRCoder: we use `ArtQRCode` (`Book/BookStorage.cs`), which needs System.Drawing.
    `PngByteQRCode` doesn't, but loses the art styling.
  - EPPlus: we're on 6.2.4; EPPlus 7 drops System.Drawing.
  - dotImpose: ours, now net8.0, still references System.Drawing.Common lightly.
  - The bulk is our own image code; see "The image code" above.
- **WPF** (`UseWPF=true`) is used in 6 files:
  - `GlyphTypeface` font inspection in `FontProcessing/*` (3 files); this can move to a managed
    OpenType reader (SixLabors.Fonts, Typography).
  - `LocalPrintServer` in `Publish/PDF/MakePdfUsingExternalPdfMakerProgram.cs`; printing goes to
    Electron.
  - `BitmapSource` in `web/controllers/ImageGalleryApi.cs`; it moves with the imaging workstream.
  - A stray `using System.Windows.Controls` in `Book/HtmlDom.cs`.
- **PodcastUtilities.PortableDevices** (`lib/dotnet`, Windows Portable Devices COM) drives Android
  USB publishing. Cross-platform means ADB, an MTP library, or relying on the Wi-Fi path.
- **System.Management** (WMI) in `Utils/MiscUtils.cs`, `Utils/PerformanceMeasurement.cs`,
  `Utils/FileAccessDiagnostics.cs`, and BloomFreezeDoctor.Core needs platform guards or `/proc` and
  `sysctl` equivalents.
- **Microsoft.Win32.Registry** in 6 files, `ProtectedData`, and ~107 `Platform.IsWindows`-style
  checks are ordinary cleanup.
- **Cairo** (CairoSharp) and **Ghostscript** for PDF post-processing are cross-platform in principle
  but need per-platform native binaries shipped.

Everything else in the graph (Autofac, AWSSDK, Sentry, RestSharp, Newtonsoft, SharpZipLib,
HtmlAgilityPack, Markdig, PDFsharp 6, SQLite, Velopack, TagLibSharp, icu.net, CommandLineParser,
Fleck) is already cross-platform.

## Suggested order for 6.7

1. Delete the unused classes.
2. Copy `PalasoImage` into Bloom as `BloomImage`, so that the System.Drawing work can start. Then switch to
   `MetadataCore`.
3. Port the dialogs and message boxes to React. L10NSharp.Windows.Forms can go once they are done.
4. Put the UI thread, `Application.Idle` and timers behind our own interface.
5. Replace the scripts that C# runs in the visible page, and put the hidden browsers behind their
   interface.
6. Replace audio recording, which removes SIL.Media. It is self-contained, so it can go at any time.
7. Replace the last small uses of SIL.Windows.Forms and drop the package.

Replacing System.Drawing runs beside all of this. Dropping WinForms does not wait for it.

## How many PRs in 6.7

About 30, within a range of 23 to 37. This leaves out the move to Electron, everything in "Not WinForms,
but Windows-only just the same", and bug fixes after each merge.

| Work | PRs |
|---|---|
| Delete the unused classes | 1 |
| New Collection wizard | 2–4 |
| The other dialogs, one PR each for five rows of the dialog table | 5 |
| `MessageBox.Show` | 1–3 |
| `ReactDialog` windows that can become dialogs in the page | 2–3 |
| UI thread, `Application.*` and timers | 3–6 |
| Scripts that C# runs in the visible page | 2–3 |
| Hidden browsers behind one interface | 1–2 |
| Move `WorkspaceView`'s logic out of its `UserControl` | 1–2 |
| Clipboard, file pickers, modifier keys | 1 |
| Audio recording | 1–3 |
| Copy `PalasoImage` and its clipboard code into Bloom, as `BloomImage` | 1 |
| Switch to `MetadataCore`, with our own badges | 1 |
| Small SIL.Windows.Forms leftovers, then drop the package | 1–2 |

The ranges are judgment. One past port to compare with is the Collection Settings dialog, which took
at least 7 PRs; the one that removed the old dialog deleted 5,632 lines (#8516).

Replacing System.Drawing is not in that count, because dropping WinForms does not need it. It is
perhaps 5 to 9 more PRs: one to try libraries, one or two to stop callers from using
`BloomImage.Image`, and the rest to convert `ImageUtils` and the other files.

## How this was measured

Restored `src/BloomExe/BloomExe.csproj` and read `project.assets.json` for `frameworkReferences` and
the reverse dependency graph; scanned each package DLL for referenced assembly names; grepped
`using` directives and type names across `src/BloomExe`, `src/BloomTests`, `src/WebView2PdfMaker`,
and the FreezeDoctor projects; checked libpalaso's 18.0.0 changelog and PRs for upstream movement.
