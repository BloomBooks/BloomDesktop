using System;
using System.Collections.Generic;
using System.Linq;
using Bloom.SafeXml;
using Newtonsoft.Json.Linq;
using SIL.IO;

namespace Bloom.Book
{
    /// <summary>
    /// Finds changes to a book that are in memory but not on disk.
    ///
    /// Bloom writes a book only when something has told it the book changed. Code that changes the
    /// book in memory and counts on some later save to write it out loses that change whenever no
    /// later save comes: the user leaves the book, or quits, having changed nothing else. Nothing
    /// shows the loss at the time; the change is simply missing the next time the book is opened.
    ///
    /// So at a moment when Bloom believes the book is fully written, this compares what a save would
    /// write now with what is on disk: the book's HTML, meta.json, publish-settings.json and
    /// appearance.json. Any difference is a change that nothing wrote. It knows nothing about which
    /// code makes changes, so it catches code that does not exist yet.
    /// </summary>
    public static class UnwrittenBookChanges
    {
        // Enough to show what kind of change was left unwritten; the rest is more of the same.
        private const int kMaxReported = 10;

        /// <summary>
        /// Describe each part of the book whose in-memory form differs from its form on disk, at
        /// most kMaxReported of them. Empty when disk holds everything.
        /// </summary>
        public static List<string> Find(IBookStorage storage)
        {
            var info = storage.BookInfo;
            var folder = storage.FolderPath;
            var jsonFiles = new[]
            {
                (BookMetaData.MetaDataPath(folder), info.MetaData.Json),
                (PublishSettings.PublishSettingsPath(folder), info.PublishSettings.Json),
                (AppearanceSettings.AppearanceJsonPath(folder), info.AppearanceSettings.Json),
            };
            return FindHtmlDifferences(storage)
                .Concat(jsonFiles.SelectMany(file => FindJsonDifferences(file.Item1, file.Item2)))
                .Take(kMaxReported)
                .ToList();
        }

        // Both sides go through the same HTML writer and reader, so that only a real difference in
        // content shows, not a difference between the DOM and how it reads back from disk.
        private static IEnumerable<string> FindHtmlDifferences(IBookStorage storage)
        {
            var inMemory = new BookParts(
                new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtml(storage.GetHtmlAsSaveWouldWriteIt()))
            );
            var onDisk = new BookParts(
                new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtmlFile(storage.PathToExistingHtml))
            );
            foreach (
                var difference in CompareParts(inMemory.Ordered, onDisk.Ordered)
                    .Concat(CompareParts(inMemory.Unordered, onDisk.Unordered))
            )
                yield return difference;

            var memoryOrder = inMemory.Ordered.Keys.Where(onDisk.Ordered.ContainsKey).ToList();
            var diskOrder = onDisk.Ordered.Keys.Where(inMemory.Ordered.ContainsKey).ToList();
            var firstMoved = Enumerable
                .Range(0, memoryOrder.Count)
                .FirstOrDefault(i => memoryOrder[i] != diskOrder[i], -1);
            if (firstMoved >= 0)
                yield return $"the parts of the book are in a different order: in memory {firstMoved + 1}th is {memoryOrder[firstMoved]}, on disk it is {diskOrder[firstMoved]}";
        }

        private static IEnumerable<string> CompareParts(
            Dictionary<string, string> inMemory,
            Dictionary<string, string> onDisk
        )
        {
            foreach (var part in inMemory)
            {
                if (!onDisk.TryGetValue(part.Key, out var diskXml))
                    yield return $"{part.Key} is in memory but not on disk";
                else if (diskXml != part.Value)
                    yield return $"{part.Key} differs: {FirstDifference(part.Value, diskXml)}";
            }
            foreach (var key in onDisk.Keys.Where(k => !inMemory.ContainsKey(k)))
                yield return $"{key} is on disk but not in memory";
        }

        // The book cut into named parts, so that a report can say where a difference is, which a
        // comparison of the whole file could not.
        private class BookParts
        {
            // Each element of the head (but the meta elements Save() stamps as it writes), each
            // page, and anything else in the body, in document order, which matters.
            public readonly Dictionary<string, string> Ordered = new Dictionary<string, string>();

            // The parts whose position means nothing: each entry of the data div, which is looked up
            // by key, never by position, and which Bloom moves about as it updates it; and the
            // attributes of <html> and <body>, where Bloom records some book-wide settings (whether
            // a book is leveled or decodable, for one).
            public readonly Dictionary<string, string> Unordered = new Dictionary<string, string>();

            public BookParts(HtmlDom dom)
            {
                Unordered["html attributes"] = AttributesOf(dom.RawDom.DocumentElement);
                Unordered["body attributes"] = AttributesOf(dom.Body);
                foreach (var element in ChildElements(dom.Head))
                {
                    if (
                        element.Name == "meta"
                        && BookStorage.MetasStampedBySave.Contains(element.GetAttribute("name"))
                    )
                        continue;
                    Add(Ordered, "head " + DescribeHeadElement(element), element);
                }
                foreach (var element in ChildElements(dom.Body))
                {
                    if (element.GetAttribute("id") == "bloomDataDiv")
                    {
                        foreach (var datum in ChildElements(element))
                            Add(
                                Unordered,
                                $"data div {datum.Name} data-book='{datum.GetAttribute("data-book")}' data-xmatter-page='{datum.GetAttribute("data-xmatter-page")}' lang='{datum.GetAttribute("lang")}'",
                                datum
                            );
                    }
                    else if (element.HasClass("bloom-page"))
                        Add(Ordered, $"page {element.GetAttribute("id")}", element);
                    else
                        Add(Ordered, "body " + element.Name, element);
                }
            }

            private static void Add(
                Dictionary<string, string> parts,
                string name,
                SafeXmlElement element
            )
            {
                // Two parts can share a description (two stylesheet links that both lack an href,
                // say).
                var key = name;
                for (var n = 2; parts.ContainsKey(key); n++)
                    key = $"{name} #{n}";
                parts[key] = element.GetXmlIgnoringAttributeOrder();
            }

            // The element's own attributes, in name order, without its content.
            private static string AttributesOf(SafeXmlElement element)
            {
                return string.Join(
                    " ",
                    element
                        .AttributeNames.OrderBy(name => name, StringComparer.Ordinal)
                        .Select(name => $"{name}=\"{element.GetAttribute(name)}\"")
                );
            }
        }

        private static string DescribeHeadElement(SafeXmlElement element)
        {
            foreach (var attr in new[] { "name", "title", "href", "src", "charset", "http-equiv" })
            {
                var value = element.GetAttribute(attr);
                if (!string.IsNullOrEmpty(value))
                    return $"{element.Name} {attr}='{value}'";
            }
            return element.Name;
        }

        private static IEnumerable<SafeXmlElement> ChildElements(SafeXmlElement parent)
        {
            return parent.ChildNodes.OfType<SafeXmlElement>();
        }

        // A short excerpt of each side from a little before where they first differ, for the report.
        private static string FirstDifference(string inMemory, string onDisk)
        {
            var i = 0;
            while (i < inMemory.Length && i < onDisk.Length && inMemory[i] == onDisk[i])
                i++;
            var start = Math.Max(0, i - 60);
            return $"in memory '…{Shorten(inMemory, start)}', on disk '…{Shorten(onDisk, start)}'";
        }

        // At most 160 characters of `text` from `start`, ending with … when cut short.
        private static string Shorten(string text, int start = 0)
        {
            if (start >= text.Length)
                return "";
            var rest = text.Substring(start);
            return rest.Length > 160 ? rest.Substring(0, 160) + "…" : rest;
        }

        // Each top-level property of the JSON file at `path` that differs from `jsonInMemory`.
        private static IEnumerable<string> FindJsonDifferences(string path, string jsonInMemory)
        {
            var name = System.IO.Path.GetFileName(path);
            if (!RobustFile.Exists(path))
            {
                yield return $"{name} is not on disk";
                yield break;
            }
            var inMemory = JObject.Parse(jsonInMemory);
            var onDisk = JObject.Parse(RobustFile.ReadAllText(path));
            var keys = inMemory
                .Properties()
                .Select(p => p.Name)
                .Union(onDisk.Properties().Select(p => p.Name));
            foreach (var key in keys)
            {
                if (!JToken.DeepEquals(inMemory[key], onDisk[key]))
                    yield return $"{name} differs at '{key}': in memory {Show(inMemory[key])}, on disk {Show(onDisk[key])}";
            }
        }

        private static string Show(JToken value)
        {
            return value == null
                ? "(absent)"
                : Shorten(value.ToString(Newtonsoft.Json.Formatting.None));
        }
    }
}
