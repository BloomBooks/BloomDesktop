using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Bloom.Api;
using Bloom.ImageProcessing;
using Bloom.SafeXml;
using Bloom.web.controllers;
using SIL.IO;

namespace Bloom.Book
{
    /// <summary>
    /// Copies the files that a page uses into the folder of the book that the page is being added to: images, sounds,
    /// recordings, videos, widgets, scripts and game themes. A file whose name is taken there can get a new name, and
    /// then the page gets that name too. The page can also come from the same book.
    /// </summary>
    internal class PageFileCopier
    {
        private readonly string _sourceFolder;
        private readonly string _bookFolder;

        /// <param name="sourceFolder">The folder of the book that the page comes from</param>
        /// <param name="bookFolder">The folder of the book that gets the page</param>
        public PageFileCopier(string sourceFolder, string bookFolder)
        {
            _sourceFolder = sourceFolder;
            _bookFolder = bookFolder;
        }

        /// <summary>
        /// Copy the files that all copies of a page can share: images, sounds, widgets and scripts. Call this once, before
        /// the page is cloned, because a file can get a new name here, and then the page gets that name too.
        /// </summary>
        public void CopySharedFiles(SafeXmlElement newPageDiv)
        {
            CopyImages(newPageDiv);
            CopySounds(newPageDiv);
            CopyWidgetFilesIfNeeded(newPageDiv);
            CopyScripts(newPageDiv);
        }

        /// <summary>
        /// Copy the files that each copy of a page needs for itself: recordings and videos. Call this for each clone.
        /// </summary>
        public void CopyUnsharedFiles(SafeXmlElement clonedPageDiv)
        {
            CopyAndRenameAudioFiles(clonedPageDiv);
            CopyAndRenameVideoFiles(clonedPageDiv);
        }

        /// <summary>
        /// Copy the images of a page from another book to this one. An image that gets a new name here gets it on the page too.
        /// </summary>
        private void CopyImages(SafeXmlElement newPageDiv)
        {
            if (_sourceFolder == _bookFolder)
                return;
            foreach (
                var element in HtmlDom
                    .SelectChildImgAndBackgroundImageElements(newPageDiv)
                    .Cast<SafeXmlElement>()
            )
            {
                var fileName = HtmlDom.GetImageElementUrl(element).PathOnly.NotEncoded;
                var sourcePath = Path.Combine(_sourceFolder, Path.GetFileName(fileName));
                if (!RobustFile.Exists(sourcePath))
                    continue;
                var newName = CopyFileUnderFreeName(
                    sourcePath,
                    _bookFolder,
                    fileName,
                    IsSourceBloomTemplate || ImageUtils.IsPlaceholderImageFilename(fileName)
                );
                if (newName == fileName)
                    continue;
                var newUrl = UrlPathString.CreateFromUnencodedString(newName);
                if (element.Name.Equals("img", StringComparison.OrdinalIgnoreCase))
                    HtmlDom.SetImageElementUrl(element, newUrl);
                else
                    // A background. The rest of the style, such as a size, stays.
                    element.SetAttribute(
                        "style",
                        Regex.Replace(
                            element.GetAttribute("style"),
                            @"background-image\s*:\s*url\((['""]?).*?\1\)",
                            $"background-image:url('{newUrl.UrlEncoded}')",
                            RegexOptions.IgnoreCase
                        )
                    );
            }
        }

        /// <summary>
        /// Copy the sounds of a game page, and of what is on it, to this book. A sound that gets a new name here gets it on the
        /// page too.
        /// </summary>
        private void CopySounds(SafeXmlElement newPageDiv)
        {
            CopySound(newPageDiv, "data-correct-sound");
            CopySound(newPageDiv, "data-wrong-sound");
            foreach (SafeXmlElement soundElt in newPageDiv.SafeSelectNodes(".//div[@data-sound]"))
                CopySound(soundElt, "data-sound");
        }

        private void CopySound(SafeXmlElement element, string attrName)
        {
            // Used verbatim as a file name below: the sound attributes hold a plain, NOT
            // URL-encoded, name -- see the encoding conventions note on UrlPathString.
            var fileName = element.GetAttribute(attrName);
            // For some sound attrs (e.g., data-correct-sound), 'none' is a valid value of the
            // attribute but signifies we don't want a default sound. So we don't want to copy.
            if (string.IsNullOrEmpty(fileName) || fileName == "none")
                return;
            var audioFolder = Path.Combine(_bookFolder, "audio");
            var destPath = Path.Combine(audioFolder, fileName);
            var sourcePath = Path.Combine(_sourceFolder, "audio", fileName);
            if (sourcePath == destPath && RobustFile.Exists(destPath))
                return;
            Directory.CreateDirectory(audioFolder);
            if (RobustFile.Exists(sourcePath))
            {
                var newName = CopyFileUnderFreeName(
                    sourcePath,
                    audioFolder,
                    fileName,
                    IsSourceBloomTemplate
                );
                if (newName != fileName)
                    element.SetAttribute(attrName, newName);
            }
            else if (!RobustFile.Exists(destPath))
            {
                // maybe a built-in sound? We could build these into BloomPlayer so we don't
                // need to embed them in books, but then BP's sound list has to be kept up-to-date,
                // and it costs us space in the BP installer instead of in books, and extra complexity
                // in BP and when playing games here.
                sourcePath = Path.Combine(
                    FileLocationUtilities.DirectoryOfApplicationOrSolution,
                    BloomFileLocator.BrowserRoot,
                    "sounds",
                    fileName
                );
                if (RobustFile.Exists(sourcePath))
                    RobustFile.Copy(sourcePath, destPath);
            }
        }

        /// <summary>
        /// Give each recorded text of a page a new id, and copy its recording under that id.
        /// </summary>
        private void CopyAndRenameAudioFiles(SafeXmlElement newpageDiv)
        {
            foreach (var audioElement in HtmlDom.SelectRecordableDivOrSpans(newpageDiv).ToList())
            {
                var oldId = audioElement.GetAttribute("id");
                var id = HtmlDom.SetNewHtmlIdValue(audioElement);
                if (string.IsNullOrEmpty(oldId))
                    continue;
                var sourceAudioFilePath = Path.Combine(
                    Path.Combine(_sourceFolder, "audio"),
                    oldId + ".wav"
                );
                var newAudioFolderPath = Path.Combine(_bookFolder, "audio");
                var newAudioFilePath = Path.Combine(newAudioFolderPath, id + ".wav");
                Directory.CreateDirectory(newAudioFolderPath);
                if (RobustFile.Exists(sourceAudioFilePath))
                {
                    RobustFile.Copy(sourceAudioFilePath, newAudioFilePath);
                }

                var mp3Path = Path.ChangeExtension(sourceAudioFilePath, "mp3");
                var newMp3Path = Path.ChangeExtension(newAudioFilePath, "mp3");
                if (RobustFile.Exists(mp3Path))
                {
                    RobustFile.Copy(mp3Path, newMp3Path);
                }
            }
        }

        /// <summary>
        /// Copy the videos of a page, each under a new name, also when the page comes from the same book.
        /// </summary>
        private void CopyAndRenameVideoFiles(SafeXmlElement newpageDiv)
        {
            foreach (var source in newpageDiv.SafeSelectNodes(".//video/source").ToList())
            {
                var src = source.GetAttribute("src");
                // old source may have a param, too, but we don't currently need to keep it.
                string timings;
                src = SignLanguageApi.StripTimingFromVideoUrl(src, out timings);
                if (String.IsNullOrWhiteSpace(src))
                    continue;
                var oldVideoPath = Path.Combine(_sourceFolder, src);
                // If the video file doesn't exist, don't bother adjusting anything.
                // If it does exist, copy it with a new name based on the current one, similarly
                // to how we've been renaming image files that already exist in the book's folder.
                if (RobustFile.Exists(oldVideoPath))
                {
                    var extension = Path.GetExtension(src);
                    var oldFileName = Path.GetFileNameWithoutExtension(src);
                    int count = 0;
                    string newVideoPath;
                    do
                    {
                        ++count;
                        var newFileName =
                            oldFileName + "-" + count.ToString(CultureInfo.InvariantCulture);
                        newVideoPath = Path.Combine(_bookFolder, "video", newFileName + extension);
                    } while (RobustFile.Exists(newVideoPath));

                    Directory.CreateDirectory(Path.GetDirectoryName(newVideoPath));
                    RobustFile.Copy(oldVideoPath, newVideoPath, false);

                    source.SetAttribute(
                        "src",
                        "video/"
                            + UrlPathString
                                .CreateFromUnencodedString(Path.GetFileName(newVideoPath))
                                .UrlEncoded
                            + (string.IsNullOrEmpty(timings) ? "" : "#t=" + timings)
                    );
                }
            }
        }

        /// <summary>
        /// Copy the widgets of a page from another book. A widget that gets a new name here gets it on the page too.
        /// </summary>
        private void CopyWidgetFilesIfNeeded(SafeXmlElement newPageDiv)
        {
            if (_sourceFolder == _bookFolder)
            {
                // Copying within same book. Reuse the same widget.
                return;
            }

            foreach (var widgetIframe in HtmlDom.GetWidgetIframes(newPageDiv))
            {
                var widgetSource = UrlPathString.CreateFromUrlEncodedString(
                    widgetIframe.GetAttribute("src")
                );
                var sourcePath = Path.Combine(_sourceFolder, widgetSource.NotEncoded);
                if (RobustFile.Exists(sourcePath))
                {
                    // This combo (create/add) unfortunately needlessly zips and unzips
                    // the widget contents, but it does other things we need like guaranteeing
                    // a unique name and not duplicating activities.
                    var wdgtFilePath = WidgetHelper.CreateWidgetFromHtmlFolder(
                        sourcePath,
                        ensureIndexHtmlFileName: false
                    );
                    var newRelativePath = WidgetHelper
                        .AddWidgetFilesToBookFolder(_bookFolder, wdgtFilePath)
                        .UrlEncodedForHttpPath;
                    if (widgetSource.UrlEncodedForHttpPath != newRelativePath)
                    {
                        // This means the existing book had an activity with the same name
                        // but different content. We got a new, unique name and need to update the dom.
                        widgetIframe.SetAttribute("src", newRelativePath);
                    }
                }
            }
        }

        /// <summary>
        /// Copy the scripts that a page itself links to.
        /// </summary>
        private void CopyScripts(SafeXmlElement newPageDiv)
        {
            foreach (SafeXmlElement scriptElt in newPageDiv.SafeSelectNodes(".//script[@src]"))
            {
                var fileName = scriptElt.GetAttribute("src");
                if (string.IsNullOrEmpty(fileName))
                    continue;
                var destinationPath = Path.Combine(_bookFolder, fileName);
                // In other similar operations we don't overwrite an existing file (e.g., images, css).
                // But our general policy for JS is to go with the latest from our templates.
                // So we copy the smart page's current code; the page content may
                // be specific to it. Of course, if the book contains existing pages that expect
                // an old version of this code, anything could happen. Maintainers of released
                // smart pages will need to consider this. But this will sure help while developing
                // new smart pages.
                // Note that if it's important for old pages to keep using old JS, the maintainer
                // of the quiz page can simply rename the JS file; this code will copy the new JS
                // and any copies of the old page will keep using the old JS which will still be around.
                // But only this strategy allows the code to be updated (e.g., to make the old and new
                // versions of the page work properly together).
                var sourcePath = Path.Combine(_sourceFolder, fileName);
                // Don't try to copy a file over itself.  (See https://issues.bloomlibrary.org/youtrack/issue/BL-7349.)
                if (sourcePath == destinationPath)
                    continue;
                if (RobustFile.Exists(sourcePath))
                    RobustFile.Copy(sourcePath, destinationPath, true);
            }
        }

        /// <summary>
        /// Make sure that this book has the script of a game that comes from another book. If this book has another file
        /// of that name, the script gets a new name.
        /// </summary>
        /// <param name="fileName">The plain name of a file beside the book's HTML, not URL-encoded</param>
        /// <returns>The name of the script in this book</returns>
        public string CopyGameScriptIfNeeded(string fileName)
        {
            if (string.IsNullOrEmpty(fileName) || fileName != Path.GetFileName(fileName))
                return fileName;
            if (_sourceFolder == _bookFolder)
                return fileName;
            var sourcePath = Path.Combine(_sourceFolder, fileName);
            if (!RobustFile.Exists(sourcePath))
                return fileName;

            return CopyFileUnderFreeName(sourcePath, _bookFolder, fileName);
        }

        /// <summary>
        /// If the page has a game theme that somebody made, whose rule this book does not have, add the rule
        /// to this book's customBookStyles2.css. If this book has another theme of that name, the theme
        /// gets a new name on the page. Only for a book that uses customBookStyles2.css: one with the legacy theme does not.
        /// </summary>
        /// <returns>true if a rule was added. The stylesheet may be new, so the book must then look again at which ones it has.</returns>
        public bool CopyGameThemeIfNeeded(SafeXmlElement newPageDiv)
        {
            const string kCustomBookStyles = "customBookStyles2.css";
            if (_sourceFolder == _bookFolder)
                return false;
            var slug = GameThemeRules.GetTheme(newPageDiv);
            if (slug == null)
                return false;

            string ReadCss(string folder, string relativePath) =>
                GameThemeRules.ReadStylesheet(Path.GetFullPath(Path.Combine(folder, relativePath)));
            var collectionStyles = BookStorage.RelativePathToCollectionStyles(false);
            var sourceDeclarations = GameThemeRules.GetDeclarations(
                ReadCss(_sourceFolder, kCustomBookStyles),
                slug
            );
            // Books of the same collection share its stylesheet.
            if (
                sourceDeclarations == null
                && Path.GetDirectoryName(_sourceFolder) != Path.GetDirectoryName(_bookFolder)
            )
                sourceDeclarations = GameThemeRules.GetDeclarations(
                    ReadCss(_sourceFolder, collectionStyles),
                    slug
                );
            // One of Bloom's own themes, or one that the source book does not have either.
            if (sourceDeclarations == null)
                return false;

            // In the order in which they count. The last is where Bloom's own themes are; this book may
            // not have got its copy yet.
            var ownStylesheets = new[]
            {
                ReadCss(_bookFolder, kCustomBookStyles),
                ReadCss(_bookFolder, collectionStyles),
                ReadCss(_sourceFolder, BookStorage.kGamesCssName),
            };
            var newSlug = GetNameWithSameContentOrFree(
                slug,
                name =>
                    ownStylesheets
                        .Select(css => GameThemeRules.GetDeclarations(css, name))
                        .FirstOrDefault(d => d != null)
                        ?.ToHashSet()
                        .SetEquals(sourceDeclarations),
                out var isFree
            );
            if (newSlug != slug)
                GameThemeRules.SetTheme(newPageDiv, newSlug);
            if (!isFree)
                return false;
            RobustFile.WriteAllText(
                Path.Combine(_bookFolder, kCustomBookStyles),
                GameThemeRules.Upsert(ownStylesheets[0], newSlug, sourceDeclarations)
            );
            return true;
        }

        /// <summary>
        /// Make sure that a folder of this book has a file of another book. If it has another file of that name, such as
        /// "image1.png", the file gets a new name.
        /// </summary>
        /// <param name="anyOfThatNameWillDo">a file of that name that this book has is good enough, whatever is in it</param>
        /// <returns>The name of the file in this book</returns>
        private static string CopyFileUnderFreeName(
            string sourcePath,
            string folder,
            string fileName,
            bool anyOfThatNameWillDo = false
        )
        {
            var extension = Path.GetExtension(fileName);
            string GetPath(string name) => Path.Combine(folder, name + extension);
            var newName = GetNameWithSameContentOrFree(
                Path.ChangeExtension(fileName, null),
                name =>
                {
                    if (!RobustFile.Exists(GetPath(name)))
                        return null;
                    return anyOfThatNameWillDo || HaveSameContent(sourcePath, GetPath(name));
                },
                out var isFree
            );
            if (isFree)
                RobustFile.Copy(sourcePath, GetPath(newName));
            return newName + extension;
        }

        // Bloom's own templates can have newer versions of files that this book has already, such as the sounds of a game.
        private bool IsSourceBloomTemplate =>
            _sourceFolder.StartsWith(
                BloomFileLocator.FactoryTemplateBookDirectory,
                StringComparison.Ordinal
            );

        private static bool HaveSameContent(string path, string otherPath) =>
            new FileInfo(path).Length == new FileInfo(otherPath).Length
            && RobustFile.ReadAllBytes(path).SequenceEqual(RobustFile.ReadAllBytes(otherPath));

        /// <summary>
        /// Of name, name-2, name-3 and so on, the first that is not taken, or is taken by the same content.
        /// </summary>
        /// <param name="isSameContent">whether what has this name in our book has the content that we want,
        /// or null if the name is free</param>
        private static string GetNameWithSameContentOrFree(
            string name,
            Func<string, bool?> isSameContent,
            out bool isFree
        )
        {
            for (var i = 1; ; i++)
            {
                var candidate = i == 1 ? name : name + "-" + i;
                var isSame = isSameContent(candidate);
                isFree = isSame == null;
                if (isSame != false)
                    return candidate;
            }
        }
    }
}
