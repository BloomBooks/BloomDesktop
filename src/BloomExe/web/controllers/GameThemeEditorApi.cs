using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Newtonsoft.Json;
using SIL.IO;

namespace Bloom.web.controllers
{
    /// <summary>
    /// Endpoints for the game theme editor (the self-contained editor in src/gameThemeEditor,
    /// embedded by Bloom). It can save a theme to the current book (customBookStyles2.css),
    /// collection-wide (customCollectionStyles.css), and—when Bloom is running from source—into
    /// the factory theme source (gamesThemes.less).
    /// </summary>
    public class GameThemeEditorApi
    {
        private readonly CollectionSettings _collectionSettings;
        private readonly BookSelection _bookSelection;

        /// <summary>A theme as sent from the editor: a slug, a display name, and the CSS custom
        /// properties it sets explicitly.</summary>
        private class ThemeDto
        {
            public string slug;
            public string displayName;
            public Dictionary<string, string> variables;

            /// <summary>When the user renamed a custom theme, the slug it had before, so we can
            /// remove the old rule (a rename, not a duplicate). Empty/null when creating.</summary>
            public string renameFrom;

            /// <summary>The slug of the theme that the editor opened: the same theme, or for a new one
            /// the theme that it is a copy of. What its rule has besides shownVariables is kept.</summary>
            public string basedOn;

            /// <summary>The CSS custom properties that the editor shows. One of them that is not in
            /// variables is not part of the theme.</summary>
            public string[] shownVariables;
        }

        // Called by Autofac, which creates the one instance and registers it with the server.
        public GameThemeEditorApi(
            CollectionSettings collectionSettings,
            BookSelection bookSelection
        )
        {
            _collectionSettings = collectionSettings;
            _bookSelection = bookSelection;
        }

        /// <summary>Register the endpoints of the game theme editor with the server.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler.RegisterEndpointHandler(
                "gameThemeEditor/saveToBook",
                HandleSaveToBook,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "gameThemeEditor/saveToCollection",
                HandleSaveToCollection,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "gameThemeEditor/saveToFactorySource",
                HandleSaveToFactorySource,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "gameThemeEditor/canSaveToFactorySource",
                HandleCanSaveToFactorySource,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "gameThemeEditor/deleteFromCollection",
                HandleDeleteFromCollection,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "gameThemeEditor/deleteFromBook",
                HandleDeleteFromBook,
                true
            );
        }

        /// <summary>The current book's own custom stylesheet. customBookStyles2.css is the
        /// appearance-system custom CSS file; when present in the book folder it is linked
        /// automatically on load (for non-legacy themes, which game books use).</summary>
        private string CustomBookStylesPath =>
            Path.Combine(_bookSelection.CurrentSelection.FolderPath, "customBookStyles2.css");

        /// <summary>The collection-wide custom stylesheet, which lives in the collection folder
        /// and is loaded by every book in the collection.</summary>
        private string CustomCollectionStylesPath =>
            Path.Combine(_collectionSettings.FolderPath, "customCollectionStyles.css");

        /// <summary>The book's own copy of the stylesheet that has the factory themes.</summary>
        private string BookGamesCssPath =>
            Path.Combine(_bookSelection.CurrentSelection.FolderPath, BookStorage.kGamesCssName);

        /// <summary>The factory theme source file in the developer's source tree, or null when not
        /// running from source (in which case the file does not exist beside the running app).</summary>
        private static string FactoryThemesSourcePathOrNull()
        {
            var path = Path.Combine(
                FileLocationUtilities.DirectoryOfApplicationOrSolution,
                "src",
                "content",
                "templates",
                "template books",
                "Games",
                "gamesThemes.less"
            );
            return RobustFile.Exists(path) ? path : null;
        }

        private void HandleSaveToBook(ApiRequest request)
        {
            // ThemeChooser.tsx does not offer to make or change a theme in such a book.
            if (_bookSelection.CurrentSelection.BookInfo.AppearanceSettings.UsingLegacy)
            {
                request.Failed(
                    HttpStatusCode.BadRequest,
                    "A book with the legacy look does not use customBookStyles2.css."
                );
                return;
            }
            SaveTheme(request, CustomBookStylesPath);
        }

        private void HandleSaveToCollection(ApiRequest request)
        {
            SaveTheme(request, CustomCollectionStylesPath);
        }

        /// <summary>Save the posted theme to one of the book's custom stylesheets, and give a renamed theme its
        /// new name in the whole book. Replies with the text of the theme's rule.</summary>
        private void SaveTheme(ApiRequest request, string path)
        {
            var theme = request.RequiredPostObject<ThemeDto>();
            ReplyWithResultOf(
                request,
                () =>
                {
                    var rule = WriteThemeToFile(path, theme);
                    UpdateStylesheetLinks();
                    if (IsRename(theme))
                    {
                        var book = _bookSelection.CurrentSelection;
                        GamesOfBook.RenameTheme(
                            book.OurHtmlDom,
                            book.BookData,
                            theme.renameFrom,
                            theme.slug
                        );
                        book.Save();
                    }
                    return rule;
                }
            );
        }

        /// <summary>Do this and reply with the text that it returns. When it fails, the editor shows the message.</summary>
        private static void ReplyWithResultOf(ApiRequest request, Func<string> change)
        {
            string result;
            try
            {
                result = change();
            }
            catch (Exception e)
            {
                request.Failed(HttpStatusCode.InternalServerError, e.Message);
                return;
            }
            request.ReplyWithText(result);
        }

        private void HandleSaveToFactorySource(ApiRequest request)
        {
            var theme = request.RequiredPostObject<ThemeDto>();
            var path = FactoryThemesSourcePathOrNull();
            if (path == null)
            {
                request.Failed(
                    HttpStatusCode.BadRequest,
                    "The factory theme source is only available when running Bloom from source."
                );
                return;
            }
            ReplyWithResultOf(
                request,
                () =>
                {
                    var rule = WriteThemeToFile(path, theme);
                    // The .less source is what we just edited, but the live page does not load it: it
                    // loads the book folder's own copy of the compiled Games2027.css (placed there by
                    // BookStorage.UpdateSupportFiles when the book was opened). The LESS watcher will
                    // recompile output/.../Games2027.css, but that copy is only pulled into the book folder
                    // on the next book load, so without this the change vanishes the moment we navigate
                    // to another page. Upsert the same rule directly into the book's served copy so the
                    // change survives navigation. The next book load overwrites this with an identical
                    // recompiled-from-source version, so the two stay consistent.
                    if (RobustFile.Exists(BookGamesCssPath))
                        WriteThemeToFile(BookGamesCssPath, theme);
                    return rule;
                }
            );
        }

        /// <summary>Upsert the theme's rule into the file at <paramref name="path"/>, and—when the
        /// theme was renamed—remove the rule for its previous slug so a rename does not leave a
        /// duplicate behind.</summary>
        /// <returns>The text of the rule</returns>
        private string WriteThemeToFile(string path, ThemeDto theme)
        {
            var declarations = theme
                .variables.OrderBy(v => v.Key, StringComparer.Ordinal)
                .Select(v => v.Key + ": " + v.Value)
                .Concat(GetDeclarationsThatEditorDoesNotShow(path, theme))
                .ToList();
            var updated = GameThemeRules.Upsert(
                GameThemeRules.ReadStylesheet(path),
                theme.slug,
                declarations
            );
            if (IsRename(theme))
                updated = GameThemeRules.Remove(updated, theme.renameFrom);
            RobustFile.WriteAllText(path, updated);
            return GameThemeRules.MakeRule(theme.slug, declarations);
        }

        private static bool IsRename(ThemeDto theme) =>
            !string.IsNullOrEmpty(theme.renameFrom) && theme.renameFrom != theme.slug;

        /// <summary>What the rule of the theme that the editor opened has besides the variables that the editor
        /// shows. The rule is in the file at <paramref name="path"/>, or else in another of the book's stylesheets.</summary>
        private IEnumerable<string> GetDeclarationsThatEditorDoesNotShow(
            string path,
            ThemeDto theme
        )
        {
            if (theme.basedOn == null)
                return Enumerable.Empty<string>();
            var declarations = new[]
            {
                path,
                CustomBookStylesPath,
                CustomCollectionStylesPath,
                BookGamesCssPath,
            }
                .Select(p =>
                    GameThemeRules.GetDeclarations(GameThemeRules.ReadStylesheet(p), theme.basedOn)
                )
                .FirstOrDefault(d => d != null);
            return (declarations ?? new List<string>()).Where(d =>
                !theme.shownVariables.Contains(d.Split(':')[0])
            );
        }

        /// <summary>Make the book notice that one of its custom stylesheets may have just been created
        /// or emptied. Otherwise the pages that Bloom shows next lack the link to a new one, and a
        /// page that uses the new theme falls back to the default theme.</summary>
        private void UpdateStylesheetLinks()
        {
            _bookSelection.CurrentSelection.SettingsUpdated();
        }

        private void HandleCanSaveToFactorySource(ApiRequest request)
        {
            request.ReplyWithJson(FactoryThemesSourcePathOrNull() != null);
        }

        private void HandleDeleteFromCollection(ApiRequest request)
        {
            DeleteThemeFromFile(request, CustomCollectionStylesPath);
        }

        private void HandleDeleteFromBook(ApiRequest request)
        {
            DeleteThemeFromFile(request, CustomBookStylesPath);
        }

        /// <summary>Remove the posted theme's rule from the file at <paramref name="path"/>, if present.</summary>
        private void DeleteThemeFromFile(ApiRequest request, string path)
        {
            var theme = request.RequiredPostObject<ThemeDto>();
            try
            {
                if (RobustFile.Exists(path))
                {
                    var updated = GameThemeRules.Remove(RobustFile.ReadAllText(path), theme.slug);
                    RobustFile.WriteAllText(path, updated);
                    UpdateStylesheetLinks();
                }
            }
            catch (Exception e)
            {
                request.Failed(HttpStatusCode.InternalServerError, e.Message);
                return;
            }
            request.PostSucceeded();
        }
    }
}
