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
        // Meta elements Save() stamps on the book as it writes it, so the book in memory need not
        // hold them until then.
        private static readonly string[] kMetasStampedBySave =
        {
            "Generator",
            "BloomFormatVersion",
            "FeatureRequirement",
            BookProcessor.kPageLayoutUpdateLevelMeta,
        };

        private const string kDataDivPartPrefix = "data div ";

        /// <summary>
        /// Describe each part of the book whose in-memory form differs from its form on disk, at
        /// most maxReported of them. Empty when disk holds everything.
        /// </summary>
        public static List<string> Find(IBookStorage storage, int maxReported = 10)
        {
            var differences = new List<string>();
            differences.AddRange(FindHtmlDifferences(storage));
            var info = storage.BookInfo;
            AddJsonDifference(
                differences,
                BookMetaData.MetaDataPath(storage.FolderPath),
                info.MetaData.Json
            );
            AddJsonDifference(
                differences,
                PublishSettings.PublishSettingsPath(storage.FolderPath),
                info.PublishSettings.Json
            );
            AddJsonDifference(
                differences,
                AppearanceSettings.AppearanceJsonPath(storage.FolderPath),
                info.AppearanceSettings.Json
            );
            return differences.Take(maxReported).ToList();
        }

        // Both sides go through the same HTML writer and reader, so that only a real difference in
        // content shows, not a difference between the DOM and how it reads back from disk.
        private static IEnumerable<string> FindHtmlDifferences(IBookStorage storage)
        {
            var inMemory = Parts(
                new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtml(storage.GetHtmlAsSaveWouldWriteIt()))
            );
            var onDisk = Parts(
                new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtmlFile(storage.PathToExistingHtml))
            );
            foreach (var part in inMemory)
            {
                if (!onDisk.TryGetValue(part.Key, out var diskXml))
                    yield return $"{part.Key} is in memory but not on disk";
                else if (diskXml != part.Value)
                    yield return $"{part.Key} differs: {FirstDifference(part.Value, diskXml)}";
            }
            foreach (var key in onDisk.Keys.Where(k => !inMemory.ContainsKey(k)))
                yield return $"{key} is on disk but not in memory";
            // The data div is looked up by key, never by position, so the order of its entries means
            // nothing; Bloom moves them about as it updates them.
            bool OrderMatters(string key) =>
                !key.StartsWith(kDataDivPartPrefix, StringComparison.Ordinal);
            var memoryOrder = inMemory
                .Keys.Where(k => onDisk.ContainsKey(k) && OrderMatters(k))
                .ToList();
            var diskOrder = onDisk
                .Keys.Where(k => inMemory.ContainsKey(k) && OrderMatters(k))
                .ToList();
            var firstMoved = Enumerable
                .Range(0, memoryOrder.Count)
                .FirstOrDefault(i => memoryOrder[i] != diskOrder[i], -1);
            if (firstMoved >= 0)
                yield return $"the parts of the book are in a different order: in memory {firstMoved + 1}th is {memoryOrder[firstMoved]}, on disk it is {diskOrder[firstMoved]}";
        }

        // The book cut into named parts: each element of the head, each page, and each element of
        // the data div. Naming them makes a report say where the difference is, which a comparison
        // of the whole file could not.
        private static Dictionary<string, string> Parts(HtmlDom dom)
        {
            // Insertion order is kept, so the order check above can compare sequences.
            var parts = new Dictionary<string, string>();
            foreach (var element in ChildElements(dom.Head))
            {
                if (
                    element.Name == "meta"
                    && kMetasStampedBySave.Contains(element.GetAttribute("name"))
                )
                    continue;
                AddPart(parts, "head " + DescribeHeadElement(element), element);
            }
            foreach (var element in ChildElements(dom.Body))
            {
                if (element.GetAttribute("id") == "bloomDataDiv")
                {
                    foreach (var datum in ChildElements(element))
                        AddPart(
                            parts,
                            $"{kDataDivPartPrefix}{datum.Name} data-book='{datum.GetAttribute("data-book")}' data-xmatter-page='{datum.GetAttribute("data-xmatter-page")}' lang='{datum.GetAttribute("lang")}'",
                            datum
                        );
                }
                else if (element.HasClass("bloom-page"))
                    AddPart(parts, $"page {element.GetAttribute("id")}", element);
                else
                    AddPart(parts, "body " + element.Name, element);
            }
            return parts;
        }

        private static void AddPart(
            Dictionary<string, string> parts,
            string name,
            SafeXmlElement element
        )
        {
            // Two parts can share a description (two stylesheet links that both lack an href, say).
            var key = name;
            for (var n = 2; parts.ContainsKey(key); n++)
                key = $"{name} #{n}";
            parts[key] = element.GetXmlIgnoringAttributeOrder();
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

        // A short excerpt of each side around where they first differ, for the report.
        private static string FirstDifference(string inMemory, string onDisk)
        {
            var i = 0;
            while (i < inMemory.Length && i < onDisk.Length && inMemory[i] == onDisk[i])
                i++;
            var start = Math.Max(0, i - 60);
            return $"in memory '…{Excerpt(inMemory, start)}…', on disk '…{Excerpt(onDisk, start)}…'";
        }

        private static string Excerpt(string s, int start)
        {
            return start >= s.Length ? "" : s.Substring(start, Math.Min(160, s.Length - start));
        }

        private static void AddJsonDifference(
            List<string> differences,
            string path,
            string jsonInMemory
        )
        {
            var name = System.IO.Path.GetFileName(path);
            if (!RobustFile.Exists(path))
            {
                differences.Add($"{name} is not on disk");
                return;
            }
            var inMemory = JObject.Parse(jsonInMemory);
            var onDisk = JObject.Parse(RobustFile.ReadAllText(path));
            var keys = inMemory
                .Properties()
                .Select(p => p.Name)
                .Union(onDisk.Properties().Select(p => p.Name));
            foreach (var key in keys)
            {
                var memoryValue = inMemory[key];
                var diskValue = onDisk[key];
                if (!JToken.DeepEquals(memoryValue, diskValue))
                    differences.Add(
                        $"{name} differs at '{key}': in memory {Show(memoryValue)}, on disk {Show(diskValue)}"
                    );
            }
        }

        private static string Show(JToken value)
        {
            if (value == null)
                return "(absent)";
            var text = value.ToString(Newtonsoft.Json.Formatting.None);
            return text.Length > 160 ? text.Substring(0, 160) + "…" : text;
        }
    }
}
