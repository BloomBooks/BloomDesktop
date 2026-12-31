using System;
using System.Collections.Generic;
using System.Linq;
using Bloom.SafeXml;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bloom.Book
{
    /// <summary>
    /// The games of a book. Each page of a game has the game's id in data-game. The game itself is in the book's data div
    /// once, in a JSON list of the games: its name, settings, theme and script, and its levels, each with its rounds. A
    /// page or a button names the level that it starts. The front end and bloom-player use these (gamesOfBook.ts,
    /// gamePageSettings.ts). Here they are kept with the pages: when a book is opened, and when a page is added or copied.
    /// </summary>
    public static class GamesOfBook
    {
        // On each page of a game: the id of the game.
        public const string kGameAttribute = "data-game";

        // On a button that starts a level: the number to show on it.
        private const string kLevelNumberAttribute = "data-level-number";

        // On a page or a button: the id of the level that it starts.
        public const string kLevelAttribute = "data-game-level";

        // On a page that the script of its game plays.
        public const string kPlayedByScriptAttribute = "data-played-by-script";
        private const string kDataBookKey = "games";
        private const string kScriptAttribute = "data-game-script";
        private const string kScriptUsesAttribute = "data-game-script-uses";
        private const string kRoundsAttribute = "data-game-tasks";
        private const string kSettingsAttribute = "data-game-settings";

        // On a page whose theme the book does not have: the name of that theme (ThemeChooser.tsx).
        private const string kMissingThemeAttribute = "data-missing-game-theme";

        // In a game that came from another book, when this book had a game of the same id that plays differently: that id.
        // The next page of the same game finds it by this.
        private const string kCopyOf = "copyOf";

        // A page has these only while it is edited or played, or when it is from before there were games of a book.
        private static readonly string[] kAttributesOfGame =
        {
            kScriptAttribute,
            kScriptUsesAttribute,
            kRoundsAttribute,
        };

        // The settings that belong to the game (kSettingsOfGame in bloom-player's gamePageSettings.ts).
        private static readonly string[] kSettingsOfGame =
        {
            "scoring",
            "allowTriesPerTask",
            "tryAgainKeepsPlayersWork",
            "offerShowAnswer",
            "keepPlayerOnPageUntilFinished",
        };

        /// <summary>The games, by their ids. Empty when the book has none.</summary>
        public static JObject Read(BookData data)
        {
            var json = data.GetVariableOrNull(kDataBookKey, "*").Unencoded;
            var games = new JObject();
            if (string.IsNullOrEmpty(json))
                return games;
            foreach (var game in JArray.Parse(json).Cast<JObject>())
            {
                var id = (string)game["id"];
                game.Remove("id");
                games[id] = game;
            }
            return games;
        }

        /// <summary>Replace the games of the book.</summary>
        public static void Write(BookData data, JObject games)
        {
            if (!games.HasValues)
            {
                data.RemoveAllForms(kDataBookKey);
                return;
            }
            // A list, because BookData takes a value that starts with "{" for a placeholder and does not read it.
            var list = new JArray(
                games
                    .Properties()
                    .Select(game =>
                    {
                        var withId = (JObject)game.Value.DeepClone();
                        withId.AddFirst(new JProperty("id", game.Name));
                        return withId;
                    })
            );
            data.Set(
                kDataBookKey,
                XmlString.FromUnencoded(list.ToString(Newtonsoft.Json.Formatting.None)),
                "*"
            );
        }

        /// <summary>
        /// Forget the games that have no page any more. This is for when a book is opened, not for when a page is
        /// deleted, because the person can still undo that.
        /// </summary>
        public static void RemoveGamesWithoutPages(HtmlDom dom, BookData data)
        {
            var games = Read(data);
            if (!games.HasValues)
                return;
            var used = new HashSet<string>(
                dom.GetPageElements().Select(page => page.GetAttribute(kGameAttribute))
            );
            var unused = games.Properties().Where(game => !used.Contains(game.Name)).ToList();
            if (!unused.Any())
                return;
            unused.ForEach(game => game.Remove());
            Write(data, games);
        }

        /// <summary>
        /// A page was copied, from this book or another. The copy is in the same game, and starts the same level. When this
        /// book does not have the game, the game comes along. A game with the same id can play differently here, because the
        /// books are copies of each other or an earlier page brought it. Then the page gets a game of its own. A page that is
        /// in no game yet, such as one from a template, gets a new one.
        /// </summary>
        /// <param name="copyScript">Makes sure that this book has the script, and returns its name here</param>
        public static void PageWasCopied(
            SafeXmlElement copy,
            BookData from,
            BookData to,
            Func<string, string> copyScript
        )
        {
            void BringScript(JObject game)
            {
                if (game["script"] != null)
                    game["script"] = copyScript((string)game["script"]);
            }
            var id = copy.GetAttribute(kGameAttribute);
            var source = string.IsNullOrEmpty(id) ? null : Read(from)[id] as JObject;
            if (source == null && !IsGamePage(copy))
            {
                copy.RemoveAttribute(kGameAttribute);
                return;
            }
            var games = Read(to);
            if (source == null)
            {
                MakeGame(new[] { copy }, games);
                BringScript((JObject)games[copy.GetAttribute(kGameAttribute)]);
                Write(to, games);
                return;
            }
            if (from == to)
                return;
            var game = (JObject)source.DeepClone();
            BringScript(game);
            // The theme can have a new name in this book.
            if (GameThemeRules.GetTheme(copy) != null)
                game["theme"] = GameThemeRules.GetTheme(copy);

            var levelsToPlay = GetLevelsToPlay(copy, game);
            var same = games
                .Properties()
                .FirstOrDefault(other =>
                    (other.Name == id || (string)other.Value[kCopyOf] == id)
                    && PlaysTheSame((JObject)other.Value, game)
                );
            if (same != null)
            {
                copy.SetAttribute(kGameAttribute, same.Name);
                if (AddMissingLevels((JObject)same.Value, levelsToPlay))
                    Write(to, games);
                WriteThemesOnPages(new[] { copy }, games);
                return;
            }
            if (games[id] != null)
            {
                game[kCopyOf] = id;
                id = Guid.NewGuid().ToString();
                copy.SetAttribute(kGameAttribute, id);
            }
            games[id] = game;
            Write(to, games);
        }

        /// <summary>
        /// A page that is not itself played got another layout: it stays in its game, with the theme. A page that is played, or
        /// gets a layout that is, has more to it than that, and changes as it always did.
        /// </summary>
        public static void KeepPageInGame(SafeXmlElement oldPage, SafeXmlElement newPage)
        {
            var id = oldPage.GetAttribute(kGameAttribute);
            if (
                string.IsNullOrEmpty(id)
                || !string.IsNullOrEmpty(oldPage.GetAttribute("data-activity"))
                || !string.IsNullOrEmpty(newPage.GetAttribute("data-activity"))
            )
                return;
            newPage.SetAttribute(kGameAttribute, id);
            var theme = GameThemeRules.GetTheme(oldPage);
            if (theme != null)
                GameThemeRules.SetTheme(newPage, theme);
        }

        private static IEnumerable<JObject> GetLevels(JObject game) =>
            (game["levels"] as JArray ?? new JArray()).Cast<JObject>();

        // The levels of the game that the page and its buttons name. A page that names none that exists plays the first level
        // of its game. The first can be another one in the game that the page joins, so the page gets its name.
        private static List<JObject> GetLevelsToPlay(SafeXmlElement page, JObject game)
        {
            var levels = GetLevels(game).ToList();
            if (
                levels.Any()
                && page.HasAttribute(kPlayedByScriptAttribute)
                && levels.All(level => (string)level["id"] != page.GetAttribute(kLevelAttribute))
            )
                page.SetAttribute(kLevelAttribute, (string)levels[0]["id"]);
            var named = page.SafeSelectNodes($"descendant-or-self::*[@{kLevelAttribute}]")
                .Cast<SafeXmlElement>()
                .Select(e => e.GetAttribute(kLevelAttribute))
                .ToHashSet();
            return levels.Where(level => named.Contains((string)level["id"])).ToList();
        }

        // Whether two games have the same script and settings, and the same rounds in each level that both have. The name and
        // the theme do not count.
        private static bool PlaysTheSame(JObject one, JObject other)
        {
            var levels = GetLevels(one).ToDictionary(level => (string)level["id"]);
            return (string)one["script"] == (string)other["script"]
                && JToken.DeepEquals(
                    one["settings"] ?? new JObject(),
                    other["settings"] ?? new JObject()
                )
                && GetLevels(other)
                    .All(level =>
                        !levels.TryGetValue((string)level["id"], out var match)
                        || JToken.DeepEquals(level, match)
                    );
        }

        // Puts those of the levels that the game does not have after its own. Returns whether there were any.
        private static bool AddMissingLevels(JObject game, List<JObject> levels)
        {
            var ids = GetLevels(game).Select(level => (string)level["id"]).ToHashSet();
            var missing = levels.Where(level => !ids.Contains((string)level["id"])).ToList();
            if (!missing.Any())
                return false;
            missing.ForEach(level => AddLevel(game, level));
            return true;
        }

        private static void AddLevel(JObject game, JObject level)
        {
            if (game["levels"] == null)
                game["levels"] = new JArray();
            ((JArray)game["levels"]).Add(level);
        }

        /// <summary>
        /// A page of the Games template that is not itself played, such as a menu or one with the score, was added and is in no
        /// game: put it in the game of the nearest page before it, or else after it, that is in one. A page with a button for
        /// a level looks after it first. In a book without games it stays in none, until the author chooses one. The one button
        /// of the template's menu becomes a button for each level of the game. A copy of a menu keeps the buttons that it has.
        /// </summary>
        public static void JoinGameOfNearestPage(SafeXmlElement added, HtmlDom dom, BookData data)
        {
            if (
                added.GetAttribute("data-tool-id") != "game"
                || !string.IsNullOrEmpty(added.GetAttribute("data-activity"))
                || !string.IsNullOrEmpty(added.GetAttribute(kGameAttribute))
            )
                return;
            var isMenu = added.SafeSelectNodes($".//div[@{kLevelNumberAttribute}]").Length > 0;
            var pages = dom.GetPageElements().ToList();
            var index = pages.IndexOf(added);
            var before = pages.Take(index).Reverse();
            var after = pages.Skip(index + 1);
            var id = (isMenu ? after.Concat(before) : before.Concat(after))
                .Select(page => page.GetAttribute(kGameAttribute))
                .FirstOrDefault(game => !string.IsNullOrEmpty(game));
            var games = Read(data);
            if (id != null)
            {
                added.SetAttribute(kGameAttribute, id);
                WriteThemesOnPages(new[] { added }, games);
            }
            if (isMenu)
                MakeLevelButtons(added, id == null ? null : games[id] as JObject, pages);
        }

        // The template's menu has one button. Put one like it there for each level of the game, or none when there is
        // nothing to play yet. A game without levels is played as if it had one.
        private static void MakeLevelButtons(
            SafeXmlElement menu,
            JObject game,
            List<SafeXmlElement> pages
        )
        {
            var buttons = menu.SafeSelectNodes($".//div[@{kLevelNumberAttribute}]")
                .Cast<SafeXmlElement>()
                .ToList();
            // Only the template's button leads nowhere.
            if (buttons.Count != 1 || buttons[0].HasAttribute("data-href"))
                return;
            var pattern = buttons[0];
            var levels = game == null ? new List<JObject>() : GetLevels(game).ToList();
            var playedPages = pages
                .Where(page =>
                    game != null
                    && page.GetAttribute(kGameAttribute) == menu.GetAttribute(kGameAttribute)
                    && IsGamePage(page)
                )
                .ToList();
            // The levels are those of the game's script.
            var start =
                playedPages.FirstOrDefault(page =>
                    levels.Any() && page.HasAttribute(kPlayedByScriptAttribute)
                ) ?? playedPages.FirstOrDefault();
            if (start != null)
            {
                var ids = levels.Select(level => (string)level["id"]).DefaultIfEmpty(null).ToList();
                var isLandscape = menu.GetAttribute("data-initial-page-orientation") == "landscape";
                var places = PlaceLevelButtons(ids.Count, isLandscape);
                for (var i = 0; i < ids.Count; i++)
                {
                    var button = (SafeXmlElement)pattern.CloneNode(true);
                    button.SetAttribute(kLevelNumberAttribute, (i + 1).ToString());
                    button.SetAttribute("data-href", "#" + start.GetAttribute("id"));
                    if (ids[i] != null)
                        button.SetAttribute(kLevelAttribute, ids[i]);
                    button.SetAttribute("style", places[i]);
                    // Each object of a canvas has a layer of its own. The template's button has the top one.
                    button.SetAttribute(
                        "data-bubble",
                        System.Text.RegularExpressions.Regex.Replace(
                            button.GetAttribute("data-bubble"),
                            "(`level`:)([0-9]+)",
                            match => match.Groups[1].Value + (int.Parse(match.Groups[2].Value) + i)
                        )
                    );
                    pattern.ParentNode.InsertBefore(button, pattern);
                }
            }
            pattern.ParentNode.RemoveChild(pattern);
        }

        // The styles that place this many buttons in rows below the title of the template's menu, as large as there is room
        // for.
        private static List<string> PlaceLevelButtons(int count, bool isLandscape)
        {
            const double gap = 20;
            const double widthForHeight = 1.25;
            var (left, top, width, height) = isLandscape
                ? (40.0, 120.0, 592.0, 220.0)
                : (24.0, 190.0, 330.0, 430.0);
            var size = 0.0;
            var columns = 1;
            for (var c = 1; c <= count; c++)
            {
                var rowsNeeded = Math.Ceiling(count / (double)c);
                var fits = Math.Min(
                    150,
                    Math.Min(
                        (width - (c - 1) * gap) / c,
                        (height - (rowsNeeded - 1) * gap) / rowsNeeded * widthForHeight
                    )
                );
                if (fits > size)
                {
                    size = fits;
                    columns = c;
                }
            }
            var buttonHeight = size / widthForHeight;
            var rows = (count + columns - 1) / columns;
            var firstTop = top + (height - rows * buttonHeight - (rows - 1) * gap) / 2;
            return Enumerable
                .Range(0, count)
                .Select(i =>
                {
                    var row = i / columns;
                    var inRow = Math.Min(columns, count - row * columns);
                    var firstLeft = left + (width - inRow * size - (inRow - 1) * gap) / 2;
                    var x = Math.Round(firstLeft + i % columns * (size + gap));
                    var y = Math.Round(firstTop + row * (buttonHeight + gap));
                    return $"left: {x}px; top: {y}px; width: {Math.Floor(size)}px; height: {Math.Floor(buttonHeight)}px;";
                })
                .ToList();
        }

        /// <summary>
        /// Put each game page that is in no game into one, and move into the game what belongs there. A page is in no game
        /// when it is from before there were games of a book, or when a program that knows nothing of them wrote it.
        /// </summary>
        public static void PutPagesInGames(HtmlDom dom, BookData data)
        {
            var pages = dom.GetPageElements().ToList();
            bool IsOutOfDate(SafeXmlElement page) =>
                IsGamePage(page)
                && (
                    string.IsNullOrEmpty(page.GetAttribute(kGameAttribute))
                    || kAttributesOfGame.Any(page.HasAttribute)
                );
            if (!pages.Any(IsOutOfDate))
                return;
            var games = Read(data);
            foreach (var page in pages.Where(IsOutOfDate))
            {
                var id = page.GetAttribute(kGameAttribute);
                if (string.IsNullOrEmpty(id))
                    MakeGame(FindPagesOfSameGame(page, pages), games);
                else if (games[id] is JObject game)
                    MoveIntoGame(page, game);
            }
            Write(data, games);
        }

        /// <summary>
        /// Write on a page that is about to be edited what the code there looks for on it: the script of its game.
        /// </summary>
        public static void PreparePageForEditing(SafeXmlElement page, BookData data)
        {
            var id = page.GetAttribute(kGameAttribute);
            if (string.IsNullOrEmpty(id))
                return;
            if (
                !(Read(data)[id] is JObject game)
                || game["script"] == null
                || !page.HasAttribute(kPlayedByScriptAttribute)
            )
                return;
            page.SetAttribute(kScriptAttribute, (string)game["script"]);
            page.SetAttribute(kScriptUsesAttribute, (string)game["scriptUses"] ?? "");
        }

        /// <summary>Take off an edited page what PreparePageForEditing wrote on it.</summary>
        public static void RemoveWhatGameHolds(SafeXmlElement page)
        {
            if (string.IsNullOrEmpty(page.GetAttribute(kGameAttribute)))
                return;
            foreach (var name in kAttributesOfGame)
                page.RemoveAttribute(name);
        }

        /// <summary>Give each page the class of the theme of its game.</summary>
        public static void WriteThemesOnPages(IEnumerable<SafeXmlElement> pages, JObject games)
        {
            foreach (var page in pages)
            {
                var id = page.GetAttribute(kGameAttribute);
                var theme = string.IsNullOrEmpty(id) ? null : (string)games[id]?["theme"];
                if (theme == null || theme == GameThemeRules.GetTheme(page))
                    continue;
                GameThemeRules.SetTheme(page, theme);
            }
        }

        /// <summary>
        /// A theme got a new name: use it in each game and on each page that has the theme, also where the theme is missing.
        /// </summary>
        public static void RenameTheme(HtmlDom dom, BookData data, string oldName, string newName)
        {
            var games = Read(data);
            var renamed = games
                .Properties()
                .Where(game => (string)game.Value["theme"] == oldName)
                .ToList();
            renamed.ForEach(game => game.Value["theme"] = newName);
            if (renamed.Any())
                Write(data, games);
            foreach (var page in dom.GetPageElements())
            {
                if (
                    GameThemeRules.GetTheme(page) != oldName
                    && page.GetAttribute(kMissingThemeAttribute) != oldName
                )
                    continue;
                page.RemoveAttribute(kMissingThemeAttribute);
                GameThemeRules.SetTheme(page, newName);
            }
        }

        // The kinds of game that the Game Tool makes (isCanvasGameActivityType in GameInfo.ts).
        private static bool IsGamePage(SafeXmlElement page)
        {
            var activity = page.GetAttribute("data-activity");
            return page.HasAttribute(kScriptAttribute)
                || activity.StartsWith("drag-", StringComparison.Ordinal)
                || activity == "multiple-choice";
        }

        private static JObject ReadSettings(SafeXmlElement page)
        {
            var json = page.GetAttribute(kSettingsAttribute);
            try
            {
                return string.IsNullOrEmpty(json) ? new JObject() : JObject.Parse(json);
            }
            catch (JsonException)
            {
                // The Game Tool, too, starts afresh from settings that nobody can read.
                return new JObject();
            }
        }

        private static void MakeGame(IEnumerable<SafeXmlElement> pages, JObject games)
        {
            var id = Guid.NewGuid().ToString();
            var names = games.Properties().Select(other => (string)other.Value["name"]).ToList();
            var number = 1;
            while (names.Contains($"Game {number}"))
                number++;
            var game = new JObject { ["name"] = $"Game {number}", ["settings"] = new JObject() };
            games[id] = game;
            foreach (var page in pages)
            {
                page.SetAttribute(kGameAttribute, id);
                if (IsGamePage(page))
                    MoveIntoGame(page, game);
            }
        }

        // Moves from a page into its game what belongs there. What the game has already stays.
        private static void MoveIntoGame(SafeXmlElement page, JObject game)
        {
            if (game["theme"] == null && GameThemeRules.GetTheme(page) != null)
                game["theme"] = GameThemeRules.GetTheme(page);
            var settings = ReadSettings(page);
            if (game["settings"] == null)
                game["settings"] = new JObject();
            foreach (var name in kSettingsOfGame.Where(name => settings[name] != null))
            {
                if (game["settings"][name] == null)
                    game["settings"][name] = settings[name];
                settings.Remove(name);
            }
            var script = page.GetAttribute(kScriptAttribute);
            if (!string.IsNullOrEmpty(script))
            {
                if (game["script"] == null)
                {
                    game["script"] = script;
                    game["scriptUses"] = page.GetAttribute(kScriptUsesAttribute);
                }
                page.SetAttribute(kPlayedByScriptAttribute, "true");
                var level = new JObject
                {
                    ["id"] = Guid.NewGuid().ToString(),
                    ["rounds"] = JArray.Parse(
                        page.HasAttribute(kRoundsAttribute)
                            ? page.GetAttribute(kRoundsAttribute)
                            : "[{}]"
                    ),
                };
                if (settings["shuffleTasks"] != null)
                    level["shuffleRounds"] = settings["shuffleTasks"];
                if (settings["stopAfterTasks"] != null)
                    level["stopAfterRounds"] = settings["stopAfterTasks"];
                AddLevel(game, level);
                page.SetAttribute(kLevelAttribute, (string)level["id"]);
                settings.Remove("shuffleTasks");
                settings.Remove("stopAfterTasks");
            }
            if (settings.HasValues)
                page.SetAttribute(kSettingsAttribute, settings.ToString(Formatting.None));
            else
                page.RemoveAttribute(kSettingsAttribute);
            RemoveWhatGameHolds(page);
        }

        private static IEnumerable<string> GetIdsOfLinkedPages(SafeXmlElement page) =>
            page.SafeSelectNodes(".//*[starts-with(@data-href, '#') or starts-with(@href, '#')]")
                .Cast<SafeXmlElement>()
                .Select(link =>
                    (
                        link.HasAttribute("data-href")
                            ? link.GetAttribute("data-href")
                            : link.GetAttribute("href")
                    ).Substring(1)
                );

        // The pages that make one game with this one: those that share its score, the menu that leads to it, the other
        // levels of that menu, and the page that they go on to. A page that also links to a page that is no game, such as
        // a table of contents, is no menu. Game pages that differ in what a game has only once are not one game.
        private static List<SafeXmlElement> FindPagesOfSameGame(
            SafeXmlElement start,
            List<SafeXmlElement> pages
        )
        {
            string DescribeGame(SafeXmlElement page)
            {
                var settings = ReadSettings(page);
                return string.Join(
                    "|",
                    kSettingsOfGame
                        .Select(name => settings[name]?.ToString())
                        .Append(page.GetAttribute(kScriptAttribute))
                        .Append(GameThemeRules.GetTheme(page))
                );
            }
            var description = DescribeGame(start);
            var score = (string)ReadSettings(start)["addScoreTo"];
            var free = pages
                .Where(page =>
                    string.IsNullOrEmpty(page.GetAttribute(kGameAttribute))
                    && (!IsGamePage(page) || DescribeGame(page) == description)
                )
                .ToList();
            var byId = free.GroupBy(page => page.GetAttribute("id"))
                .ToDictionary(group => group.Key, group => group.First());
            var found = new HashSet<string>(
                free.Where(page =>
                        page == start
                        || (
                            score != null
                            && IsGamePage(page)
                            && (string)ReadSettings(page)["addScoreTo"] == score
                        )
                    )
                    .Select(page => page.GetAttribute("id"))
            );
            bool IsFreeGamePage(string id) =>
                byId.TryGetValue(id, out var page) && IsGamePage(page);
            for (var countBefore = 0; countBefore < found.Count; )
            {
                countBefore = found.Count;
                foreach (var page in free)
                {
                    var id = page.GetAttribute("id");
                    if (IsGamePage(page))
                    {
                        var next = (string)ReadSettings(page)["goToPageWhenFinished"];
                        if (found.Contains(id) && next != null && byId.ContainsKey(next))
                            found.Add(next);
                        continue;
                    }
                    var links = GetIdsOfLinkedPages(page).ToList();
                    if (
                        links.Any(found.Contains)
                        && links.All(link => found.Contains(link) || IsFreeGamePage(link))
                    )
                        found.Add(id);
                    if (found.Contains(id))
                        found.UnionWith(links.Where(IsFreeGamePage));
                }
            }
            return free.Where(page => found.Contains(page.GetAttribute("id"))).ToList();
        }
    }
}
