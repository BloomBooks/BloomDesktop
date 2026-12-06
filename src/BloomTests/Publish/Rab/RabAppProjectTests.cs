using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Xml.Linq;
using Bloom.Collection;
using Bloom.Publish.BloomPub;
using Bloom.Publish.Rab;
using BloomTests.TeamCollection;
using BloomTests.TestDoubles.CollectionTab;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.Publish.Rab
{
    public class RabAppProjectTests
    {
        // Kept BloomPUBs live in the temp folder, keyed by the collection's path, and these tests
        // reuse the same collection path; start each test with none (this run has its own temp
        // folder, see TestTempDirectory).
        [SetUp]
        public void ClearBloomPubCache()
        {
            if (Directory.Exists(BloomPubCache.CacheRoot))
                RobustIO.DeleteDirectoryAndContents(BloomPubCache.CacheRoot);
        }

        private const string kSampleAppDef =
            @"<?xml version='1.0' encoding='utf-8'?>
<app-definition type='RAB' program-version='13.4'>
  <project-name>Sample Project</project-name>
  <app-name lang='default'>Sample Project</app-name>
  <package>org.sil.sample</package>
  <version code='1' name='1.0'/>
  <books id='C01'>
    <book-collection-name>Main Collection</book-collection-name>
    <metadata>
      <meta name='copyright-text' content='copyright'/>
    </metadata>
    <book id='B001' type='bloom-player' bloom='true' format='html'>
      <name>Old Book</name>
      <font-choice type='book-collection'/>
      <filename>Old.htm</filename>
      <source>C:\old.bloompub</source>
    </book>
  </books>
</app-definition>";

        private static string GetRabTestDataPath(
            string fileName,
            [CallerFilePath] string currentFilePath = ""
        )
        {
            return Path.Combine(Path.GetDirectoryName(currentFilePath), "TestData", fileName);
        }

        [Test]
        public void SetBookEntries_ReplacesBookEntries_AndPreservesCollectionMetadata()
        {
            using var tempFile = TempFile.WithExtension(".appDef");
            RobustFile.WriteAllText(tempFile.Path, kSampleAppDef);

            var project = RabAppProject.Load(tempFile.Path);
            project.SetBookEntries(
                new[]
                {
                    new RabBookPublishInfo()
                    {
                        BookId = "book-1",
                        FolderPath = @"C:\books\book-1",
                        Title = "First Book",
                        BloomPubPath = @"C:\exports\first-book.bloompub",
                        ThumbnailFileName = "thumbnail.png",
                    },
                    new RabBookPublishInfo()
                    {
                        BookId = "book-2",
                        FolderPath = @"C:\books\book-2",
                        Title = "Second/Book",
                        BloomPubPath = @"C:\exports\second-book.bloompub",
                        ThumbnailFileName = "thumbnail.jpg",
                    },
                }
            );
            project.Save();

            var doc = XDocument.Load(tempFile.Path);
            var booksElement = doc.Root.Element("books");

            Assert.That(booksElement, Is.Not.Null);
            Assert.That(booksElement.Element("metadata"), Is.Not.Null);

            var books = booksElement.Elements("book").ToList();
            Assert.That(books, Has.Count.EqualTo(2));
            Assert.That(books[0].Element("name")?.Value, Is.EqualTo("First Book"));
            Assert.That(books[0].Element("filename")?.Value, Is.EqualTo("index.htm"));
            Assert.That(
                books[0].Element("source")?.Value,
                Is.EqualTo(@"C:\exports\first-book.bloompub")
            );
            Assert.That(books[1].Element("name")?.Value, Is.EqualTo("Second/Book"));
            Assert.That(books[1].Element("filename")?.Value, Is.EqualTo("index.htm"));
            Assert.That(
                books[1].Element("source")?.Value,
                Is.EqualTo(@"C:\exports\second-book.bloompub")
            );
            Assert.That(doc.Root.Element("apk-filename")?.Value, Is.EqualTo("Sample_Project.apk"));

            project.SetAppSettings(
                new RabAppSettings
                {
                    AppName = "Kasɩm Books",
                    ColorScheme = "Indigo",
                    PackageName = "org.sil.sample",
                }
            );
            project.Save();

            doc = XDocument.Load(tempFile.Path);
            Assert.That(doc.Root.Element("apk-filename")?.Value, Is.EqualTo("Kas_m_Books.apk"));

            var contentsPath = Path.Combine(
                Path.GetDirectoryName(tempFile.Path),
                Path.GetFileNameWithoutExtension(tempFile.Path) + "_data",
                "contents",
                "contents.xml"
            );
            Assert.That(RobustFile.Exists(contentsPath), Is.True);

            var contentsDoc = XDocument.Load(contentsPath);
            var contentsItems = contentsDoc
                .Root.Element("contents-items")
                ?.Elements("contents-item")
                .ToList();
            Assert.That(contentsItems, Has.Count.EqualTo(2));
            Assert.That(contentsItems[0].Element("title")?.Value, Is.EqualTo("First Book"));
            Assert.That(
                contentsItems[0].Element("image-filename")?.Value,
                Is.EqualTo("book-1-cover.png")
            );
            Assert.That(
                contentsItems[0].Element("link")?.Attribute("target")?.Value,
                Is.EqualTo("B001")
            );
            Assert.That(contentsItems[1].Element("title")?.Value, Is.EqualTo("Second/Book"));
            Assert.That(
                contentsItems[1].Element("image-filename")?.Value,
                Is.EqualTo("book-2-cover.jpg")
            );
            Assert.That(
                contentsItems[1].Element("link")?.Attribute("target")?.Value,
                Is.EqualTo("B002")
            );

            var homeScreenItems = contentsDoc
                .Root.Element("contents-screens")
                ?.Element("contents-screen")
                ?.Element("items")
                ?.Elements("item")
                .Select(item => (string)item.Attribute("id"))
                .ToArray();
            Assert.That(homeScreenItems, Is.EqualTo(new[] { "1", "2" }));
            Assert.That(
                contentsDoc
                    .Root.Element("features")
                    ?.Elements("feature")
                    .FirstOrDefault(feature => (string)feature.Attribute("name") == "title-type")
                    ?.Attribute("value")
                    ?.Value,
                Is.EqualTo("app-name")
            );
        }

        [TestCase("thumbnail.png")]
        [TestCase("thumbnail.jpg")]
        public void GetBloomPubThumbnailFileName_ReturnsThumbnailPresentInBloomPub(
            string thumbnailFileName
        )
        {
            using var tempFile = TempFile.WithExtension(".bloompub");
            RobustFile.Delete(tempFile.Path);
            using (var archive = ZipFile.Open(tempFile.Path, ZipArchiveMode.Create))
            {
                archive.CreateEntry("index.htm");
                archive.CreateEntry(thumbnailFileName);
            }

            Assert.That(
                RabProjectService.GetBloomPubThumbnailFileName(tempFile.Path),
                Is.EqualTo(thumbnailFileName)
            );
        }

        [Test]
        public void DeleteGeneratedBookData_RemovesGeneratedBooksFolder_WithoutTouchingContents()
        {
            using var tempFile = TempFile.WithExtension(".appDef");
            RobustFile.WriteAllText(tempFile.Path, kSampleAppDef);

            var dataRoot = Path.Combine(
                Path.GetDirectoryName(tempFile.Path),
                Path.GetFileNameWithoutExtension(tempFile.Path) + "_data"
            );
            var booksRoot = Path.Combine(dataRoot, "books");
            var staleBookPath = Path.Combine(booksRoot, "C01", "B001", "bloom", "meta.json");
            var contentsPath = Path.Combine(dataRoot, "contents", "contents.xml");

            Directory.CreateDirectory(Path.GetDirectoryName(staleBookPath));
            RobustFile.WriteAllText(staleBookPath, "{\"title\":\"butterfly\"}");
            Directory.CreateDirectory(Path.GetDirectoryName(contentsPath));
            RobustFile.WriteAllText(contentsPath, "<contents />");

            var project = RabAppProject.Load(tempFile.Path);
            project.DeleteGeneratedBookData();

            Assert.That(Directory.Exists(booksRoot), Is.False);
            Assert.That(RobustFile.Exists(contentsPath), Is.True);
        }

        [Test]
        public void SynchronizeFonts_ReplacesUnreferencedEntries_AndPreservesReferencedFamilyIds()
        {
            using var tempFile = TempFile.WithExtension(".appDef");
            RobustFile.WriteAllText(
                tempFile.Path,
                @"<?xml version='1.0' encoding='utf-8'?>
<app-definition type='RAB' program-version='13.4'>
    <project-name>Sample Project</project-name>
    <fonts>
        <font-handling>
            <viewer type='default'/>
        </font-handling>
        <font family='font1'>
            <font-name>Andika</font-name>
            <display-name>Andika</display-name>
            <filename format='woff2'>Andika-Regular.woff2</filename>
            <style-decl property='font-weight' value='normal'/>
            <style-decl property='font-style' value='normal'/>
        </font>
        <font family='Obsolete Font'>
            <font-name>Obsolete Font</font-name>
            <display-name>Obsolete Font</display-name>
            <filename format='woff2'>Obsolete-Regular.woff2</filename>
            <style-decl property='font-weight' value='normal'/>
            <style-decl property='font-style' value='normal'/>
        </font>
    </fonts>
    <books id='C01'>
        <styles-info>
            <text-font family='font1'/>
        </styles-info>
    </books>
</app-definition>"
            );

            var project = RabAppProject.Load(tempFile.Path);
            project.SynchronizeFonts(
                new[]
                {
                    new RabAppFontDefinition
                    {
                        FamilyName = "Andika",
                        FontName = "Andika",
                        DisplayName = "Andika",
                        FileName = "Andika-Regular.woff2",
                        Format = "woff2",
                        Weight = "normal",
                        Style = "normal",
                    },
                    new RabAppFontDefinition
                    {
                        FamilyName = "ABeeZee",
                        FontName = "ABeeZee Bold",
                        DisplayName = "ABeeZee",
                        FileName = "ABeeZee-Bold.woff2",
                        Format = "woff2",
                        Weight = "bold",
                        Style = "normal",
                    },
                }
            );
            project.Save();

            var document = XDocument.Load(tempFile.Path);
            var fonts = document.Root.Element("fonts")?.Elements("font").ToList();
            var andikaFont = fonts?.Single(font => font.Element("display-name")?.Value == "Andika");
            var abeezeeFont = fonts?.Single(font =>
                font.Element("display-name")?.Value == "ABeeZee"
            );

            Assert.That(fonts, Has.Count.EqualTo(2));
            Assert.That(
                andikaFont?.Attribute("family")?.Value,
                Is.EqualTo("font1"),
                "The existing referenced family id should be preserved for Andika."
            );
            Assert.That(andikaFont?.Element("display-name")?.Value, Is.EqualTo("Andika"));
            Assert.That(abeezeeFont?.Attribute("family")?.Value, Is.EqualTo("ABeeZee"));
            Assert.That(abeezeeFont?.Element("font-name")?.Value, Is.EqualTo("ABeeZee Bold"));
            Assert.That(
                fonts.Any(font => font.Element("display-name")?.Value == "Obsolete Font"),
                Is.False,
                "Unreferenced stale font entries should be removed."
            );
        }

        [Test]
        public void ReadFontDefinitionsFromBloomPub_ReadsEmbeddedFontFaces()
        {
            var bloomPubPath = GetRabTestDataPath("Book4.bloompub");

            var fonts = RabProjectService.ReadFontDefinitionsFromBloomPub(bloomPubPath);

            Assert.That(fonts, Has.Count.EqualTo(1));
            Assert.That(fonts[0].DisplayName, Is.EqualTo("ABeeZee"));
            Assert.That(fonts[0].FontName, Is.EqualTo("ABeeZee"));
            Assert.That(fonts[0].FileName, Is.EqualTo("ABeeZee-Regular.woff2"));
            Assert.That(fonts[0].Format, Is.EqualTo("woff2"));
            Assert.That(fonts[0].Weight, Is.EqualTo("normal"));
            Assert.That(fonts[0].Style, Is.EqualTo("normal"));
        }

        [Test]
        public void ReadFontDefinitionsFromBloomPubs_UsesPreloadedEmbeddedFonts()
        {
            var fonts = RabProjectService.ReadFontDefinitionsFromBloomPubs(
                new[]
                {
                    new RabBookPublishInfo
                    {
                        BloomPubPath = Path.Combine("missing", "book.bloompub"),
                        EmbeddedFonts = new List<RabAppFontDefinition>
                        {
                            new RabAppFontDefinition
                            {
                                FamilyName = "ABeeZee",
                                FontName = "ABeeZee",
                                DisplayName = "ABeeZee",
                                FileName = "ABeeZee-Regular.woff2",
                                Format = "woff2",
                                Weight = "normal",
                                Style = "normal",
                            },
                        },
                    },
                }
            );

            Assert.That(fonts, Has.Count.EqualTo(1));
            Assert.That(fonts[0].DisplayName, Is.EqualTo("ABeeZee"));
            Assert.That(fonts[0].FileName, Is.EqualTo("ABeeZee-Regular.woff2"));
        }

        // Writes a BloomPUB holding fonts.css and the given font files, each containing its own name.
        private static void WriteBloomPubWithFonts(
            string bloomPubPath,
            string fontsCss,
            params string[] fontFileNames
        )
        {
            using var archive = ZipFile.Open(bloomPubPath, ZipArchiveMode.Create);
            using (var cssWriter = new StreamWriter(archive.CreateEntry("fonts.css").Open()))
                cssWriter.Write(fontsCss);
            foreach (var fileName in fontFileNames)
            {
                using var fontWriter = new StreamWriter(archive.CreateEntry(fileName).Open());
                fontWriter.Write("contents of " + fileName);
            }
        }

        private const string kCharisRegularAndBoldCss =
            "@font-face {font-family:'Charis SIL'; font-weight:normal; font-style:normal; src:url('CharisSIL-Regular.ttf') format('truetype');}"
            + "@font-face {font-family:'Charis SIL'; font-weight:bold; font-style:normal; src:url('CharisSIL-Bold.ttf') format('truetype');}";

        [Test]
        public void CopyFilesFromBloomPubs_CopiesEachFontFaceOutOfTheBloomPubs()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var bookA = Path.Combine(tempFolder.Path, "a.bloompub");
            var bookB = Path.Combine(tempFolder.Path, "b.bloompub");
            WriteBloomPubWithFonts(
                bookA,
                kCharisRegularAndBoldCss,
                "CharisSIL-Regular.ttf",
                "CharisSIL-Bold.ttf"
            );
            // A second book using one of the same files must not trip over the earlier copy.
            WriteBloomPubWithFonts(
                bookB,
                "@font-face {font-family:'Charis SIL'; font-weight:normal; font-style:normal; src:url('CharisSIL-Regular.ttf') format('truetype');}",
                "CharisSIL-Regular.ttf"
            );
            var fontsFolder = Path.Combine(tempFolder.Path, "App_data", "fonts");
            Assert.That(Directory.Exists(fontsFolder), Is.False, "test setup: no fonts folder yet");

            RabProjectService.CopyFilesFromBloomPubs(
                new[]
                {
                    new RabBookPublishInfo { BloomPubPath = bookA },
                    new RabBookPublishInfo { BloomPubPath = bookB },
                },
                fontsFolder,
                Path.Combine(tempFolder.Path, "images")
            );

            Assert.That(
                RobustFile.ReadAllText(Path.Combine(fontsFolder, "CharisSIL-Regular.ttf")),
                Is.EqualTo("contents of CharisSIL-Regular.ttf")
            );
            Assert.That(
                RobustFile.ReadAllText(Path.Combine(fontsFolder, "CharisSIL-Bold.ttf")),
                Is.EqualTo("contents of CharisSIL-Bold.ttf")
            );
            Assert.That(Directory.GetFiles(fontsFolder), Has.Length.EqualTo(2));
        }

        [Test]
        public void CopyFilesFromBloomPubs_ReplacesAnOlderFontCopyAndKeepsOtherFiles()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var book = Path.Combine(tempFolder.Path, "a.bloompub");
            WriteBloomPubWithFonts(
                book,
                kCharisRegularAndBoldCss,
                "CharisSIL-Regular.ttf",
                "CharisSIL-Bold.ttf"
            );
            var fontsFolder = Path.Combine(tempFolder.Path, "fonts");
            Directory.CreateDirectory(fontsFolder);
            var regularPath = Path.Combine(fontsFolder, "CharisSIL-Regular.ttf");
            var rabFontPath = Path.Combine(fontsFolder, "Andika-Regular.ttf");
            RobustFile.WriteAllText(regularPath, "old");
            RobustFile.WriteAllText(rabFontPath, "put here by RAB");

            RabProjectService.CopyFilesFromBloomPubs(
                new[] { new RabBookPublishInfo { BloomPubPath = book } },
                fontsFolder,
                Path.Combine(tempFolder.Path, "images")
            );

            Assert.That(
                RobustFile.ReadAllText(regularPath),
                Is.EqualTo("contents of CharisSIL-Regular.ttf")
            );
            Assert.That(RobustFile.ReadAllText(rabFontPath), Is.EqualTo("put here by RAB"));
        }

        [Test]
        public void CopyFilesFromBloomPubs_ThrowsWhenTheBloomPubLacksAFontFile()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var book = Path.Combine(tempFolder.Path, "a.bloompub");
            WriteBloomPubWithFonts(book, kCharisRegularAndBoldCss, "CharisSIL-Regular.ttf");

            var exception = Assert.Throws<ApplicationException>(() =>
                RabProjectService.CopyFilesFromBloomPubs(
                    new[] { new RabBookPublishInfo { BloomPubPath = book } },
                    Path.Combine(tempFolder.Path, "fonts"),
                    Path.Combine(tempFolder.Path, "images")
                )
            );

            Assert.That(exception.Message, Does.Contain("CharisSIL-Bold.ttf"));
        }

        [Test]
        public void CopyFilesFromBloomPubs_CopiesEachBooksThumbnailUnderItsOwnName()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            RabBookPublishInfo MakeBook(string bookId, string thumbnailFileName)
            {
                var bloomPubPath = Path.Combine(tempFolder.Path, bookId + ".bloompub");
                using var archive = ZipFile.Open(bloomPubPath, ZipArchiveMode.Create);
                if (thumbnailFileName != null)
                {
                    using var writer = new StreamWriter(
                        archive.CreateEntry(thumbnailFileName).Open()
                    );
                    writer.Write("cover of " + bookId);
                }
                return new RabBookPublishInfo
                {
                    BookId = bookId,
                    BloomPubPath = bloomPubPath,
                    ThumbnailFileName = thumbnailFileName,
                    EmbeddedFonts = new List<RabAppFontDefinition>(),
                };
            }
            var books = new[]
            {
                MakeBook("png-book", "thumbnail.png"),
                MakeBook("jpg-book", "thumbnail.jpg"),
                MakeBook("no-cover-book", null),
            };
            var imagesFolder = Path.Combine(tempFolder.Path, "contents", "images");

            RabProjectService.CopyFilesFromBloomPubs(
                books,
                Path.Combine(tempFolder.Path, "fonts"),
                imagesFolder
            );

            Assert.That(
                RobustFile.ReadAllText(Path.Combine(imagesFolder, "png-book-cover.png")),
                Is.EqualTo("cover of png-book")
            );
            Assert.That(
                RobustFile.ReadAllText(Path.Combine(imagesFolder, "jpg-book-cover.jpg")),
                Is.EqualTo("cover of jpg-book")
            );
            Assert.That(
                Directory.GetFiles(imagesFolder).Select(Path.GetFileName),
                Is.EquivalentTo(new[] { "png-book-cover.png", "jpg-book-cover.jpg" }),
                "a book without a thumbnail gets no picture, and RAB leaves its picture out"
            );
        }

        [Test]
        public void GetContentsImageFileName_KeepsABookIdFromNamingAnotherFolder()
        {
            var name = RabAppProject.GetContentsImageFileName(
                new RabBookPublishInfo
                {
                    BookId = @"..\..\victim/x",
                    ThumbnailFileName = "thumbnail.jpg",
                }
            );

            Assert.That(name, Is.EqualTo("victimx-cover.jpg"));
            Assert.That(
                RabAppProject.GetContentsImageFileName(
                    new RabBookPublishInfo
                    {
                        BookId = "56f64b9b-1d18-4257-902e-779f20ef33a1",
                        ThumbnailFileName = "thumbnail.png",
                    }
                ),
                Is.EqualTo("56f64b9b-1d18-4257-902e-779f20ef33a1-cover.png"),
                "a real (GUID) book id is used as it is"
            );
        }

        [TestCase("My Collection", "my-collection", "org.sil.bloom.my.collection")]
        [TestCase("123 Numbers First", "123-numbers-first", "org.sil.bloom.a123.numbers.first")]
        [TestCase("***", "bloom-app", "org.sil.bloom.bloom.app")]
        public void NamingHelpers_CreateDeterministicProjectAndPackageNames(
            string collectionName,
            string expectedSlug,
            string expectedPackage
        )
        {
            Assert.That(
                RabProjectService.MakeProjectSlug(collectionName),
                Is.EqualTo(expectedSlug)
            );
            Assert.That(
                RabProjectService.MakePackageName(collectionName),
                Is.EqualTo(expectedPackage)
            );
        }

        [Test]
        public void MakePackageName_UsesCopyrightHolderForOrganizationSegment()
        {
            var packageName = RabProjectService.MakePackageName(
                "Libre Foobar",
                "2019 Do Gooders",
                Array.Empty<(string organizationName, string packageSegment)>()
            );

            Assert.That(packageName, Is.EqualTo("org.dogooders.bloom.libre.foobar"));
        }

        [Test]
        public void MakePackageName_UsesOrganizationPairOverrideWhenAvailable()
        {
            var packageName = RabProjectService.MakePackageName(
                "Sample App",
                "Copyright © 2026, SIL International",
                new[] { (organizationName: "SIL International", packageSegment: "sil") }
            );

            Assert.That(packageName, Is.EqualTo("org.sil.bloom.sample.app"));
        }

        [Test]
        public void GetPackageName_UsesCollectionLanguage1TagForDefaultPrefixAndIgnoresCollectionName()
        {
            var collectionSettings = new CollectionSettings { Language1Tag = "xyz" };
            var service = new LanguageAwareRabProjectService(
                "My Story Collection",
                collectionSettings
            );

            Assert.That(service.GetPackageNameForTest(), Is.EqualTo("org.sil.xyz.stories"));
        }

        [Test]
        public void FindRabLauncherPath_UsesRegistryInstallDir_WhenAvailable()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var registryInstallDir = Path.Combine(tempFolder.Path, "registry");
            var defaultInstallDir = Path.Combine(tempFolder.Path, "default");
            Directory.CreateDirectory(registryInstallDir);
            Directory.CreateDirectory(defaultInstallDir);
            RobustFile.WriteAllText(Path.Combine(registryInstallDir, "rab.bat"), "");
            RobustFile.WriteAllText(Path.Combine(defaultInstallDir, "rab.bat"), "");

            var service = new RegistryAwareRabProjectService(
                defaultInstallDir,
                registryInstallDir,
                "15.2"
            );

            Assert.That(
                service.FindRabLauncherPath(),
                Is.EqualTo(Path.Combine(registryInstallDir, "rab.bat"))
            );
        }

        [Test]
        public void FindRabLauncherPath_FallsBackToDefaultInstallDir_WhenRegistryMissing()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var defaultInstallDir = Path.Combine(tempFolder.Path, "default");
            Directory.CreateDirectory(defaultInstallDir);
            RobustFile.WriteAllText(Path.Combine(defaultInstallDir, "rab.bat"), "");

            var service = new RegistryAwareRabProjectService(defaultInstallDir, null, null);

            Assert.That(
                service.FindRabLauncherPath(),
                Is.EqualTo(Path.Combine(defaultInstallDir, "rab.bat"))
            );
        }

        [Test]
        public void GetAvailableIconChoices_ReturnsRepresentativePngFromEachInstalledRabIconFolder()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var installDir = Path.Combine(tempFolder.Path, "Reading App Builder");
            var iconRoot = Path.Combine(installDir, "images", "icons", "rab");
            var blackIconFolder = Path.Combine(iconRoot, "ab-001-black");
            var greenIconFolder = Path.Combine(iconRoot, "ab-003-green");
            Directory.CreateDirectory(blackIconFolder);
            Directory.CreateDirectory(greenIconFolder);
            RobustFile.WriteAllText(Path.Combine(blackIconFolder, "ab-001-black.png"), "png");
            RobustFile.WriteAllText(Path.Combine(blackIconFolder, "ab-001-black-36.png"), "png");
            RobustFile.WriteAllText(Path.Combine(greenIconFolder, "ab-003-green.png"), "png");

            var service = new RegistryAwareRabProjectService(tempFolder.Path, installDir, "14.0");

            var choices = service.GetAvailableIconChoices().ToArray();

            Assert.That(
                choices.Select(choice => choice.Id),
                Is.EqualTo(new[] { "ab-001-black", "ab-003-green" })
            );
            Assert.That(
                choices[0].IconPath,
                Is.EqualTo(Path.Combine(blackIconFolder, "ab-001-black.png"))
            );
            Assert.That(
                choices[1].IconPath,
                Is.EqualTo(Path.Combine(greenIconFolder, "ab-003-green.png"))
            );
        }

        [Test]
        public void GetAvailableIconChoices_IncludesBundledIconsAlongsideInstalledRabIcons()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var installDir = Path.Combine(tempFolder.Path, "Reading App Builder");
            var installedIconRoot = Path.Combine(installDir, "images", "icons", "rab");
            var installedIconFolder = Path.Combine(installedIconRoot, "ab-003-green");
            Directory.CreateDirectory(installedIconFolder);
            RobustFile.WriteAllText(Path.Combine(installedIconFolder, "ab-003-green.png"), "png");

            var bundledIconRoot = Path.Combine(tempFolder.Path, "appbuilder-icons");
            Directory.CreateDirectory(bundledIconRoot);
            RobustFile.WriteAllText(
                Path.Combine(bundledIconRoot, "bloom-ai-01-book-stack.png"),
                "png"
            );

            var service = new RegistryAwareRabProjectService(tempFolder.Path, installDir, "14.0")
            {
                BundledIconRootToReturn = bundledIconRoot,
            };

            var choices = service.GetAvailableIconChoices().ToArray();

            Assert.That(
                choices.Select(choice => choice.Id),
                Is.EqualTo(new[] { "ab-003-green", "bloom-ai-01-book-stack" })
            );
            Assert.That(
                choices.Single(choice => choice.Id == "ab-003-green").IconPath,
                Is.EqualTo(Path.Combine(installedIconFolder, "ab-003-green.png"))
            );
            Assert.That(
                choices.Single(choice => choice.Id == "bloom-ai-01-book-stack").IconPath,
                Is.EqualTo(Path.Combine(bundledIconRoot, "bloom-ai-01-book-stack.png"))
            );
        }

        [Test]
        public void GetAvailableIconChoices_AcceptsLegacyFolderBasedBundledIcons()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var installDir = Path.Combine(tempFolder.Path, "Reading App Builder");
            var bundledIconRoot = Path.Combine(tempFolder.Path, "appbuilder-icons");
            var bundledIconFolder = Path.Combine(bundledIconRoot, "bloom-ai-01-book-stack");
            Directory.CreateDirectory(bundledIconFolder);
            RobustFile.WriteAllText(
                Path.Combine(bundledIconFolder, "bloom-ai-01-book-stack.png"),
                "png"
            );

            var service = new RegistryAwareRabProjectService(tempFolder.Path, installDir, "14.0")
            {
                BundledIconRootToReturn = bundledIconRoot,
            };

            var choices = service.GetAvailableIconChoices().ToArray();

            Assert.That(
                choices.Select(choice => choice.Id),
                Is.EqualTo(new[] { "bloom-ai-01-book-stack" })
            );
            Assert.That(
                choices[0].IconPath,
                Is.EqualTo(Path.Combine(bundledIconFolder, "bloom-ai-01-book-stack.png"))
            );
        }

        [Test]
        public void RunRabCommand_IncludesRegistryVersionInNotFoundMessage()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var service = new RegistryAwareRabProjectService(
                Path.Combine(tempFolder.Path, "default"),
                null,
                "15.2"
            );

            var error = Assert.Throws<ApplicationException>(() =>
                service.RunRabCommand(new[] { "-help" }, tempFolder.Path)
            );

            Assert.That(error.Message, Does.Contain("registry reports version 15.2"));
        }

        [Test]
        public void Prepare_Fails_AndNamesTheOtherFolder_WhenRabUsesAnAndroidSdkElsewhere()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstallSdksCreatesAndroidSdk = false,
            };
            service.InstallSdksOutputLines.Add("Android SDK is already installed at: C:\\sdk");
            Assert.That(
                service.AreRabBuildToolsInstalled(),
                Is.False,
                "setup: the build tools should not be installed yet"
            );

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error.Message,
                Does.StartWith("Bloom could not set up the tools it needs to build Android apps.")
            );
            Assert.That(
                error.Message,
                Does.Contain(
                    $"Reading App Builder used the Android SDK in C:\\sdk instead of installing it in {service.RabAndroidSdkInstallFolder}."
                )
            );
            Assert.That(
                error.Message,
                Does.Not.Contain("rename"),
                "the user cannot be expected to fix this"
            );
            Assert.That(error.Message, Does.Not.Contain("JDK"), "the JDK was installed");
            Assert.That(
                service.Commands,
                Has.Count.EqualTo(1),
                "Prepare should stop after installing the SDKs"
            );
            Assert.That(service.Commands[0], Does.StartWith("-install-sdks-if-needed "));
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Not.Contain("Prepare complete.")
            );
        }

        [Test]
        public void Prepare_Fails_AndNamesTheOtherFolder_WhenRabUsesAJdkElsewhere()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstallSdksCreatesJdk = false,
            };
            const string otherJdk = "C:\\Program Files\\Zulu\\zulu-17";
            service.InstallSdksOutputLines.Add(
                "JDK folder is already installed with version: 17.0.7"
            );
            service.InstallSdksOutputLines.Add("JDK folder: " + otherJdk);

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error.Message,
                Does.Contain(
                    $"Reading App Builder used the JDK in {otherJdk} instead of installing it in {service.RabJdkInstallFolder}."
                )
            );
            Assert.That(
                error.Message,
                Does.Not.Contain("Android SDK"),
                "the Android SDK was installed"
            );
        }

        [Test]
        public void Prepare_Fails_AndNamesBloomsFolders_WhenRabInstallsNeitherToolAndSaysWhereNeitherIs()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstallSdksCreatesJdk = false,
                InstallSdksCreatesAndroidSdk = false,
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error.Message,
                Does.Contain(
                    $"Reading App Builder did not install the JDK in {service.RabJdkInstallFolder}."
                )
            );
            Assert.That(
                error.Message,
                Does.Contain(
                    $"Reading App Builder did not install the Android SDK in {service.RabAndroidSdkInstallFolder}."
                )
            );
            Assert.That(error.Message, Does.Not.Contain("used the"));
        }

        [Test]
        public void Build_Fails_WhenTheAndroidSdkGoesMissingAndRabReportsBloomsOwnFolder()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            );
            service.Prepare();
            Assert.That(
                service.AreRabBuildToolsInstalled(),
                Is.True,
                "setup: Prepare should have installed the build tools"
            );

            // The Android SDK goes missing and RAB's reinstall exits 0 without restoring it, even
            // though it names Bloom's own folder.
            RobustIO.DeleteDirectoryAndContents(service.RabAndroidSdkInstallFolder);
            service.InstallSdksCreatesAndroidSdk = false;
            service.InstallSdksOutputLines.Add(
                "Android SDK is already installed at: " + service.RabAndroidSdkInstallFolder
            );
            var commandCountBeforeBuild = service.Commands.Count;

            var error = Assert.Throws<ApplicationException>(() => service.Build());

            Assert.That(
                error.Message,
                Is.EqualTo(
                    "Bloom could not set up the tools it needs to build Android apps. "
                        + "Please use Help > Report a Problem so that we can help you. "
                        + $"Details: Reading App Builder did not install the Android SDK in {service.RabAndroidSdkInstallFolder}."
                )
            );
            Assert.That(
                service.Commands,
                Has.Count.EqualTo(commandCountBeforeBuild + 1),
                "Build should stop after installing the SDKs"
            );
            Assert.That(service.Commands.Last(), Does.StartWith("-install-sdks-if-needed "));
        }

        private const string kBloomRabInstallDirForTests =
            @"C:\Program Files\SIL\Reading App Builder for Bloom";

        [TestCase(
            "java",
            "Reading App Builder - English Books",
            kBloomRabInstallDirForTests + @"\runtime\bin\java.exe",
            true
        )]
        [TestCase(
            "javaw",
            "Reading App Builder",
            kBloomRabInstallDirForTests + @"\runtime\bin\javaw.exe",
            true
        )]
        [TestCase(
            "java",
            "Reading App Builder - My Standalone Project",
            @"C:\Program Files\SIL\Reading App Builder\runtime\bin\java.exe",
            false
        )]
        [TestCase(
            "msedge",
            "Reading App Builder - Search",
            kBloomRabInstallDirForTests + @"\runtime\bin\java.exe",
            false
        )]
        [TestCase(
            "java",
            "Some other Java app",
            kBloomRabInstallDirForTests + @"\runtime\bin\java.exe",
            false
        )]
        [TestCase("java", "Reading App Builder", null, false)]
        public void IsBloomRabWindow_MatchesOnlyBloomsOwnRabInstall(
            string processName,
            string windowTitle,
            string executablePath,
            bool expected
        )
        {
            Assert.That(
                RabProjectService.IsBloomRabWindow(
                    processName,
                    windowTitle,
                    executablePath,
                    kBloomRabInstallDirForTests
                ),
                Is.EqualTo(expected)
            );
        }

        private static List<RabBookPublishInfo> MakeOneTrackedBook(
            TemporaryFolder tempFolder,
            RabWorkspacePaths paths
        )
        {
            var book = new RabBookPublishInfo
            {
                BookId = "book-1",
                FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                Title = "Book One",
                BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
            };
            Directory.CreateDirectory(book.FolderPath);
            return new List<RabBookPublishInfo> { book };
        }

        [Test]
        public void RunRabCommand_WritesUtf8ArgumentFile_AndInvokesRabWithDashI()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var service = new ArgumentFileCapturingRabProjectService();

            service.RunRabCommand(
                new[]
                {
                    "-new",
                    "-n",
                    "Kasɩm Books",
                    "-fp",
                    @"app.def=C:\Users\Polk\Documents\Bloom\Kasɩm Books\Bloom App Data",
                },
                tempFolder.Path
            );

            Assert.That(service.CapturedFileName, Is.EqualTo("cmd.exe"));
            Assert.That(service.CapturedArguments, Does.Contain(" -i \""));
            Assert.That(Path.IsPathRooted(service.CapturedArgumentFileReference), Is.True);
            Assert.That(
                service.CapturedArgumentFileContents,
                Is.EqualTo(
                    new[]
                    {
                        "\"-new\"",
                        "\"-n\"",
                        "\"Kasɩm Books\"",
                        "\"-fp\"",
                        @"""app.def=C:\Users\Polk\Documents\Bloom\Kasɩm Books\Bloom App Data""",
                    }
                )
            );
            Assert.That(
                service.CapturedArgumentFileBytes.Take(3),
                Is.EqualTo(new byte[] { 0xEF, 0xBB, 0xBF })
            );
            Assert.That(service.ArgumentFileExistsAfterRun, Is.False);
        }

        // A stand-in for rab.bat with the same ending: run a command (in RAB, Java), then GOTO :EOF.
        private static string WriteFakeRabLauncher(string folder, int exitCode)
        {
            var path = Path.Combine(folder, $"rab-exits-{exitCode}.bat");
            RobustFile.WriteAllText(
                path,
                $"@echo off\r\ncmd /c exit {exitCode}\r\nGOTO :EOF\r\n\r\n:EOF\r\n",
                Encoding.ASCII
            );
            return path;
        }

        [Test]
        public void RunRabCommand_WhenRabFails_ThrowsWithItsExitCode()
        {
            // BL-16959: a failing rab.bat run as `cmd /c "rab.bat ..."` made cmd.exe exit 0, so Bloom
            // treated every RAB failure as success.
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var launcher = WriteFakeRabLauncher(tempFolder.Path, 3);
            using (
                var oldLaunch = Process.Start(
                    new ProcessStartInfo("cmd.exe", $"/d /c \"\"{launcher}\" -i x\"")
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                    }
                )
            )
            {
                oldLaunch.WaitForExit();
                Assert.That(
                    oldLaunch.ExitCode,
                    Is.EqualTo(0),
                    "sanity check: the old launch loses the exit code, which is what this test guards against"
                );
            }
            // ^, & and spaces in the argument file's path must survive the launch.
            var argumentFolder = Path.Combine(tempFolder.Path, "A^B & C");
            Directory.CreateDirectory(argumentFolder);
            var service = new RealProcessRabProjectService(launcher, argumentFolder);

            var exception = Assert.Throws<ApplicationException>(() =>
                service.RunRabCommand(new[] { "-build" }, tempFolder.Path)
            );

            Assert.That(exception.Message, Is.EqualTo("cmd.exe exited with code 3."));
        }

        [Test]
        public void RunRabCommand_WhenRabSucceeds_PassesTheArgumentFileAndDoesNotThrow()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            // This launcher records the path it was given, then exits 0 the way rab.bat does.
            var launcher = Path.Combine(tempFolder.Path, "rab-records-args.bat");
            var recordPath = Path.Combine(tempFolder.Path, "received.txt");
            RobustFile.WriteAllText(
                launcher,
                // Delayed expansion (!p!) keeps ^ and & in the path from being parsed as syntax.
                "@echo off\r\nsetlocal EnableDelayedExpansion\r\nset \"p=%~2\"\r\n"
                    + $"> \"{recordPath}\" echo(!p!\r\nGOTO :EOF\r\n\r\n:EOF\r\n",
                Encoding.ASCII
            );
            var argumentFolder = Path.Combine(tempFolder.Path, "A^B & C");
            Directory.CreateDirectory(argumentFolder);
            var service = new RealProcessRabProjectService(launcher, argumentFolder);

            Assert.DoesNotThrow(() => service.RunRabCommand(new[] { "-build" }, tempFolder.Path));

            var received = RobustFile.ReadAllText(recordPath).Trim();
            Assert.That(
                Path.GetDirectoryName(received),
                Is.EqualTo(argumentFolder),
                "rab.bat should receive the argument file's real path"
            );
        }

        [Test]
        public void Build_WhenRabWritesNoNewApk_FailsInsteadOfReportingThePreviousApk()
        {
            // BL-16959: RAB failed ("A required file for this app is missing") but its exit code
            // was lost, so Bloom reported "Build complete" with the APK from an earlier build.
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();
            var previousApk = service.FindLatestApkPath(paths);
            Assert.That(previousApk, Is.Not.Null, "setup: the first build should leave an APK");
            // In real use the previous APK is from an earlier build, minutes old.
            new FileInfo(previousApk).LastWriteTimeUtc = DateTime.UtcNow.AddMinutes(-5);
            var previousWriteTime = RobustFile.GetLastWriteTimeUtc(previousApk);

            service.SkipApkOnNextBuild = true;
            var exception = Assert.Throws<ApplicationException>(() => service.Build());

            Assert.That(exception.Message, Does.Contain("without producing an Android app"));
            Assert.That(exception.Message, Does.Contain("A required file for this app is missing"));
            Assert.That(
                RobustFile.GetLastWriteTimeUtc(previousApk),
                Is.EqualTo(previousWriteTime),
                "the previous build's APK should be left alone"
            );
        }

        [Test]
        public void Build_UsesSafeApkPathWithinCollectionAlias()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var collectionRoot = Path.Combine(tempFolder.Path, "Kasɩm Books");
            Directory.CreateDirectory(collectionRoot);
            var paths = new RabWorkspacePaths(collectionRoot);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(collectionRoot, "Book1"),
                    Title = "Book 1",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book1.bloompub"),
                },
            };
            var service = new TestRabProjectService(paths, "Kasɩm Books", trackedBooks);

            service.Prepare();
            service.Build();

            var buildCommand = service.Commands.Last(command => command.Contains("-build"));
            Assert.That(buildCommand, Does.Contain($"apk.output={paths.SafeApkRoot}"));
            Assert.That(paths.SafeApkRoot.Any(ch => ch > 0x7F), Is.False);

            var status = service.GetStatus();
            Assert.That(status.ApkPath, Is.Not.Null);
            Assert.That(
                status.ApkPath.StartsWith(paths.ApkRoot, StringComparison.OrdinalIgnoreCase),
                Is.True
            );
            Assert.That(RobustFile.Exists(status.ApkPath), Is.True);
            Assert.That(paths.SafeApkRoot, Is.EqualTo(Path.Combine(paths.SafeRabRoot, "apk")));
        }

        [Test]
        public void GetCollectionWorkRoot_UsesCollectionBloomAppDataWhenCollectionPathIsAscii()
        {
            var collectionRoot = @"C:\Collections\Sample";

            Assert.That(
                RabSafePathPolicy.GetCollectionWorkRoot(collectionRoot),
                Is.EqualTo(Path.Combine(collectionRoot, "Bloom App Data", "RabWork"))
            );
        }

        [Test]
        public void GetCollectionWorkRoot_UsesShortPathWhenCollectionPathIsNotAscii()
        {
            var collectionRoot = @"C:\Users\Polk\Documents\Kasɩm Books";

            Assert.That(
                RabSafePathPolicy.GetCollectionWorkRoot(
                    collectionRoot,
                    _ => @"C:\Users\POLK~1\Documents\KASIM~1"
                ),
                Is.EqualTo(@"C:\Users\POLK~1\Documents\KASIM~1\Bloom App Data\RabWork")
            );
        }

        [Test]
        public void GetPaths_UsesBloomAppDataFolderUnderCollectionRoot()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");

            var service = new RealPathRabProjectService(tempFolder);

            var paths = service.ReadPaths();

            Assert.That(paths.RabRoot, Is.EqualTo(Path.Combine(tempFolder.Path, "Bloom App Data")));
            Assert.That(
                paths.SafeWorkRoot,
                Is.EqualTo(Path.Combine(tempFolder.Path, "Bloom App Data", "RabWork"))
            );
            Assert.That(
                paths.SafeApkRoot,
                Is.EqualTo(Path.Combine(tempFolder.Path, "Bloom App Data", "apk"))
            );
            Assert.That(
                paths.KeystoreRoot,
                Is.EqualTo(
                    Path.Combine(
                        Bloom.ProjectContext.GetBloomAppDataFolder(),
                        "ReadingAppBuilder",
                        "keystore"
                    )
                )
            );
        }

        [Test]
        public void GetRabProcessEnvironmentVariables_UsesBloomOwnedAppData_AndClearsGlobalToolchainVars()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            );

            var environmentVariables = service.GetRabProcessEnvironmentVariables();

            Assert.That(environmentVariables["APPDATA"], Is.EqualTo(service.RabAppDataFolder));
            Assert.That(environmentVariables["ANDROID_HOME"], Is.EqualTo(string.Empty));
            Assert.That(environmentVariables["ANDROID_SDK_ROOT"], Is.EqualTo(string.Empty));
            Assert.That(environmentVariables["JAVA_HOME"], Is.EqualTo(string.Empty));
            Assert.That(environmentVariables["JDK_HOME"], Is.EqualTo(string.Empty));
            // Daemon disabled so no background JVM lingers and locks the collection folder after a build.
            Assert.That(
                environmentVariables["GRADLE_OPTS"],
                Does.Contain("-Dorg.gradle.daemon=false")
            );
        }

        [Test]
        public void ResolveAdbPath_FindsBloomManagedAndroidSdkRoot()
        {
            var localAppData = @"C:\Users\tester\AppData\Local";
            var adbPath = Path.Combine(
                localAppData,
                "SIL",
                "Bloom",
                "ReadingAppBuilder",
                "android-sdk",
                "platform-tools",
                "adb.exe"
            );

            var environmentVariables = new Dictionary<string, string>(
                StringComparer.OrdinalIgnoreCase
            )
            {
                { "LOCALAPPDATA", localAppData },
            };

            Assert.That(
                RabProjectService.ResolveAdbPath(
                    environmentVariables,
                    candidate =>
                        string.Equals(candidate, adbPath, StringComparison.OrdinalIgnoreCase)
                ),
                Is.EqualTo(adbPath)
            );
        }

        [Test]
        public void ResolveAdbPath_IgnoresNonBloomSdkCandidates()
        {
            var environmentVariables = new Dictionary<string, string>(
                StringComparer.OrdinalIgnoreCase
            )
            {
                { "ANDROID_SDK_ROOT", @"C:\sdk" },
                { "ANDROID_HOME", @"C:\android-sdk" },
                { "PATH", @"C:\sdk\platform-tools" },
            };

            Assert.That(
                RabProjectService.ResolveAdbPath(environmentVariables, candidate => true),
                Is.Null
            );
        }

        [Test]
        public void ResolveAdbPath_DoesNotFallBackToBareExecutableName()
        {
            var environmentVariables = new Dictionary<string, string>(
                StringComparer.OrdinalIgnoreCase
            )
            {
                { "PATH", string.Empty },
            };

            Assert.That(
                RabProjectService.ResolveAdbPath(environmentVariables, candidate => false),
                Is.Null
            );
        }

        [Test]
        public void ParseConnectedDeviceSerials_IgnoresWindowsSubsystemForAndroid()
        {
            var output = string.Join(
                Environment.NewLine,
                new[]
                {
                    "List of devices attached",
                    "38300DLJH007PN         device product:shiba model:Pixel_8 device:shiba transport_id:4",
                    "127.0.0.1:58526        device product:windows_x86_64 model:Subsystem_for_Android_TM_ device:windows_x86_64 transport_id:3",
                }
            );

            Assert.That(
                RabProjectService.ParseConnectedDeviceSerials(output),
                Is.EqualTo(new[] { "38300DLJH007PN" })
            );
        }

        [Test]
        public void ParseConnectedDeviceSerials_IgnoresWindowsSubsystemForAndroidWhenItIsAlone()
        {
            var output = string.Join(
                Environment.NewLine,
                new[]
                {
                    "List of devices attached",
                    "127.0.0.1:58526        device product:windows_x86_64 model:Subsystem_for_Android_TM_ device:windows_x86_64 transport_id:3",
                }
            );

            Assert.That(RabProjectService.ParseConnectedDeviceSerials(output), Is.Empty);
        }

        [Test]
        public void ParseConnectedDeviceSerials_KeepsMultiplePhysicalDevices()
        {
            var output = string.Join(
                Environment.NewLine,
                new[]
                {
                    "List of devices attached",
                    "38300DLJH007PN         device product:shiba model:Pixel_8 device:shiba transport_id:4",
                    "FA8AX1A00000           device product:husky model:Pixel_8_Pro device:husky transport_id:5",
                    "127.0.0.1:58526        device product:windows_x86_64 model:Subsystem_for_Android_TM_ device:windows_x86_64 transport_id:3",
                }
            );

            Assert.That(
                RabProjectService.ParseConnectedDeviceSerials(output),
                Is.EqualTo(new[] { "38300DLJH007PN", "FA8AX1A00000" })
            );
        }

        [Test]
        public void ParseConnectedDeviceDisplayNames_UsesFriendlyModelNames()
        {
            var output = string.Join(
                Environment.NewLine,
                new[]
                {
                    "List of devices attached",
                    "38300DLJH007PN         device product:shiba model:Pixel_8 device:shiba transport_id:4",
                }
            );

            Assert.That(
                RabProjectService.ParseConnectedDeviceDisplayNames(output),
                Is.EqualTo(new[] { "Pixel 8" })
            );
        }

        [Test]
        public void BuildLaunchAppArguments_TargetsLauncherCategory()
        {
            Assert.That(
                RabProjectService.BuildLaunchAppArguments(
                    "38300DLJH007PN",
                    "org.sil.bloom.sample.app"
                ),
                Is.EqualTo(
                    "-s \"38300DLJH007PN\" shell monkey -p \"org.sil.bloom.sample.app\" -c android.intent.category.LAUNCHER 1"
                )
            );
        }

        [Test]
        public void Install_UninstallsAndRetriesWhenExistingPackageHasDifferentSignature()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();
            service.InstallApkResults.Enqueue(
                (
                    1,
                    "adb.exe: failed to install sample.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package org.sil.en.stories signatures do not match newer version; ignoring!]"
                )
            );
            service.InstallApkResults.Enqueue((0, "Performing Streamed Install"));

            var builtPackageName = RabAppProject.Load(service.GetStatus().AppDefPath).PackageName;

            service.Install();

            Assert.That(service.UninstallCommands.Count, Is.EqualTo(1));
            Assert.That(
                service.UninstallCommands[0],
                Does.Contain($"uninstall \"{builtPackageName}\"")
            );
            Assert.That(service.InstallCommandCount, Is.EqualTo(2));
            Assert.That(
                service.RunProcessCommands,
                Has.Some.Contains(
                    $"shell monkey -p \"{builtPackageName}\" -c android.intent.category.LAUNCHER 1"
                )
            );
            Assert.That(service.Progress.Warnings, Has.Some.Contains("Removing it and retrying"));
        }

        [Test]
        public void Install_DoesNotUninstallWhenInstallFailsForAnotherReason()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();
            service.InstallApkResults.Enqueue(
                (
                    1,
                    "adb.exe: failed to install sample.apk: Failure [INSTALL_FAILED_VERSION_DOWNGRADE]"
                )
            );

            var error = Assert.Throws<ApplicationException>(() => service.Install());

            Assert.That(error.Message, Is.EqualTo("adb.exe exited with code 1."));
            Assert.That(service.UninstallCommands, Is.Empty);
            Assert.That(service.InstallCommandCount, Is.EqualTo(1));
        }

        [Test]
        public void Install_WhenCancelledBeforeRetry_DoesNotUninstallExistingApp()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            // The first install attempt reports the differently-signed-package failure that would
            // normally trigger the uninstall-and-retry recovery.
            service.InstallApkResults.Enqueue(
                (
                    1,
                    "adb.exe: failed to install sample.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package org.sil.en.stories signatures do not match newer version; ignoring!]"
                )
            );

            // The user cancels while that first attempt is running.
            Assert.That(service.TryBeginAction("install"), Is.True);
            service.RequestCancellation();

            Assert.Throws<OperationCanceledException>(() => service.Install());

            // We bailed before the destructive uninstall, so the phone's existing app is left
            // untouched and no second install was attempted.
            Assert.That(service.UninstallCommands, Is.Empty);
            Assert.That(service.InstallCommandCount, Is.EqualTo(1));

            service.ClearAction();
        }

        [Test]
        public void Install_WhenCancelledDuringReplace_StillReinstallsBeforeHonoringCancel()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            service.InstallApkResults.Enqueue(
                (
                    1,
                    "adb.exe: failed to install sample.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package org.sil.en.stories signatures do not match newer version; ignoring!]"
                )
            );
            service.InstallApkResults.Enqueue((0, "Performing Streamed Install"));

            Assert.That(service.TryBeginAction("install"), Is.True);
            // Simulate the user cancelling at the moment the old app has just been uninstalled.
            service.DuringUninstall = () => service.RequestCancellation();

            Assert.Throws<OperationCanceledException>(() => service.Install());

            // Even though the cancel landed mid-recovery, we finished the reinstall (one uninstall
            // followed by a second install) before honoring the cancellation, so the phone is never
            // left with no app.
            Assert.That(service.UninstallCommands.Count, Is.EqualTo(1));
            Assert.That(service.InstallCommandCount, Is.EqualTo(2));

            service.ClearAction();
        }

        [Test]
        public void Build_WhenBuildFails_DeletesIntermediateApkButKeepsPreviousGoodApk()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            // Sanity check: a successful build produced a signed app in SafeApkRoot and left no
            // stray .apk under the build folder.
            var goodApk = service.FindLatestApkPath(paths);
            Assert.That(goodApk, Is.Not.Null, "setup: the first build should produce an APK");
            Assert.That(
                Path.GetDirectoryName(goodApk),
                Is.EqualTo(paths.SafeApkRoot),
                "setup: the finished APK should live in SafeApkRoot"
            );
            Assert.That(
                Directory.GetFiles(paths.BuildRoot, "*.apk", SearchOption.AllDirectories),
                Is.Empty,
                "setup: a successful build should not leave an APK under BuildRoot"
            );

            // A rebuild that fails after Gradle wrote an unsigned intermediate under BuildRoot.
            service.FailNextBuild = true;
            Assert.Throws<ApplicationException>(() => service.Build());

            // The intermediate under BuildRoot is deleted so it can't later be mistaken for a
            // finished app by FindLatestApkPath...
            Assert.That(
                Directory.GetFiles(paths.BuildRoot, "*.apk", SearchOption.AllDirectories),
                Is.Empty,
                "a failed build should delete intermediate APKs under BuildRoot"
            );
            // ...while the previously-built good APK in SafeApkRoot is left intact.
            Assert.That(
                File.Exists(goodApk),
                Is.True,
                "a failed rebuild should keep the previous good APK"
            );
            Assert.That(service.FindLatestApkPath(paths), Is.EqualTo(goodApk));
        }

        [Test]
        public void Build_WhenKilledWhileWritingDeliverableApk_DeletesTruncatedApkButKeepsUntouchedApk()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            var deliverableApk = service.FindLatestApkPath(paths);
            Assert.That(
                deliverableApk,
                Is.Not.Null,
                "setup: the first build should produce an APK"
            );
            Assert.That(
                Path.GetDirectoryName(deliverableApk),
                Is.EqualTo(paths.SafeApkRoot),
                "setup: the finished APK should live in SafeApkRoot"
            );

            // An APK from an older build that this rebuild never touches; it must survive cleanup.
            var untouchedApk = Path.Combine(paths.SafeApkRoot, "older-build.apk");
            RobustFile.WriteAllText(untouchedApk, "older-good-apk");

            // Sanity check the starting state so a falsely-passing test can't hide a real regression.
            Assert.That(
                File.Exists(deliverableApk),
                Is.True,
                "setup: the deliverable APK should exist before the failed rebuild"
            );
            Assert.That(
                File.Exists(untouchedApk),
                Is.True,
                "setup: the older APK should exist before the failed rebuild"
            );

            // A rebuild killed while RAB was writing the finished APK, leaving a truncated file at the
            // deliverable name.
            service.FailNextBuild = true;
            service.TruncateSafeApkOnFailedBuild = true;
            Assert.Throws<ApplicationException>(() => service.Build());

            // The truncated deliverable this attempt rewrote is deleted, so GetStatus/Install (which
            // scan the directory) cannot mistake it for a finished app...
            Assert.That(
                File.Exists(deliverableApk),
                Is.False,
                "a build killed mid-write should delete the truncated deliverable APK it left behind"
            );
            // ...while an APK this attempt never wrote to is preserved.
            Assert.That(
                File.Exists(untouchedApk),
                Is.True,
                "cleanup should keep an APK the failed build never touched"
            );
            // And the only APK still offered as a finished app is the untouched one, never the
            // truncated deliverable.
            Assert.That(service.FindLatestApkPath(paths), Is.EqualTo(untouchedApk));
        }

        [Test]
        public void Build_WhenAbnormalAfterApkFinished_KeepsTheCompletedApk()
        {
            // Guards the late-cancel case (Devin): RunProcess throws OperationCanceledException after
            // WaitForExit whenever a cancel was requested, even when RAB already exited cleanly having
            // written a complete, signed APK. The interrupted-build cleanup must keep that finished app,
            // not delete it (deleting it would also lose the previous app it replaced in place).
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            var deliverableApk = service.FindLatestApkPath(paths);
            Assert.That(
                deliverableApk,
                Is.Not.Null,
                "setup: the first build should produce an APK"
            );

            // A rebuild that wrote a complete, valid new APK and only then ended abnormally.
            service.FailNextBuild = true;
            service.CompleteSafeApkBeforeFailure = true;
            Assert.Throws<ApplicationException>(() => service.Build());

            // The completed APK this attempt wrote is kept (it is a usable app), so "Try on phone"
            // still has something to install rather than the user being left with nothing.
            Assert.That(
                File.Exists(deliverableApk),
                Is.True,
                "cleanup must keep a complete APK that finished writing before the abnormal exit"
            );
            // Sanity check it really is a complete, readable APK and is still what would be installed.
            using (var archive = ZipFile.OpenRead(deliverableApk))
                Assert.That(
                    archive.Entries.Count,
                    Is.GreaterThan(0),
                    "setup: the kept APK should be a complete, readable archive"
                );
            Assert.That(service.FindLatestApkPath(paths), Is.EqualTo(deliverableApk));
        }

        [Test]
        public void Build_WhenAbnormalAfterApkFinished_RecordsItSoBuildIsNotStillNeeded()
        {
            // Item 2 (Devin): a late cancel/failure unwinds out of Build() before the tail that saves
            // the build signature, so a freshly-built (and kept) APK would otherwise leave GetStatus
            // still reporting that a build is needed. The abnormal path now records a complete APK it
            // produced, so status stays consistent with the app that actually exists.
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            // Sanity check: with nothing built yet, a build is needed.
            Assert.That(
                service.GetStatus().BuildNeeded,
                Is.True,
                "setup: a build should be needed before anything is built"
            );

            // A first build that wrote a complete APK and only then ended abnormally (late cancel).
            service.FailNextBuild = true;
            service.CompleteSafeApkBeforeFailure = true;
            Assert.Throws<ApplicationException>(() => service.Build());

            Assert.That(
                service.FindLatestApkPath(paths),
                Is.Not.Null,
                "the finished APK should have been kept"
            );
            Assert.That(
                service.GetStatus().BuildNeeded,
                Is.False,
                "a build that produced a complete APK before ending abnormally should be recorded, so Build is not still shown as needed"
            );
        }

        [Test]
        public void FindLatestApkPath_ReturnsDeliverable_IgnoringApksUnderBuildRoot()
        {
            // Item 1 (Devin): FindLatestApkPath must look only at the deliverable roots, never
            // BuildRoot, so an unsigned Gradle intermediate is never returned as "the app" (and the
            // BuildRoot cleanup cannot appear to delete a deliverable).
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            );

            Directory.CreateDirectory(paths.SafeApkRoot);
            var deliverable = Path.Combine(paths.SafeApkRoot, "sample-app.apk");
            RobustFile.WriteAllText(deliverable, "signed-deliverable");

            // A Gradle intermediate under BuildRoot, written afterwards so it is at least as new as
            // the deliverable — the old search-all-roots behavior could have returned it.
            var intermediate = Path.Combine(
                paths.BuildRoot,
                "app",
                "build",
                "outputs",
                "apk",
                "release",
                "app-release-unsigned.apk"
            );
            Directory.CreateDirectory(Path.GetDirectoryName(intermediate));
            RobustFile.WriteAllText(intermediate, "unsigned-intermediate");

            // Sanity check the setup: both files exist before we assert which one is chosen.
            Assert.That(RobustFile.Exists(deliverable), Is.True, "setup: deliverable should exist");
            Assert.That(
                RobustFile.Exists(intermediate),
                Is.True,
                "setup: intermediate should exist"
            );

            Assert.That(
                service.FindLatestApkPath(paths),
                Is.EqualTo(deliverable),
                "FindLatestApkPath should return the SafeApkRoot deliverable, never a BuildRoot intermediate"
            );
        }

        [Test]
        public void Build_WhenFailedWithAnOlderApkInApkRoot_DoesNotRecordItAsFreshlyBuilt()
        {
            // Devin: the pre-build snapshot must span the same roots FindLatestApkPath searches
            // (ApkRoot + SafeApkRoot). Otherwise a pre-existing APK in ApkRoot is not in the snapshot,
            // so a cancelled/failed build treats it as "written this build" and records it as current
            // — telling the user the app is up to date and offering a stale build.
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            // A complete but stale APK, predating this build, living in ApkRoot (not SafeApkRoot).
            Directory.CreateDirectory(paths.ApkRoot);
            var staleApk = Path.Combine(paths.ApkRoot, "old-app.apk");
            using (var archive = ZipFile.Open(staleApk, ZipArchiveMode.Create))
                archive.CreateEntry("AndroidManifest.xml");

            Assert.That(
                service.GetStatus().BuildNeeded,
                Is.True,
                "setup: with no signature recorded yet, a build should be needed"
            );

            // A build that fails without producing a new complete APK for this attempt.
            service.FailNextBuild = true;
            Assert.Throws<ApplicationException>(() => service.Build());

            Assert.That(
                RobustFile.Exists(staleApk),
                Is.True,
                "the untouched stale APK should not be deleted"
            );
            Assert.That(
                service.GetStatus().BuildNeeded,
                Is.True,
                "a failed build must not record a pre-existing ApkRoot APK as freshly built"
            );
        }

        [Test]
        public void SaveDownloadStreamAtomically_WhenCancelledMidDownload_LeavesNoInstallerFile()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            );
            var installerPath = Path.Combine(tempFolder.Path, "Rab-Setup.exe");

            // Simulate a download that writes some bytes and is then cancelled partway through.
            service.CopyDownloadStreamOverride = fileStream =>
            {
                var partialBytes = Encoding.UTF8.GetBytes("partial installer bytes");
                fileStream.Write(partialBytes, 0, partialBytes.Length);
                throw new OperationCanceledException();
            };

            using var responseStream = new MemoryStream();
            Assert.Throws<OperationCanceledException>(() =>
                service.SaveDownloadStreamAtomically(
                    installerPath,
                    responseStream,
                    -1,
                    (transferred, total) => { },
                    CancellationToken.None
                )
            );

            // Neither the real installer name nor the temp file is left behind, so a later
            // FindRabSetupInstallerPath cannot pick up (and try to run) a truncated installer.
            Assert.That(
                File.Exists(installerPath),
                Is.False,
                "a cancelled download must not leave a file at the installer name"
            );
            Assert.That(
                File.Exists(installerPath + ".part"),
                Is.False,
                "the temporary download file should be cleaned up on cancellation"
            );
        }

        [Test]
        public void SaveDownloadStreamAtomically_WhenDownloadCompletes_ReplacesAnyOlderInstaller()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            );
            var installerPath = Path.Combine(tempFolder.Path, "Rab-Setup.exe");
            // A stale installer from a previous run is present; a completed download must replace it
            // (RobustFile.Move would otherwise fail because it does not overwrite).
            RobustFile.WriteAllText(installerPath, "old installer");

            service.CopyDownloadStreamOverride = fileStream =>
            {
                // Starts with "MZ" so it passes the check that a download is a Windows program.
                var bytes = Encoding.UTF8.GetBytes("MZ complete installer");
                fileStream.Write(bytes, 0, bytes.Length);
            };

            using var responseStream = new MemoryStream();
            service.SaveDownloadStreamAtomically(
                installerPath,
                responseStream,
                -1,
                (transferred, total) => { },
                CancellationToken.None
            );

            Assert.That(File.Exists(installerPath), Is.True);
            Assert.That(File.ReadAllText(installerPath), Is.EqualTo("MZ complete installer"));
            Assert.That(
                File.Exists(installerPath + ".part"),
                Is.False,
                "the temporary download file should be removed after a successful download"
            );
        }

        [Test]
        public void SetupAndBuild_CreatesTrackedProjectState_AndValidApk()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            Assert.That(service.GetStatus().ProjectExists, Is.False);
            Assert.That(service.GetStatus().ApkExists, Is.False);

            service.Prepare();
            Assert.That(service.GetStatus().BuildNeeded, Is.True);
            service.Build();

            var status = service.GetStatus();
            Assert.That(status.RabInstalled, Is.True);
            Assert.That(status.ProjectExists, Is.True);
            Assert.That(status.ApkExists, Is.True);
            Assert.That(status.BuildNeeded, Is.False);
            Assert.That(status.ApkSizeBytes, Is.EqualTo(new FileInfo(status.ApkPath).Length));
            Assert.That(status.TrackedBookTitles, Is.EqualTo(new[] { "Book One" }));
            Assert.That(status.AppDefPath, Is.Not.Null);
            Assert.That(RobustFile.Exists(status.AppDefPath), Is.True);
            Assert.That(status.ApkPath, Is.Not.Null);
            Assert.That(RobustFile.Exists(status.ApkPath), Is.True);

            var prepareState = JsonConvert.DeserializeObject<RabPrepareState>(
                RobustFile.ReadAllText(paths.PrepareStatePath)
            );
            Assert.That(prepareState, Is.Not.Null);
            Assert.That(prepareState.AppDefPath, Is.EqualTo(status.AppDefPath));
            Assert.That(
                prepareState.Books.Select(book => book.Title),
                Is.EqualTo(new[] { "Book One" })
            );

            var project = RabAppProject.Load(status.AppDefPath);
            Assert.That(project.AppName, Is.EqualTo("Sample App"));
            Assert.That(project.BookTitles, Is.EqualTo(new[] { "Book One" }));

            using (var archive = ZipFile.OpenRead(status.ApkPath))
            {
                Assert.That(
                    archive.Entries.Any(entry => entry.FullName == "AndroidManifest.xml"),
                    Is.True
                );
                Assert.That(
                    archive.Entries.Any(entry => entry.FullName == "assets/book-1.bloompub"),
                    Is.True
                );
            }

            Assert.That(service.Commands, Has.Count.EqualTo(5));
            Assert.That(service.Commands[0], Does.StartWith("-install-sdks-if-needed "));
            Assert.That(
                service.Commands[0],
                Contains.Substring("-jdk-install-folder ").Using(StringComparison.Ordinal)
            );
            Assert.That(
                service.Commands[0],
                Contains.Substring(service.RabJdkInstallFolder).Using(StringComparison.Ordinal)
            );
            Assert.That(
                service.Commands[0],
                Contains.Substring("-android-sdk-install-folder ").Using(StringComparison.Ordinal)
            );
            Assert.That(
                service.Commands[0],
                Contains
                    .Substring(service.RabAndroidSdkInstallFolder)
                    .Using(StringComparison.Ordinal)
            );
            Assert.That(service.Commands[1], Does.StartWith("-new "));
            Assert.That(
                service.Commands[1],
                Contains.Substring("-b ").Using(StringComparison.Ordinal)
            );
            Assert.That(service.Commands[2], Does.StartWith("-install-sdks-if-needed "));
            Assert.That(
                service.Commands[2],
                Contains.Substring("-jdk-install-folder ").Using(StringComparison.Ordinal)
            );
            Assert.That(
                service.Commands[2],
                Contains.Substring(service.RabJdkInstallFolder).Using(StringComparison.Ordinal)
            );
            Assert.That(
                service.Commands[2],
                Contains.Substring("-android-sdk-install-folder ").Using(StringComparison.Ordinal)
            );
            Assert.That(
                service.Commands[2],
                Contains
                    .Substring(service.RabAndroidSdkInstallFolder)
                    .Using(StringComparison.Ordinal)
            );
            Assert.That(service.Commands[3], Does.StartWith("-load "));
            Assert.That(
                service.Commands[3],
                Contains.Substring("-b ").Using(StringComparison.Ordinal)
            );
            Assert.That(Regex.IsMatch(service.Commands[3], @"(^|\s)-build(\s|$)"), Is.False);
            Assert.That(service.Commands[4], Does.StartWith("-load "));
            Assert.That(
                service.Commands[4],
                Is.Not.Matches(Contains.Substring("-b ").Using(StringComparison.Ordinal))
            );
            Assert.That(Regex.IsMatch(service.Commands[4], @"(^|\s)-build(\s|$)"), Is.True);
            Assert.That(service.Progress.Stages, Does.Contain("preparing-workspace"));
            Assert.That(service.Progress.Stages, Does.Contain("installing-build-tools"));
            Assert.That(service.Progress.Stages, Does.Contain("exporting-bloompubs"));
            Assert.That(service.Progress.Stages, Does.Contain("creating-project"));
            Assert.That(service.Progress.Stages, Does.Contain("building-android-app"));
            Assert.That(service.Progress.Stages.Last(), Is.EqualTo("complete"));
            Assert.That(service.Progress.Percents.First(), Is.EqualTo(0));
            Assert.That(service.Progress.Percents, Does.Contain(5));
            Assert.That(service.Progress.Percents.Last(), Is.EqualTo(100));
        }

        [Test]
        public void Build_UsesRabBuildOutputToAdvanceProgress_AndTimestampLogLines()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();

            // RabPublishApi claims the "build" action slot before running Build; mirror that
            // here so RAB build output is recognized as build progress (TryAdvanceBuildProgressFromOutput
            // only advances while the active action is "build").
            Assert.That(service.TryBeginAction("build"), Is.True);
            try
            {
                service.Build();
            }
            finally
            {
                service.ClearAction();
            }

            Assert.That(service.Progress.Percents, Does.Contain(70));
            Assert.That(service.Progress.Percents, Does.Contain(97));
            Assert.That(
                service.Progress.Messages.Any(message =>
                    message.Item1.Contains("Progress: building-android-app (85%)")
                ),
                Is.True
            );
            Assert.That(
                service.Progress.Messages.Any(message =>
                    Regex.IsMatch(
                        message.Item1,
                        @"^\[\d{2}:\d{2}:\d{2}\.\d{3}\] \*\*\* Compiling Android APK \*\*\*$"
                    )
                ),
                Is.True
            );
            Assert.That(
                service.Progress.Messages.Any(message =>
                    message.Item1.Contains("BUILD SUCCESSFUL")
                ),
                Is.True
            );
        }

        [Test]
        public void GetBuildProgressPercentFromOutput_DoesNotTreatPackageReleaseResourcesAsPackageRelease()
        {
            Assert.That(
                RabProjectService.GetBuildProgressPercentFromOutput(
                    "> Task :packageReleaseResources"
                ),
                Is.Null
            );
            Assert.That(
                RabProjectService.GetBuildProgressPercentFromOutput(
                    "> Task :compileReleaseArtProfile"
                ),
                Is.EqualTo(94)
            );
            Assert.That(
                RabProjectService.GetBuildProgressPercentFromOutput("> Task :packageRelease"),
                Is.EqualTo(95)
            );
        }

        [Test]
        public void GetBloomPubRoot_AsciiCacheFolder_UsesItAsIs()
        {
            var cacheFolder = Path.Combine(Path.GetTempPath(), "SIL", "Bloom", "plain-1234");
            Assert.That(
                RabWorkspacePaths.GetBloomPubRoot(
                    cacheFolder,
                    @"C:\Safe\Bloom App Data\RabWork",
                    _ => throw new AssertionException("should not need a short path")
                ),
                Is.EqualTo(cacheFolder)
            );
        }

        [Test]
        public void GetBloomPubRoot_NonAsciiCacheFolderWithShortAlias_UsesTheAlias()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var cacheFolder = Path.Combine(tempFolder.Path, "Usuário", "bloompub-cache");
            Assert.That(
                RabWorkspacePaths.GetBloomPubRoot(
                    cacheFolder,
                    @"C:\Safe\Bloom App Data\RabWork",
                    _ => @"C:\USUARI~1\BLOOMP~1"
                ),
                Is.EqualTo(@"C:\USUARI~1\BLOOMP~1")
            );
            Assert.That(Directory.Exists(cacheFolder), Is.True, "the folder is made first");
        }

        [Test]
        public void GetBloomPubRoot_NonAsciiCacheFolderWithoutShortAlias_FallsBackToSafeWorkRoot()
        {
            // Reading App Builder can't read non-ASCII paths, and short names can be turned off
            // (Devin, PR 8531).
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var cacheFolder = Path.Combine(tempFolder.Path, "Usuário", "bloompub-cache");
            Assert.That(
                RabWorkspacePaths.GetBloomPubRoot(
                    cacheFolder,
                    @"C:\Safe\Bloom App Data\RabWork",
                    _ => null
                ),
                Is.EqualTo(@"C:\Safe\Bloom App Data\RabWork\bloompubs")
            );
        }

        [Test]
        public void ResolveBloomPubPath_RewritesStaleDirectoryToCurrentBloomPubRoot()
        {
            var currentBloomPubRoot =
                @"C:\Users\tester\Documents\Collection Renamed\Bloom App Data\bloompubs";
            var staleBloomPubPath =
                @"C:\Users\tester\Documents\Collection Old\Bloom App Data\bloompubs\Book One.bloompub";

            var resolvedPath = RabProjectService.ResolveBloomPubPath(
                currentBloomPubRoot,
                "fallback.bloompub",
                staleBloomPubPath
            );

            Assert.That(
                resolvedPath,
                Is.EqualTo(Path.Combine(currentBloomPubRoot, "Book One.bloompub"))
            );
        }

        [Test]
        public void ResolveBloomPubPath_KeepsExistingPathWhenAlreadyInCurrentRoot()
        {
            var currentBloomPubRoot =
                @"C:\Users\tester\Documents\Collection\Bloom App Data\bloompubs";
            var existingPath = Path.Combine(currentBloomPubRoot, "Book One.bloompub");

            var resolvedPath = RabProjectService.ResolveBloomPubPath(
                currentBloomPubRoot,
                "fallback.bloompub",
                existingPath
            );

            Assert.That(resolvedPath, Is.EqualTo(existingPath));
        }

        [Test]
        public void GetStatus_ReportsBuildToolsIncomplete_WhenJdkTimezoneDatabaseIsMissing()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            );

            Directory.CreateDirectory(
                Path.Combine(
                    service.RabJdkInstallFolder,
                    "zulu17.42.19-ca-jdk17.0.7-win_x64",
                    "bin"
                )
            );
            RobustFile.WriteAllText(
                Path.Combine(
                    service.RabJdkInstallFolder,
                    "zulu17.42.19-ca-jdk17.0.7-win_x64",
                    "bin",
                    "java.exe"
                ),
                "java"
            );

            var adbPath = Path.Combine(
                service.RabAndroidSdkInstallFolder,
                "platform-tools",
                "adb.exe"
            );
            Directory.CreateDirectory(Path.GetDirectoryName(adbPath));
            RobustFile.WriteAllText(adbPath, "adb");

            var status = service.GetStatus();

            AssertPrepareStep(status, "build-tools-installed", false);
        }

        [Test]
        public void GetStatus_IncludesUserDownloadsDirectory()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                UserDownloadsDirectoryToReturn = @"C:\Users\tester\Downloads",
            };

            var status = service.GetStatus();

            Assert.That(
                status.UserDownloadsDirectory,
                Is.EqualTo(service.UserDownloadsDirectoryToReturn)
            );
        }

        [Test]
        public void Prepare_DeletesBrokenJdkInstallBeforeInstallingBuildTools()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            );

            Directory.CreateDirectory(
                Path.Combine(
                    service.RabJdkInstallFolder,
                    "zulu17.42.19-ca-jdk17.0.7-win_x64",
                    "bin"
                )
            );
            RobustFile.WriteAllText(
                Path.Combine(
                    service.RabJdkInstallFolder,
                    "zulu17.42.19-ca-jdk17.0.7-win_x64",
                    "bin",
                    "java.exe"
                ),
                "java"
            );

            service.Prepare();

            Assert.That(service.JavaExistsBeforeInstallSdksCommand, Is.False);
            Assert.That(service.TzdbExistsBeforeInstallSdksCommand, Is.False);
        }

        [Test]
        public void Build_RemovesGeneratedBookDataBeforeReloadingProject()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Flower",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "flower.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            var appDefPath = service.GetStatus().AppDefPath;
            var booksRoot = Path.Combine(
                Path.GetDirectoryName(appDefPath),
                Path.GetFileNameWithoutExtension(appDefPath) + "_data",
                "books"
            );
            var staleBookPath = Path.Combine(booksRoot, "C01", "B001", "bloom", "meta.json");
            Directory.CreateDirectory(Path.GetDirectoryName(staleBookPath));
            RobustFile.WriteAllText(staleBookPath, "{\"title\":\"butterfly\"}");

            service.Build();

            Assert.That(RobustFile.Exists(staleBookPath), Is.True);
            Assert.That(RobustFile.ReadAllText(staleBookPath), Does.Contain("Flower"));
            Assert.That(RobustFile.ReadAllText(staleBookPath), Does.Not.Contain("butterfly"));
            Assert.That(Directory.Exists(booksRoot), Is.True);
        }

        [Test]
        public void Build_RefreshesProjectFontsFromExportedBloomPubs()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Flower",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "Flower.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.FontsCssByFolderPath[trackedBooks[0].FolderPath] =
                "@font-face {font-family:'ABeeZee'; font-weight:normal; font-style:normal; src:url('ABeeZee-Regular.woff2') format('woff2');}";

            service.Prepare();
            service.Build();

            var document = XDocument.Load(service.GetStatus().AppDefPath);
            var fonts = document.Root.Element("fonts")?.Elements("font").ToList();

            Assert.That(fonts, Is.Not.Null);
            Assert.That(fonts, Has.Count.EqualTo(1));
            Assert.That(fonts[0].Element("display-name")?.Value, Is.EqualTo("ABeeZee"));
            Assert.That(fonts[0].Element("filename")?.Value, Is.EqualTo("ABeeZee-Regular.woff2"));
            Assert.That(
                fonts[0].Element("filename")?.Attribute("format")?.Value,
                Is.EqualTo("woff2")
            );
        }

        [Test]
        public void Build_CopiesEmbeddedFontFilesIntoProjectFontsFolder()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Flower",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "Flower.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.FontsCssByFolderPath[trackedBooks[0].FolderPath] = kCharisRegularAndBoldCss;

            service.Prepare();
            var appDefPath = service.GetStatus().AppDefPath;
            var fontsFolder = Path.Combine(
                Path.GetDirectoryName(appDefPath),
                Path.GetFileNameWithoutExtension(appDefPath) + "_data",
                "fonts"
            );
            // Simulate a font that the project did not have when it was created.
            Directory.Delete(fontsFolder, true);

            service.Build();

            var fontFileNames = XDocument
                .Load(appDefPath)
                .Root.Element("fonts")
                .Elements("font")
                .Select(font => font.Element("filename").Value)
                .ToList();
            Assert.That(
                fontFileNames,
                Is.EquivalentTo(new[] { "CharisSIL-Regular.ttf", "CharisSIL-Bold.ttf" })
            );
            foreach (var fileName in fontFileNames)
                Assert.That(
                    RobustFile.Exists(Path.Combine(fontsFolder, fileName)),
                    Is.True,
                    $"RAB needs {fileName} in the project's fonts folder to build"
                );
        }

        [Test]
        public void Build_RemovesStaleBloomPubExportsForUntrackedBooks()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Flower",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "Flower.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);
            Directory.CreateDirectory(paths.BloomPubRoot);
            var staleBloomPubPath = Path.Combine(paths.BloomPubRoot, "butterfly.bloompub");
            RobustFile.WriteAllText(staleBloomPubPath, "BloomPUB for Butterfly");

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            Assert.That(RobustFile.Exists(staleBloomPubPath), Is.False);
            Assert.That(RobustFile.Exists(trackedBooks[0].BloomPubPath), Is.True);
            Assert.That(
                Directory.GetFiles(paths.BloomPubRoot, "*.bloompub"),
                Has.Length.EqualTo(1)
            );
        }

        [Test]
        public void Build_ReusesExistingBloomPubsWithinCurrentScreenSession()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Flower",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "Flower.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();
            var writesAfterPrepare = service.BloomPubWriteCount;

            service.Build();
            var writesAfterFirstBuild = service.BloomPubWriteCount;

            service.Build();

            Assert.That(service.BloomPubWriteCount, Is.EqualTo(writesAfterFirstBuild));
            Assert.That(writesAfterFirstBuild, Is.EqualTo(writesAfterPrepare));
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Reusing existing BloomPUB for Flower...")
            );
        }

        [Test]
        public void Build_ReusedBloomPubRefreshesTrackedThumbnailFileName()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Flower",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "Flower.bloompub"),
                    ThumbnailFileName = "thumbnail.png",
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();

            RewriteBloomPubThumbnail(trackedBooks[0].BloomPubPath, "thumbnail.jpg");
            Assert.That(trackedBooks[0].ThumbnailFileName, Is.EqualTo("thumbnail.png"));

            service.Build();

            var prepareState = JsonConvert.DeserializeObject<RabPrepareState>(
                RobustFile.ReadAllText(paths.PrepareStatePath)
            );
            Assert.That(prepareState?.Books?[0].ThumbnailFileName, Is.EqualTo("thumbnail.jpg"));

            var contentsPath = Path.Combine(
                Path.GetDirectoryName(prepareState.AppDefPath),
                Path.GetFileNameWithoutExtension(prepareState.AppDefPath) + "_data",
                "contents",
                "contents.xml"
            );
            var contentsDoc = XDocument.Load(contentsPath);
            Assert.That(
                contentsDoc
                    .Root?.Element("contents-items")
                    ?.Element("contents-item")
                    ?.Element("image-filename")
                    ?.Value,
                Is.EqualTo("book-1-cover.jpg"),
                "the contents menu should use the book's own copy of its (now .jpg) thumbnail"
            );
            Assert.That(
                RobustFile.Exists(
                    Path.Combine(Path.GetDirectoryName(contentsPath), "images", "book-1-cover.jpg")
                ),
                Is.True
            );
        }

        [Test]
        public void Build_GivesEachBookItsOwnContentsImage()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new[] { "Flower", "Tree" }
                .Select(title => new RabBookPublishInfo
                {
                    BookId = title.ToLowerInvariant(),
                    FolderPath = Path.Combine(tempFolder.Path, title),
                    Title = title,
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, title + ".bloompub"),
                    ThumbnailFileName = "thumbnail.png",
                })
                .ToList();
            trackedBooks.ForEach(book => Directory.CreateDirectory(book.FolderPath));
            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();
            service.Build();

            var appDefPath = service.GetStatus().AppDefPath;
            var contentsFolder = Path.Combine(
                Path.GetDirectoryName(appDefPath),
                Path.GetFileNameWithoutExtension(appDefPath) + "_data",
                "contents"
            );
            var imageNames = XDocument
                .Load(Path.Combine(contentsFolder, "contents.xml"))
                .Root.Element("contents-items")
                .Elements("contents-item")
                .Select(item => item.Element("image-filename").Value)
                .ToList();
            Assert.That(
                imageNames,
                Is.EqualTo(new[] { "flower-cover.png", "tree-cover.png" }),
                "RAB packages contents images by name, so books whose thumbnails share a name would all show one picture"
            );
            for (var index = 0; index < imageNames.Count; index++)
            {
                var imagePath = Path.Combine(contentsFolder, "images", imageNames[index]);
                Assert.That(
                    RobustFile.Exists(imagePath),
                    Is.True,
                    imageNames[index] + " was not copied where RAB looks for contents images"
                );
                Assert.That(
                    RobustFile.ReadAllText(imagePath),
                    Is.EqualTo("thumbnail of " + trackedBooks[index].Title),
                    "each book's menu picture should be its own thumbnail"
                );
            }
        }

        [Test]
        public void GetStatus_AppBuiltWithAnotherRabVersionNeedsBuilding()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);
            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();
            Assert.That(service.GetStatus().BuildNeeded, Is.False, "test setup: just built");

            // Make the saved build look like one an older Bloom made with another RAB.
            var state = JObject.Parse(RobustFile.ReadAllText(paths.PrepareStatePath));
            var signature = JObject.Parse((string)state["LastBuiltInputSignature"]);
            Assert.That(
                signature["rabVersion"],
                Is.Not.Null,
                "test setup: the signature has a RAB version"
            );
            signature["rabVersion"] = "14-0-1";
            state["LastBuiltInputSignature"] = signature.ToString(Formatting.None);
            RobustFile.WriteAllText(paths.PrepareStatePath, state.ToString());

            Assert.That(
                service.GetStatus().BuildNeeded,
                Is.True,
                "after Prepare updates RAB, an app built with the old RAB still has its bugs"
            );
        }

        [Test]
        public void GetStatus_BuildNeededTracksSettingsAndBookOrderChanges()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
                new RabBookPublishInfo
                {
                    BookId = "book-2",
                    FolderPath = Path.Combine(tempFolder.Path, "book-2"),
                    Title = "Book Two",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-2.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);
            Directory.CreateDirectory(trackedBooks[1].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            Assert.That(service.GetStatus().BuildNeeded, Is.False);

            service.SaveAppSettings(new RabAppSettings { AppName = "Updated App" });

            Assert.That(service.GetStatus().BuildNeeded, Is.True);

            service.Build();

            Assert.That(service.GetStatus().BuildNeeded, Is.False);

            service.Commands.Clear();
            service.SaveTrackedBooks(
                new[]
                {
                    new RabTrackedBookInfo
                    {
                        BookId = "book-2",
                        FolderPath = trackedBooks[1].FolderPath,
                        Title = "Book Two",
                    },
                    new RabTrackedBookInfo
                    {
                        BookId = "book-1",
                        FolderPath = trackedBooks[0].FolderPath,
                        Title = "Book One",
                    },
                }
            );

            Assert.That(service.GetStatus().BuildNeeded, Is.True);
            Assert.That(service.Commands, Is.Empty);
        }

        [Test]
        public void SaveTrackedBooks_RefreshesPersistedThumbnailFileNameFromExistingBloomPub()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                    ThumbnailFileName = "thumbnail.png",
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();

            RewriteBloomPubThumbnail(trackedBooks[0].BloomPubPath, "thumbnail.jpg");

            service.SaveTrackedBooks(
                new[]
                {
                    new RabTrackedBookInfo
                    {
                        BookId = trackedBooks[0].BookId,
                        FolderPath = trackedBooks[0].FolderPath,
                        Title = trackedBooks[0].Title,
                    },
                }
            );

            var prepareState = JsonConvert.DeserializeObject<RabPrepareState>(
                RobustFile.ReadAllText(paths.PrepareStatePath)
            );
            Assert.That(prepareState?.Books?[0].ThumbnailFileName, Is.EqualTo("thumbnail.jpg"));
        }

        [Test]
        public void SaveAppSettings_UpdatesProjectWithoutRunningRabCommand()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Commands.Clear();

            service.SaveAppSettings(
                new RabAppSettings()
                {
                    AppName = "Updated App",
                    PackageName = "org.sil.bloom.updated.app",
                    Copyright = "Updated Copyright",
                    About = "Updated about text",
                }
            );

            Assert.That(service.Commands, Is.Empty);

            var project = RabAppProject.Load(service.GetStatus().AppDefPath);
            var settings = project.GetAppSettings();
            Assert.That(project.AppName, Is.EqualTo("Updated App"));
            Assert.That(project.PackageName, Is.EqualTo("org.sil.bloom.updated.app"));
            Assert.That(settings.PackageName, Is.EqualTo("org.sil.bloom.updated.app"));
            Assert.That(settings.Copyright, Is.EqualTo("Updated Copyright"));
            Assert.That(
                RobustFile.ReadAllText(paths.AboutTextPath),
                Is.EqualTo("Updated about text")
            );
        }

        [Test]
        public void SaveAppSettings_DoesNotPersistShadowSettingsAfterProjectExists()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            service.SaveAppSettings(
                new RabAppSettings
                {
                    AppName = "Project App",
                    PackageName = "org.sil.bloom.project.app",
                }
            );

            var persistedState = JObject.Parse(RobustFile.ReadAllText(paths.PrepareStatePath));
            Assert.That(persistedState["Settings"], Is.Null);
        }

        [Test]
        public void Prepare_NewProject_StoresSigningKeyInBloomOwnedFolder()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var bloomOwnedRabRoot = Path.Combine(tempFolder.Path, "user", "ReadingAppBuilder");
            var paths = new RabWorkspacePaths(tempFolder.Path, bloomOwnedRabRoot);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();

            var prepareState = JsonConvert.DeserializeObject<RabPrepareState>(
                RobustFile.ReadAllText(paths.PrepareStatePath)
            );
            Assert.That(prepareState.KeystorePath, Is.EqualTo(paths.SharedKeystorePath));
            Assert.That(
                prepareState.KeystorePath.StartsWith(paths.RabRoot, StringComparison.Ordinal),
                Is.False
            );
            Assert.That(RobustFile.Exists(paths.SharedKeystorePath), Is.True);
            Assert.That(RobustFile.Exists(paths.SharedSigningStatePath), Is.True);

            var project = RabAppProject.Load(service.GetStatus().AppDefPath);
            Assert.That(project.KeystorePath, Is.EqualTo(paths.SharedKeystorePath));
        }

        [Test]
        public void Prepare_Reprepare_KeepsUsingBloomOwnedSigningKey()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var bloomOwnedRabRoot = Path.Combine(tempFolder.Path, "user", "ReadingAppBuilder");
            var paths = new RabWorkspacePaths(tempFolder.Path, bloomOwnedRabRoot);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();
            service.Prepare();

            var prepareState = JsonConvert.DeserializeObject<RabPrepareState>(
                RobustFile.ReadAllText(paths.PrepareStatePath)
            );
            Assert.That(prepareState.KeystorePath, Is.EqualTo(paths.SharedKeystorePath));
            Assert.That(RobustFile.Exists(paths.SharedKeystorePath), Is.True);

            var project = RabAppProject.Load(service.GetStatus().AppDefPath);
            Assert.That(project.KeystorePath, Is.EqualTo(paths.SharedKeystorePath));
        }

        /// <summary>
        /// BL-16278: the signing key is shared by every collection on this computer, so once
        /// Prepare made it for one collection, the "Create keystore" step of a new collection
        /// should already show as done.
        /// </summary>
        [Test]
        public void GetStatus_NewCollection_ShowsSharedSigningKeyStepComplete()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var bloomOwnedRabRoot = Path.Combine(tempFolder.Path, "user", "ReadingAppBuilder");
            var firstCollection = Path.Combine(tempFolder.Path, "First Collection");
            var secondCollection = Path.Combine(tempFolder.Path, "Second Collection");
            Directory.CreateDirectory(firstCollection);
            Directory.CreateDirectory(secondCollection);
            var firstPaths = new RabWorkspacePaths(firstCollection, bloomOwnedRabRoot);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(firstCollection, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(firstPaths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);
            new TestRabProjectService(firstPaths, "First App", trackedBooks).Prepare();
            Assert.That(
                RobustFile.Exists(firstPaths.SharedSigningStatePath),
                Is.True,
                "test setup: Prepare should have made the shared signing key"
            );

            var secondPaths = new RabWorkspacePaths(secondCollection, bloomOwnedRabRoot);
            var secondService = new TestRabProjectService(
                secondPaths,
                "Second App",
                new List<RabBookPublishInfo>()
            );

            AssertPrepareStep(secondService.GetStatus(), "publisher-identity-created", true);
        }

        [Test]
        public void SaveAppSettings_ThrowsBeforePrepareCreatesProject()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            var error = Assert.Throws<ApplicationException>(() =>
                service.SaveAppSettings(
                    new RabAppSettings
                    {
                        AppName = "Configured App",
                        PackageName = "org.sil.bloom.configured.app",
                    }
                )
            );

            Assert.That(
                error?.Message,
                Is.EqualTo("Run Prepare before customizing the Reading App Builder project.")
            );
        }

        [Test]
        public void OpenInRab_SeedsRabSettingsAndLaunchesUi()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            service.OpenInRab();

            var rabSettingsPath = service.GetRabSettingsFilePath();
            var settingsDocument = XDocument.Load(rabSettingsPath);

            Assert.That(service.DetachedFileName, Is.EqualTo("cmd.exe"));
            Assert.That(service.DetachedArguments, Does.Contain("call \""));
            Assert.That(service.DetachedArguments, Does.Not.Contain("-load"));
            Assert.That(
                service.DetachedWorkingDirectory,
                Is.EqualTo(Path.GetDirectoryName(service.RabLauncherPathToReturn))
            );
            Assert.That(
                service.DetachedEnvironmentVariables["APPDATA"],
                Is.EqualTo(service.RabAppDataFolder)
            );
            Assert.That(
                settingsDocument.Root?.Element("apps")?.Element("app")?.Element("filename")?.Value,
                Is.EqualTo(service.GetStatus().AppDefPath)
            );
        }

        [Test]
        public void OpenInRab_WhenRabAlreadyRunning_BringsItToFrontWithoutLaunching()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks)
            {
                TryBringRunningRabToFrontResult = true,
            };
            service.Prepare();

            service.OpenInRab();

            Assert.That(service.TryBringRunningRabToFrontCallCount, Is.EqualTo(1));
            Assert.That(service.DetachedFileName, Is.Null);
            Assert.That(RobustFile.Exists(service.GetRabSettingsFilePath()), Is.False);
        }

        [Test]
        public void OpenInRab_PreservesExistingSettingsWhenReplacingOpenApps()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            Directory.CreateDirectory(Path.GetDirectoryName(service.GetRabSettingsFilePath()));
            new XDocument(
                new XElement(
                    "settings",
                    new XElement(
                        "preferences",
                        new XElement("preference", new XAttribute("name", "theme"), "dark")
                    ),
                    new XElement(
                        "apps",
                        new XElement(
                            "app",
                            new XElement("name", "Old App"),
                            new XElement("filename", @"C:\old\old.appDef")
                        )
                    )
                )
            ).Save(service.GetRabSettingsFilePath());

            service.OpenInRab();

            var settingsDocument = XDocument.Load(service.GetRabSettingsFilePath());

            Assert.That(
                settingsDocument.Root?.Element("preferences")?.Element("preference")?.Value,
                Is.EqualTo("dark")
            );
            Assert.That(
                settingsDocument.Root?.Element("apps")?.Elements("app").Count(),
                Is.EqualTo(1)
            );
            Assert.That(
                settingsDocument.Root?.Element("apps")?.Element("app")?.Element("filename")?.Value,
                Is.EqualTo(service.GetStatus().AppDefPath)
            );
        }

        [Test]
        public void OpenInRab_WhenRabSettingsXmlIsCorrupt_RecreatesSettingsFile()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            Directory.CreateDirectory(Path.GetDirectoryName(service.GetRabSettingsFilePath()));
            RobustFile.WriteAllText(service.GetRabSettingsFilePath(), "<settings><apps>");

            Assert.DoesNotThrow(() => service.OpenInRab());

            var settingsDocument = XDocument.Load(service.GetRabSettingsFilePath());

            Assert.That(service.DetachedFileName, Is.EqualTo("cmd.exe"));
            Assert.That(
                settingsDocument.Root?.Element("apps")?.Elements("app").Count(),
                Is.EqualTo(1)
            );
            Assert.That(
                settingsDocument.Root?.Element("apps")?.Element("app")?.Element("filename")?.Value,
                Is.EqualTo(service.GetStatus().AppDefPath)
            );
        }

        [Test]
        public void OpenInRab_DoesNotWriteToProgress()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();

            service.Progress.Messages.Clear();
            service.OpenInRab();

            Assert.That(service.Progress.Messages, Is.Empty);
        }

        [Test]
        public void GetSizeEstimates_CountsOnlyFilesThatGoIntoTheBloomPub()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var firstBookFolder = Path.Combine(tempFolder.Path, "book-1");
            var secondBookFolder = Path.Combine(tempFolder.Path, "book-2");
            Directory.CreateDirectory(firstBookFolder);
            Directory.CreateDirectory(secondBookFolder);
            var htmlPath = Path.Combine(firstBookFolder, "book-1.htm");
            RobustFile.WriteAllText(htmlPath, "<html><head></head><body></body></html>");
            var htmlBytes = new FileInfo(htmlPath).Length;
            RobustFile.WriteAllBytes(Path.Combine(firstBookFolder, "a.css"), new byte[1500]);
            // A BloomPUB leaves these out, so the estimate must too (BL-17062).
            RobustFile.WriteAllBytes(Path.Combine(firstBookFolder, "book-1.pdf"), new byte[50000]);
            RobustFile.WriteAllBytes(Path.Combine(firstBookFolder, "book-1.bak"), new byte[7000]);
            Directory.CreateDirectory(Path.Combine(firstBookFolder, "junk"));
            RobustFile.WriteAllBytes(
                Path.Combine(firstBookFolder, "junk", "c.css"),
                new byte[3000]
            );
            RobustFile.WriteAllBytes(Path.Combine(secondBookFolder, "b.css"), new byte[2500]);

            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = firstBookFolder,
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
                new RabBookPublishInfo
                {
                    BookId = "book-2",
                    FolderPath = secondBookFolder,
                    Title = "Book Two",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-2.bloompub"),
                },
            };

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            var estimates = service.GetSizeEstimates();

            Assert.That(
                estimates.EstimatedAppOverheadBytes,
                Is.EqualTo(RabProjectService.kEstimatedAppOverheadBytes)
            );
            Assert.That(estimates.MaxAppSizeBytes, Is.EqualTo(RabProjectService.kMaxAppSizeBytes));
            Assert.That(estimates.Books, Has.Length.EqualTo(2));
            Assert.That(
                estimates.Books.Single(book => book.BookId == "book-1").SizeBytes,
                Is.EqualTo(htmlBytes + 1500)
            );
            Assert.That(
                estimates.Books.Single(book => book.BookId == "book-2").SizeBytes,
                Is.EqualTo(2500)
            );
            Assert.That(estimates.Books.Single(book => book.BookId == "book-1").IsActual, Is.False);
            Assert.That(estimates.Books.Single(book => book.BookId == "book-2").IsActual, Is.False);
        }

        [Test]
        public void GetSizeEstimates_BookFileLocked_ReportsLastEstimateOrZero()
        {
            // A book file that can't be read part way through (here the HTML, as while Bloom
            // saves it) must not fail the whole size request (BL-17097).
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var bookFolder = Path.Combine(tempFolder.Path, "book-1");
            Directory.CreateDirectory(bookFolder);
            var htmlPath = Path.Combine(bookFolder, "book-1.htm");
            RobustFile.WriteAllText(htmlPath, "<html><head></head><body></body></html>");
            var htmlBytes = new FileInfo(htmlPath).Length;
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = bookFolder,
                    Title = "Book One",
                },
            };
            long SizeWhileHtmlLocked(RabProjectService service)
            {
                using (new FileStream(htmlPath, FileMode.Open, FileAccess.Read, FileShare.None))
                    return service.GetSizeEstimates().Books.Single().SizeBytes;
            }

            var freshService = new TestRabProjectService(paths, "Sample App", trackedBooks);
            Assert.That(SizeWhileHtmlLocked(freshService), Is.EqualTo(0), "no estimate yet");

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            var first = service.GetSizeEstimates().Books.Single();
            Assert.That(first.SizeBytes, Is.EqualTo(htmlBytes), "test setup: the first estimate");
            // A changed file, so the earlier estimate is no longer simply reused.
            RobustFile.WriteAllBytes(Path.Combine(bookFolder, "a.css"), new byte[1000]);

            Assert.That(SizeWhileHtmlLocked(service), Is.EqualTo(htmlBytes));
            Assert.That(
                service.GetSizeEstimates().Books.Single().SizeBytes,
                Is.EqualTo(htmlBytes + 1000),
                "once the file can be read again, the estimate is worked out properly"
            );
        }

        [Test]
        public void GetSizeEstimates_UsesBloomPubSizeWhenAvailable()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var firstBookFolder = Path.Combine(tempFolder.Path, "book-1");
            var secondBookFolder = Path.Combine(tempFolder.Path, "book-2");
            Directory.CreateDirectory(firstBookFolder);
            Directory.CreateDirectory(secondBookFolder);
            // Folder content sizes (should be ignored for book-1 when bloompub exists)
            RobustFile.WriteAllText(Path.Combine(firstBookFolder, "book-1.htm"), "<html></html>");
            RobustFile.WriteAllBytes(Path.Combine(firstBookFolder, "a.css"), new byte[1500]);
            RobustFile.WriteAllBytes(Path.Combine(secondBookFolder, "b.css"), new byte[2500]);

            // Create a bloompub file, with the record that says it is current, only for book-1
            Directory.CreateDirectory(paths.BloomPubRoot);
            WriteCurrentBloomPub(
                Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                firstBookFolder,
                4000
            );

            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = firstBookFolder,
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
                new RabBookPublishInfo
                {
                    BookId = "book-2",
                    FolderPath = secondBookFolder,
                    Title = "Book Two",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-2.bloompub"),
                },
            };

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            var estimates = service.GetSizeEstimates();

            Assert.That(estimates.Books, Has.Length.EqualTo(2));
            // book-1 has a bloompub: use its size and mark as actual
            Assert.That(
                estimates.Books.Single(book => book.BookId == "book-1").SizeBytes,
                Is.EqualTo(4000)
            );
            Assert.That(estimates.Books.Single(book => book.BookId == "book-1").IsActual, Is.True);
            // book-2 has no bloompub: fall back to an estimate and mark it so
            Assert.That(
                estimates.Books.Single(book => book.BookId == "book-2").SizeBytes,
                Is.EqualTo(2500)
            );
            Assert.That(estimates.Books.Single(book => book.BookId == "book-2").IsActual, Is.False);
        }

        [Test]
        public void GetKeptBloomPubSize_CacheFolderGone_ReturnsNoSize()
        {
            // The whole cache folder lives in temp, which Windows and users clear; that must not
            // fail the size request (BL-17097). A test can't make it vanish at the exact moment
            // between the currency check and reading the size, so this only checks the result
            // before and after.
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var bookFolder = Path.Combine(tempFolder.Path, "book-1");
            Directory.CreateDirectory(bookFolder);
            RobustFile.WriteAllText(Path.Combine(bookFolder, "book-1.htm"), "<html></html>");
            var cacheFolder = Path.Combine(tempFolder.Path, "cache");
            Directory.CreateDirectory(cacheFolder);
            var bloomPubPath = Path.Combine(cacheFolder, "book-1.bloompub");
            WriteCurrentBloomPub(bloomPubPath, bookFolder, 1234);
            var book = new RabTrackedBookInfo() { FolderPath = bookFolder };
            Assert.That(
                RabProjectService.GetKeptBloomPubSize(bloomPubPath, book),
                Is.EqualTo(((long?)1234, true)),
                "test setup: a current BloomPUB reports its size"
            );

            Directory.Delete(cacheFolder, true);

            Assert.That(
                RabProjectService.GetKeptBloomPubSize(bloomPubPath, book),
                Is.EqualTo(((long?)null, false))
            );
        }

        [Test]
        public void GetSizeEstimates_BloomPubOutOfDateOrUnrecorded_UsesEstimate()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var editedBookFolder = Path.Combine(tempFolder.Path, "book-1");
            var unrecordedBookFolder = Path.Combine(tempFolder.Path, "book-2");
            Directory.CreateDirectory(editedBookFolder);
            Directory.CreateDirectory(unrecordedBookFolder);
            var editedHtmlPath = Path.Combine(editedBookFolder, "book-1.htm");
            RobustFile.WriteAllText(editedHtmlPath, "<html><body>old</body></html>");
            RobustFile.WriteAllText(
                Path.Combine(unrecordedBookFolder, "book-2.htm"),
                "<html></html>"
            );
            Directory.CreateDirectory(paths.BloomPubRoot);
            var editedBloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub");
            WriteCurrentBloomPub(editedBloomPubPath, editedBookFolder, 4000);
            // A BloomPUB with no record, as an older Bloom would have left behind.
            var unrecordedBloomPubPath = Path.Combine(paths.BloomPubRoot, "book-2.bloompub");
            RobustFile.WriteAllBytes(unrecordedBloomPubPath, new byte[5000]);

            RobustFile.WriteAllText(editedHtmlPath, "<html><body>new text</body></html>");

            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = editedBookFolder,
                    Title = "Book One",
                    BloomPubPath = editedBloomPubPath,
                },
                new RabBookPublishInfo
                {
                    BookId = "book-2",
                    FolderPath = unrecordedBookFolder,
                    Title = "Book Two",
                    BloomPubPath = unrecordedBloomPubPath,
                },
            };
            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            var estimates = service.GetSizeEstimates();

            var edited = estimates.Books.Single(book => book.BookId == "book-1");
            var unrecorded = estimates.Books.Single(book => book.BookId == "book-2");
            Assert.That(edited.IsActual, Is.False);
            Assert.That(edited.SizeBytes, Is.EqualTo(new FileInfo(editedHtmlPath).Length));
            Assert.That(unrecorded.IsActual, Is.False);
            Assert.That(unrecorded.SizeBytes, Is.LessThan(5000));
        }

        [Test]
        public void GetSizeEstimates_BloomPubFromEarlierBloom_UsesItsSizeAsEstimate()
        {
            // After Bloom is updated, a BloomPUB the old Bloom made from the unchanged book is
            // still the best guide to its size, but it isn't measured by this Bloom.
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var bookFolder = Path.Combine(tempFolder.Path, "book-1");
            Directory.CreateDirectory(bookFolder);
            RobustFile.WriteAllText(Path.Combine(bookFolder, "book-1.htm"), "<html></html>");
            Directory.CreateDirectory(paths.BloomPubRoot);
            var bloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub");
            WriteCurrentBloomPub(bloomPubPath, bookFolder, 4000);
            BloomTests.Publish.BloomPub.BloomPubCacheTests.PretendMadeByAnotherBloom(bloomPubPath);
            Assert.That(
                BloomPubCache.IsCurrent(bloomPubPath, bookFolder, null),
                Is.False,
                "test setup: the BloomPUB should now look made by another Bloom"
            );

            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = bookFolder,
                    Title = "Book One",
                    BloomPubPath = bloomPubPath,
                },
            };
            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            var estimate = service.GetSizeEstimates().Books.Single();

            Assert.That(estimate.SizeBytes, Is.EqualTo(4000));
            Assert.That(estimate.IsActual, Is.False);
        }

        [Test]
        public void GetSizeEstimates_RenamedAppBook_UsesTheBloomPubNameExportUses()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            // The book was added to the app as "Old Name", then its folder was renamed. Export
            // keeps making "Old Name.bloompub" (ResolveBloomPubPath keeps the recorded name).
            var bookFolder = Path.Combine(tempFolder.Path, "New Name");
            Directory.CreateDirectory(bookFolder);
            RobustFile.WriteAllText(Path.Combine(bookFolder, "New Name.htm"), "<html></html>");
            Directory.CreateDirectory(paths.BloomPubRoot);
            var recordedBloomPubPath = Path.Combine(paths.BloomPubRoot, "Old Name.bloompub");
            WriteCurrentBloomPub(recordedBloomPubPath, bookFolder, 4000);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = bookFolder,
                    Title = "Book One",
                    BloomPubPath = recordedBloomPubPath,
                },
            };
            Directory.CreateDirectory(Path.GetDirectoryName(paths.PrepareStatePath));
            RobustFile.WriteAllText(
                paths.PrepareStatePath,
                JsonConvert.SerializeObject(new RabPrepareState { Books = trackedBooks })
            );
            Assert.That(
                RobustFile.Exists(Path.Combine(paths.BloomPubRoot, "New Name.bloompub")),
                Is.False,
                "test setup: there should be no BloomPUB under the new folder name"
            );
            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            var estimate = service.GetSizeEstimates().Books.Single();

            Assert.That(estimate.IsActual, Is.True);
            Assert.That(estimate.SizeBytes, Is.EqualTo(4000));
        }

        [Test]
        public void GetSizeEstimates_RenamedAppBookStillSavedUnderOldFolder_MatchesByBookId()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            // After a rename, the app's saved record still has the old folder path; export finds
            // the book by its id and keeps making the old-named BloomPUB (Greptile, PR 8531).
            var bookFolder = Path.Combine(tempFolder.Path, "New Name");
            Directory.CreateDirectory(bookFolder);
            RobustFile.WriteAllText(Path.Combine(bookFolder, "New Name.htm"), "<html></html>");
            Directory.CreateDirectory(paths.BloomPubRoot);
            var recordedBloomPubPath = Path.Combine(paths.BloomPubRoot, "Old Name.bloompub");
            WriteCurrentBloomPub(recordedBloomPubPath, bookFolder, 4000);
            Directory.CreateDirectory(Path.GetDirectoryName(paths.PrepareStatePath));
            RobustFile.WriteAllText(
                paths.PrepareStatePath,
                JsonConvert.SerializeObject(
                    new RabPrepareState
                    {
                        Books = new List<RabBookPublishInfo>
                        {
                            new RabBookPublishInfo
                            {
                                BookId = "book-1",
                                FolderPath = Path.Combine(tempFolder.Path, "Old Name"),
                                Title = "Book One",
                                BloomPubPath = recordedBloomPubPath,
                            },
                        },
                    }
                )
            );
            var collectionBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = bookFolder,
                    Title = "Book One",
                },
            };
            var service = new TestRabProjectService(paths, "Sample App", collectionBooks);

            var estimate = service.GetSizeEstimates().Books.Single();

            Assert.That(estimate.IsActual, Is.True);
            Assert.That(estimate.SizeBytes, Is.EqualTo(4000));
        }

        /// <summary>
        /// Write a stand-in BloomPUB of the given size, and the cache record saying it was made from
        /// the book in <paramref name="bookFolder"/> as it is now (with the test service's null
        /// settings key).
        /// </summary>
        private static void WriteCurrentBloomPub(string bloomPubPath, string bookFolder, int size)
        {
            var snapshot = BloomPubCache.TakeSnapshot(bookFolder);
            RobustFile.WriteAllBytes(bloomPubPath, new byte[size]);
            BloomPubCache.RecordNewBloomPub(bloomPubPath, snapshot, null);
            Assert.That(
                BloomPubCache.IsCurrent(bloomPubPath, bookFolder, null),
                Is.True,
                "test setup: the BloomPUB should start out current"
            );
        }

        [Test]
        public void GetStatus_ReportsIncompletePrepareSteps_WhenOnlyInstallerIsAvailable()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                IsRabInstalledForPrepareResult = false,
            };

            var status = service.GetStatus();

            AssertPrepareStep(status, "installer-available", true);
            AssertPrepareStep(status, "rab-installed", false);
            AssertPrepareStep(status, "build-tools-installed", false);
            AssertPrepareStep(status, "publisher-identity-created", false);
            AssertPrepareStep(status, "bloom-app-data-created", false);
            Assert.That(
                status
                    .PrepareSteps.Single(step => step.Id == "publisher-identity-created")
                    .IncompleteTooltip,
                Does.StartWith("Create a keystore that is used to sign any app you create")
            );
            Assert.That(
                status
                    .PrepareSteps.Single(step => step.Id == "installer-available")
                    .CompleteTooltip,
                Does.Contain(RabProjectService.kRabSetupInstallerFileName)
            );
            Assert.That(
                status.PrepareSteps.Single(step => step.Id == "rab-installed").IncompleteTooltip,
                Is.EqualTo(
                    "Run the Reading App Builder installer to install the app on this computer."
                )
            );
            Assert.That(
                status
                    .PrepareSteps.Single(step => step.Id == "build-tools-installed")
                    .CompleteTooltip,
                Is.EqualTo("The Android SDK and JDK build tools are installed.").IgnoreCase
            );
        }

        [Test]
        public void GetStatus_RequiresPrepare_WhenTheInstalledRabIsOlderThanBloomNeeds()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            );
            service.Prepare();
            Assert.That(
                service.GetStatus().PrepareSteps.All(step => step.Complete),
                Is.True,
                "setup: with the current Reading App Builder, Prepare should be complete"
            );
            Assert.That(service.GetStatus().RabUpdateVersion, Is.Null);

            service.InstalledRabVersionText = "1.0";
            var status = service.GetStatus();

            Assert.That(
                status.RabUpdateVersion,
                Is.EqualTo(RabProjectService.kRabInstallerVersionNumber.ToString())
            );
            AssertPrepareStep(status, "rab-installed", false);
            Assert.That(
                status.PrepareSteps.Single(step => step.Id == "rab-installed").IncompleteTooltip,
                Is.EqualTo(
                    $"Bloom needs Reading App Builder {RabProjectService.kRabInstallerVersionNumber}. Click Prepare to update it."
                )
            );
        }

        [Test]
        public void GetStatus_ReportsCompletedPrepareSteps_AfterPrepare()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);

            service.Prepare();

            var status = service.GetStatus();

            Assert.That(status.PrepareSteps.All(step => step.Complete), Is.True);
            Assert.That(
                status
                    .PrepareSteps.Single(step => step.Id == "publisher-identity-created")
                    .CompleteTooltip,
                Does.StartWith(
                    "Your keystore is used to sign apps, and you'll need it to publish new versions of your app."
                )
            );
            Assert.That(
                status
                    .PrepareSteps.Single(step => step.Id == "publisher-identity-created")
                    .CompleteTooltip,
                Does.Contain(paths.SharedKeystorePath)
            );
            Assert.That(
                status
                    .PrepareSteps.Single(step => step.Id == "bloom-app-data-created")
                    .CompleteTooltip,
                Is.EqualTo(
                    "A Reading App Builder project already exists for this Bloom collection."
                )
            );
        }

        [Test]
        public void Prepare_InstallsRabSilently_AndContinues_WhenRegistryInstallIsMissingAndInstallerExists()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks)
            {
                IsRabInstalledForPrepareResult = false,
                RabSetupInstallerPathToReturn = installerPath,
            };

            service.Prepare();

            Assert.That(service.InstalledRabFromSetupPaths, Is.EqualTo(new[] { installerPath }));
            Assert.That(service.Commands, Is.Not.Empty);
            Assert.That(service.Commands[0], Does.StartWith("-install-sdks-if-needed "));
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain(
                    "Reading App Builder is not installed at the registry install path. Installing it now..."
                )
            );
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Reading App Builder installation complete.")
            );
        }

        [TestCase("13.9", "14.0", true)]
        [TestCase("14.0", "14.6", true)]
        [TestCase("14.6", "14.10", true)]
        [TestCase("14.0", "14.0.1", true)]
        [TestCase("14.0.1", "14.0.2", true)]
        [TestCase("14.0.1", "14.0.1", false)]
        [TestCase("14.0.1", "14.0", false)]
        [TestCase("14", "14.6", true)]
        [TestCase("14.6", "14.6", false)]
        [TestCase("14.10", "14.6", false)]
        [TestCase("15", "14.6", false)]
        [TestCase(null, "14.6", false)]
        [TestCase("", "14.6", false)]
        [TestCase("not a version", "14.6", false)]
        public void IsRabVersionOlderThan_ComparesNumerically_AndTreatsUnknownAsCurrent(
            string installedVersionText,
            string version,
            bool expected
        )
        {
            Assert.That(
                RabProjectService.IsRabVersionOlderThan(installedVersionText, new Version(version)),
                Is.EqualTo(expected)
            );
        }

        [Test]
        public void Prepare_InstallsTheNewerRab_WhenAnOlderVersionIsInstalled()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstalledRabVersionText = "1.0",
                RabSetupInstallerPathToReturn = installerPath,
            };
            Assert.That(
                service.IsRabInstalledForPrepare(),
                Is.True,
                "setup: an (older) Reading App Builder for Bloom should already be installed"
            );

            Assert.That(
                service.GetStatus().RabUpdateVersion,
                Is.Not.Null,
                "setup: the Apps screen should ask for the update"
            );

            service.Prepare();

            Assert.That(service.InstalledRabFromSetupPaths, Is.EqualTo(new[] { installerPath }));
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Has.Some.StartsWith("Updating Reading App Builder from version 1.0 to ")
            );
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Prepare complete.")
            );
            var status = service.GetStatus();
            Assert.That(status.RabUpdateVersion, Is.Null, "the update should be done");
            Assert.That(status.PrepareSteps.All(step => step.Complete), Is.True);
        }

        [Test]
        public void Prepare_Fails_WhenTheInstalledVersionIsStillOldAfterTheUpdate()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstalledRabVersionText = "1.0",
                InstalledRabVersionTextAfterInstall = "1.0",
                RabSetupInstallerPathToReturn = installerPath,
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(service.InstalledRabFromSetupPaths, Is.EqualTo(new[] { installerPath }));
            Assert.That(
                error.Message,
                Is.EqualTo(
                    $"Bloom could not update Reading App Builder. Please use Help > Report a Problem so that we can help you. Details: the installer finished, but the installed version is still 1.0, not {RabProjectService.kRabInstallerVersionNumber}."
                )
            );
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Not.Contain("Prepare complete.")
            );
        }

        [TestCase("999.0")]
        [TestCase(null)]
        public void Prepare_DoesNotReinstallRab_WhenTheInstalledVersionIsCurrentOrUnknown(
            string installedVersionText
        )
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstalledRabVersionText = installedVersionText,
            };

            service.Prepare();

            Assert.That(service.InstalledRabFromSetupPaths, Is.Empty);
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Prepare complete.")
            );
        }

        [Test]
        public void Prepare_Stops_WhenTheUpdateCannotBeDownloaded()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstalledRabVersionText = "1.0",
                RabSetupInstallerPathToReturn = null,
                RabSetupInstallerDownloadPathToReturn = null,
            };

            service.Prepare();

            Assert.That(service.InstalledRabFromSetupPaths, Is.Empty);
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain(
                    $"Bloom could not download Reading App Builder {RabProjectService.kRabInstallerVersionNumber}. Please check that this computer is connected to the internet and click Prepare again."
                )
            );
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Not.Contain("Prepare complete.")
            );
            Assert.That(service.Commands, Is.Empty, "Prepare should not go on to the build tools");
        }

        [Test]
        public void Prepare_Fails_WhenTheUpdateInstallerFails_EvenThoughTheOldRabIsStillThere()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstalledRabVersionText = "1.0",
                RabSetupInstallerPathToReturn = installerPath,
                InstallerFailure = new ApplicationException(
                    "Reading App Builder installer exited with code 1."
                ),
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                service.IsRabInstalledForPrepare(),
                Is.True,
                "setup: the older Reading App Builder's files are still there"
            );
            Assert.That(
                error.Message,
                Is.EqualTo(
                    "Bloom could not update Reading App Builder. Please use Help > Report a Problem so that we can help you. Details: Reading App Builder installer exited with code 1."
                )
            );
            Assert.That(
                error.InnerException?.Message,
                Is.EqualTo("Reading App Builder installer exited with code 1.")
            );
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Not.Contain("Prepare complete.")
            );
        }

        [Test]
        public void Prepare_GivesAPlainMessage_WhenInstallingRabFails()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                IsRabInstalledForPrepareResult = false,
                RabSetupInstallerPathToReturn = installerPath,
                InstallerFailure = new ApplicationException(
                    "Reading App Builder installer exited with code 2."
                ),
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error.Message,
                Is.EqualTo(
                    "Bloom could not install Reading App Builder. Please use Help > Report a Problem so that we can help you. Details: Reading App Builder installer exited with code 2."
                )
            );
        }

        [Test]
        public void Prepare_GivesThePlainBuildToolsMessage_WhenTheInstallSdksCommandFails()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var rabFailure = new ApplicationException("cmd.exe exited with code 1.");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstallSdksCreatesAndroidSdk = false,
                InstallSdksFailure = rabFailure,
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error.Message,
                Does.StartWith("Bloom could not set up the tools it needs to build Android apps.")
            );
            Assert.That(
                error.Message,
                Does.Contain(
                    $"Reading App Builder did not install the Android SDK in {service.RabAndroidSdkInstallFolder}."
                )
            );
            Assert.That(
                error.Message,
                Does.EndWith("Reading App Builder reported: cmd.exe exited with code 1.")
            );
            Assert.That(error.InnerException, Is.SameAs(rabFailure));
        }

        [Test]
        public void ReportFailure_ShowsBloomsOwnWrapperMessage_NotTheErrorItWraps()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var service = new TestRabProjectService(
                new RabWorkspacePaths(tempFolder.Path),
                "Sample App",
                new List<RabBookPublishInfo>()
            );
            var wrapped = new ApplicationException(
                "Bloom could not update Reading App Builder.",
                new ApplicationException("Reading App Builder installer exited with code 1.")
            );

            service.ReportFailure("Prepare", wrapped);

            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Prepare failed: Bloom could not update Reading App Builder.")
            );
        }

        [Test]
        public void ReportFailure_UnwrapsAsyncWrapperExceptions()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var service = new TestRabProjectService(
                new RabWorkspacePaths(tempFolder.Path),
                "Sample App",
                new List<RabBookPublishInfo>()
            );

            service.ReportFailure(
                "Build",
                new AggregateException(new ApplicationException("The real problem."))
            );

            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Build failed: The real problem.")
            );
        }

        [Test]
        public void Prepare_KeepsTheOriginalError_WhenRabItselfCannotBeFound()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var notFound = new ApplicationException(
                "Bloom could not find Reading App Builder at C:\\Program Files\\SIL\\Reading App Builder for Bloom."
            );
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstallSdksCreatesAndroidSdk = false,
                InstallSdksFailure = notFound,
                RabLauncherPathToReturn = null,
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error,
                Is.SameAs(notFound),
                "a missing Reading App Builder should not be reported as missing build tools"
            );
        }

        [Test]
        public void Prepare_KeepsTheOriginalError_WhenTheInstallSdksCommandFailsButTheToolsAreThere()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var rabFailure = new ApplicationException("cmd.exe exited with code 1.");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstallSdksFailure = rabFailure,
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(
                error,
                Is.SameAs(rabFailure),
                "a failure unrelated to missing build tools should not be relabeled"
            );
        }

        [Test]
        public void Prepare_Fails_WhenTheUpdateDownloadTimesOut()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                MakeOneTrackedBook(tempFolder, paths)
            )
            {
                InstalledRabVersionText = "1.0",
                RabSetupInstallerPathToReturn = null,
                // What HttpClient throws when its timeout runs out.
                DownloadFailure = new TaskCanceledException("The request timed out."),
            };

            var error = Assert.Throws<ApplicationException>(() => service.Prepare());

            Assert.That(service.InstalledRabFromSetupPaths, Is.Empty);
            Assert.That(
                error.Message,
                Is.EqualTo(
                    $"Bloom could not download Reading App Builder {RabProjectService.kRabInstallerVersionNumber}. Please check that this computer is connected to the internet and click Prepare again. Details: The request timed out."
                )
            );
            Assert.That(error.InnerException, Is.InstanceOf<TaskCanceledException>());
        }

        [Test]
        public void DownloadRabSetupInstallerFromUrl_LeavesNoInstallerBehind_WhenTheDownloadIsInterrupted()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                InstallerHttpHandler = new FixedResponseHandler(
                    new FailingAfterSomeBytesStream(1000)
                ),
            };

            Assert.Throws<IOException>(() =>
                service.DownloadRabSetupInstallerFromUrl(installerPath, (_, _) => { })
            );

            Assert.That(RobustFile.Exists(installerPath), Is.False);
            Assert.That(RobustFile.Exists(installerPath + ".part"), Is.False);
        }

        [Test]
        public void DownloadRabSetupInstallerFromUrl_WritesTheInstaller_WhenTheDownloadCompletes()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            var bytes = Encoding.UTF8.GetBytes("MZ installer bytes");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                InstallerHttpHandler = new FixedResponseHandler(new MemoryStream(bytes)),
            };

            service.DownloadRabSetupInstallerFromUrl(installerPath, (_, _) => { });

            Assert.That(RobustFile.ReadAllBytes(installerPath), Is.EqualTo(bytes));
            Assert.That(RobustFile.Exists(installerPath + ".part"), Is.False);
        }

        [Test]
        public void DownloadRabSetupInstallerFromUrl_Fails_AndLeavesNothingBehind_WhenTheServerReturnsAWebPage()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            // What bloomlibrary.org serves, with a 200, for an installer it doesn't have.
            var webPage = Encoding.UTF8.GetBytes(
                "<!doctype html><html><body>Bloom Library</body></html>"
            );
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                InstallerHttpHandler = new FixedResponseHandler(new MemoryStream(webPage)),
            };

            var error = Assert.Throws<ApplicationException>(() =>
                service.DownloadRabSetupInstallerFromUrl(installerPath, (_, _) => { })
            );

            Assert.That(error.Message, Does.Contain("did not return an installer"));
            Assert.That(RobustFile.Exists(installerPath), Is.False);
            Assert.That(RobustFile.Exists(installerPath + ".part"), Is.False);
        }

        /// <summary>
        /// Answers every request with a 200 whose body is the given stream
        /// </summary>
        private class FixedResponseHandler : HttpMessageHandler
        {
            private readonly Stream _body;

            public FixedResponseHandler(Stream body)
            {
                _body = body;
            }

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancellationToken
            )
            {
                return Task.FromResult(
                    new HttpResponseMessage(System.Net.HttpStatusCode.OK)
                    {
                        Content = new StreamContent(_body),
                    }
                );
            }
        }

        /// <summary>
        /// A readable stream that yields some bytes and then throws, like a dropped connection
        /// </summary>
        private class FailingAfterSomeBytesStream : Stream
        {
            private long _remaining;

            public FailingAfterSomeBytesStream(long bytesBeforeFailure)
            {
                _remaining = bytesBeforeFailure;
            }

            public override int Read(byte[] buffer, int offset, int count)
            {
                if (_remaining <= 0)
                    throw new IOException("The connection was reset.");
                var n = (int)Math.Min(count, _remaining);
                _remaining -= n;
                return n;
            }

            public override bool CanRead => true;
            public override bool CanSeek => false;
            public override bool CanWrite => false;
            public override long Length => throw new NotSupportedException();
            public override long Position
            {
                get => throw new NotSupportedException();
                set => throw new NotSupportedException();
            }

            public override void Flush() { }

            public override long Seek(long offset, SeekOrigin origin) =>
                throw new NotSupportedException();

            public override void SetLength(long value) => throw new NotSupportedException();

            public override void Write(byte[] buffer, int offset, int count) =>
                throw new NotSupportedException();
        }

        [Test]
        public void Prepare_DoesNotFail_WhenInstallerLaunchIsCanceledByUser()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");

            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                IsRabInstalledForPrepareResult = false,
                RabSetupInstallerPathToReturn = installerPath,
                LaunchExternalTargetException = new Win32Exception(
                    1223,
                    "The operation was canceled by the user."
                ),
            };

            Assert.DoesNotThrow(() => service.Prepare());

            Assert.That(service.Commands, Is.Empty);
            Assert.That(service.InstalledRabFromSetupPaths, Is.EqualTo(new[] { installerPath }));
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain(
                    "Reading App Builder installer did not start. Windows canceled the shell launch before the installer process started (error 1223: The operation was canceled by the user.). Bloom did not cancel it."
                )
            );
        }

        [Test]
        public void PrepareRabInstallerForLaunch_CopiesInstallerToStagingFolder_AndRemovesZoneIdentifier()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var installerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(installerPath, "installer");
            RobustFile.WriteAllText(
                installerPath + ":Zone.Identifier",
                "[ZoneTransfer]\r\nZoneId=3"
            );

            var stagingFolder = Path.Combine(tempFolder.Path, "installer-staging");
            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                RabInstallerStagingDirectory = stagingFolder,
            };

            var stagedPath = service.CallPrepareRabInstallerForLaunch(installerPath);

            Assert.That(
                stagedPath,
                Is.EqualTo(Path.Combine(stagingFolder, Path.GetFileName(installerPath)))
            );
            Assert.That(RobustFile.ReadAllText(stagedPath), Is.EqualTo("installer"));
            Assert.That(
                () => RobustFile.ReadAllText(stagedPath + ":Zone.Identifier"),
                Throws.InstanceOf<FileNotFoundException>()
            );
        }

        [Test]
        public void BuildRabInstallerArguments_UsesSilentArguments()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var installDir = Path.Combine(
                tempFolder.Path,
                "Program Files",
                "SIL",
                "Reading App Builder for Bloom"
            );
            var service = new RegistryAwareRabProjectService(installDir, null, null);

            var arguments = service.BuildRabInstallerArguments(@"C:\temp\rab-install.log");

            Assert.That(arguments, Does.Contain("/VERYSILENT"));
            Assert.That(arguments, Does.Contain("/SUPPRESSMSGBOXES"));
            Assert.That(arguments, Does.Contain("/NORESTART"));
            Assert.That(arguments, Does.Contain("/SP-"));
            Assert.That(arguments, Does.Contain("/LANG=en"));
            Assert.That(arguments, Does.Contain("/LOG=\"C:\\temp\\rab-install.log\""));
            Assert.That(arguments, Does.Contain($"/DIR=\"{installDir}\""));
        }

        [Test]
        public void ShouldLogRabInstallerDownloadProgress_OnlyEveryFiveSeconds()
        {
            var start = new DateTime(2026, 4, 11, 10, 0, 0, DateTimeKind.Utc);

            Assert.That(
                RabProjectService.ShouldLogRabInstallerDownloadProgress(start, null),
                Is.True
            );
            Assert.That(
                RabProjectService.ShouldLogRabInstallerDownloadProgress(start.AddSeconds(4), start),
                Is.False
            );
            Assert.That(
                RabProjectService.ShouldLogRabInstallerDownloadProgress(start.AddSeconds(5), start),
                Is.True
            );
        }

        [Test]
        public void FormatRabInstallerDownloadProgressMessage_UsesHumanReadableSizes()
        {
            var message = RabProjectService.FormatRabInstallerDownloadProgressMessage(
                1572864,
                3145728
            );

            Assert.That(
                message,
                Is.EqualTo("Downloading Reading App Builder installer: 1.5 MB / 3.0 MB")
            );
        }

        [TestCase(
            @"C:\Users\tester\Downloads\" + RabProjectService.kRabSetupInstallerFileName,
            true
        )]
        [TestCase("https://example.org/installer", false)]
        [TestCase(@"C:\Users\tester\Downloads\notes.txt", false)]
        public void IsExternalExecutablePath_MatchesExecutableFilesOnly(
            string pathOrUrl,
            bool expectedMatch
        )
        {
            Assert.That(
                RabProjectService.IsExternalExecutablePath(pathOrUrl),
                Is.EqualTo(expectedMatch)
            );
        }

        [Test]
        public void FindRabSetupInstallerPath_PrefersExactCurrentInstallerOverOlderCachedOne()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var downloadsFolder = Path.Combine(tempFolder.Path, "downloads");
            var installerCacheFolder = Path.Combine(tempFolder.Path, "installer-cache");
            Directory.CreateDirectory(downloadsFolder);
            Directory.CreateDirectory(installerCacheFolder);

            RobustFile.WriteAllText(
                Path.Combine(downloadsFolder, "Reading-App-Builder-13.0-Setup.exe"),
                "older installer"
            );
            var exactInstallerPath = Path.Combine(
                installerCacheFolder,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(exactInstallerPath, "MZ current installer");

            var service = new InstallerSearchRabProjectService(
                downloadsFolder,
                installerCacheFolder
            );

            Assert.That(service.FindRabSetupInstallerPath(), Is.EqualTo(exactInstallerPath));
        }

        [Test]
        public void FindRabSetupInstallerPath_IgnoresAWebPageSavedUnderTheInstallersName()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var downloadsFolder = Path.Combine(tempFolder.Path, "downloads");
            var installerCacheFolder = Path.Combine(tempFolder.Path, "installer-cache");
            Directory.CreateDirectory(downloadsFolder);
            Directory.CreateDirectory(installerCacheFolder);
            var webPagePath = Path.Combine(
                installerCacheFolder,
                RabProjectService.kRabSetupInstallerFileName
            );
            RobustFile.WriteAllText(webPagePath, "<!doctype html><html></html>");
            var service = new InstallerSearchRabProjectService(
                downloadsFolder,
                installerCacheFolder
            );
            Assert.That(RobustFile.Exists(webPagePath), Is.True, "setup");

            // (Not Is.Null: the search also looks in the real temp folder, which may hold a real installer.)
            Assert.That(service.FindRabSetupInstallerPath(), Is.Not.EqualTo(webPagePath));
        }

        [Test]
        public void Prepare_DownloadsInstaller_WhenRegistryInstallAndInstallerAreMissing()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var downloadedInstallerPath = Path.Combine(
                tempFolder.Path,
                RabProjectService.kRabSetupInstallerFileName
            );

            var service = new TestRabProjectService(
                paths,
                "Sample App",
                new List<RabBookPublishInfo>()
            )
            {
                IsRabInstalledForPrepareResult = false,
                RabSetupInstallerPathToReturn = null,
                RabSetupInstallerDownloadPathToReturn = downloadedInstallerPath,
            };

            service.Prepare();

            Assert.That(
                service.DownloadedRabSetupInstallerPaths,
                Is.EqualTo(new[] { downloadedInstallerPath })
            );
            Assert.That(
                service.InstalledRabFromSetupPaths,
                Is.EqualTo(new[] { downloadedInstallerPath })
            );
            Assert.That(service.Commands, Is.Not.Empty);
            Assert.That(service.ExternalTargetsStarted, Is.Empty);
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain(
                    "Reading App Builder is not installed at the registry install path. Downloading it now..."
                )
            );
            Assert.That(
                service.Progress.Messages.Select(message => message.Item1),
                Does.Contain("Reading App Builder installation complete.")
            );
        }

        [Test]
        public void GetStatus_ShowsExistingProjectAsNotCurrentWhenRabIsUninstalled()
        {
            using var tempFolder = new TemporaryFolder("RabAppProjectTests");
            var paths = new RabWorkspacePaths(tempFolder.Path);
            var trackedBooks = new List<RabBookPublishInfo>
            {
                new RabBookPublishInfo
                {
                    BookId = "book-1",
                    FolderPath = Path.Combine(tempFolder.Path, "book-1"),
                    Title = "Book One",
                    BloomPubPath = Path.Combine(paths.BloomPubRoot, "book-1.bloompub"),
                },
            };
            Directory.CreateDirectory(trackedBooks[0].FolderPath);

            var service = new TestRabProjectService(paths, "Sample App", trackedBooks);
            service.Prepare();
            service.Build();
            service.IsRabInstalledForPrepareResult = false;

            var status = service.GetStatus();

            Assert.That(status.ProjectExists, Is.True);
            Assert.That(status.ApkExists, Is.True);
            Assert.That(status.RabInstalled, Is.False);
        }

        private static void AssertPrepareStep(
            RabProjectStatus status,
            string stepId,
            bool expectedComplete
        )
        {
            Assert.That(
                status.PrepareSteps.Single(step => step.Id == stepId).Complete,
                Is.EqualTo(expectedComplete)
            );
        }

        private static void RewriteBloomPubThumbnail(string bloomPubPath, string thumbnailFileName)
        {
            using var archive = ZipFile.Open(bloomPubPath, ZipArchiveMode.Update);
            foreach (
                var existingThumbnail in archive
                    .Entries.Where(entry =>
                        entry.FullName == "thumbnail.png" || entry.FullName == "thumbnail.jpg"
                    )
                    .ToList()
            )
            {
                existingThumbnail.Delete();
            }

            using var writer = new StreamWriter(archive.CreateEntry(thumbnailFileName).Open());
            writer.Write("thumbnail");
        }

        private class TestRabProjectService : RabProjectService
        {
            private readonly RabWorkspacePaths _paths;
            private readonly string _appName;
            private readonly List<RabBookPublishInfo> _trackedBooks;
            private readonly ProgressSpy _progressSpy;

            public TestRabProjectService(
                RabWorkspacePaths paths,
                string appName,
                List<RabBookPublishInfo> trackedBooks
            )
                : this(paths, appName, trackedBooks, new ProgressSpy()) { }

            private TestRabProjectService(
                RabWorkspacePaths paths,
                string appName,
                List<RabBookPublishInfo> trackedBooks,
                ProgressSpy progressSpy
            )
                : base(null, null, null, null, null, progressSpy)
            {
                _paths = paths;
                _appName = appName;
                _trackedBooks = trackedBooks;
                _progressSpy = progressSpy;
                RabJdkInstallFolder = Path.Combine(paths.RabRoot, "toolchain", "jdk");
                RabAndroidSdkInstallFolder = Path.Combine(
                    paths.RabRoot,
                    "toolchain",
                    "android-sdk"
                );
                RabAppDataFolder = Path.Combine(paths.RabRoot, "toolchain", "appdata");
            }

            public List<string> Commands { get; } = new List<string>();
            public List<string> InstalledRabFromSetupPaths { get; } = new List<string>();
            public List<string> DownloadedRabSetupInstallerPaths { get; } = new List<string>();
            public string DetachedFileName { get; private set; }
            public string DetachedArguments { get; private set; }
            public string DetachedWorkingDirectory { get; private set; }
            public IReadOnlyDictionary<string, string> DetachedEnvironmentVariables
            {
                get;
                private set;
            }
            public List<string> ExternalTargetsStarted { get; } = new List<string>();
            public ProgressSpy Progress => _progressSpy;
            public bool IsRabInstalledForPrepareResult { get; set; } = true;
            public string RabLauncherPathToReturn { get; set; } =
                @"C:\Program Files (x86)\SIL\Reading App Builder\rab.bat";
            public string RabSetupInstallerPathToReturn { get; set; } =
                @"C:\Users\tester\Downloads\" + kRabSetupInstallerFileName;
            public string RabSetupInstallerDownloadPathToReturn { get; set; }
            public string UserDownloadsDirectoryToReturn { get; set; } =
                @"C:\Users\tester\Downloads";
            public string AdbPathToReturn { get; set; } =
                @"C:\Users\tester\AppData\Local\SIL\Bloom\ReadingAppBuilder\android-sdk\platform-tools\adb.exe";
            public string RabJdkInstallFolder { get; set; }
            public string RabAndroidSdkInstallFolder { get; set; }
            public string RabAppDataFolder { get; set; }
            public string RabInstallerStagingDirectory { get; set; }
            public bool TryBringRunningRabToFrontResult { get; set; }
            public int TryBringRunningRabToFrontCallCount { get; private set; }
            public Exception LaunchExternalTargetException { get; set; }
            public bool? JavaExistsBeforeInstallSdksCommand { get; private set; }
            public bool? TzdbExistsBeforeInstallSdksCommand { get; private set; }
            public int BloomPubWriteCount { get; private set; }
            public Queue<(int ExitCode, string Output)> InstallApkResults { get; } = new();
            public List<string> UninstallCommands { get; } = new List<string>();
            public List<string> RunProcessCommands { get; } = new List<string>();
            public int InstallCommandCount { get; private set; }

            // When true, the next simulated build writes an unsigned intermediate .apk under
            // BuildRoot (as Gradle would) and then fails, so tests can verify the interrupted-build
            // cleanup removes it.
            public bool FailNextBuild { get; set; }

            // When true (used with FailNextBuild), the failing build first overwrites the deliverable
            // APK in SafeApkRoot with a short partial, mimicking Reading App Builder being killed
            // while writing its finished APK; the interrupted-build cleanup should delete that
            // truncated file.
            public bool TruncateSafeApkOnFailedBuild { get; set; }

            // When true (used with FailNextBuild, and not with TruncateSafeApkOnFailedBuild), the
            // failing build first writes a complete, valid deliverable APK to SafeApkRoot, mimicking
            // RAB finishing the APK before the build ended abnormally (e.g. a late cancel); the
            // interrupted-build cleanup should keep that usable app rather than delete it.
            public bool CompleteSafeApkBeforeFailure { get; set; }

            // Invoked from the simulated UninstallAppFromDevice so a test can act (e.g. request
            // cancellation) at the exact moment the phone's existing app has just been removed.
            public Action DuringUninstall { get; set; }

            // When set, replaces the real chunk-copy so a test can simulate a download that writes
            // some bytes to the given (temp) file stream and then completes or throws.
            public Action<Stream> CopyDownloadStreamOverride { get; set; }

            // What the simulated -install-sdks-if-needed command installs and prints. Turning an
            // install off mimics Reading App Builder exiting 0 without putting that tool in
            // Bloom's folder, e.g. because it found one in C:\sdk (BL-16943).
            public bool InstallSdksCreatesJdk { get; set; } = true;
            public bool InstallSdksCreatesAndroidSdk { get; set; } = true;
            public List<string> InstallSdksOutputLines { get; } = new List<string>();

            // When set, the simulated -install-sdks-if-needed command then fails with this, as
            // RunProcess does when RAB exits non-zero (e.g. a download failed while offline).
            public Exception InstallSdksFailure { get; set; }
            public RabAdbConnectedDevice ConnectedDeviceToReturn { get; set; } =
                new RabAdbConnectedDevice
                {
                    Serial = "38300DLJH007PN",
                    Model = "Pixel_8",
                    Device = "shiba",
                    Product = "shiba",
                };

            internal override RabWorkspacePaths GetPaths()
            {
                return _paths;
            }

            internal override string GetAppName()
            {
                return _appName;
            }

            internal override string GetPackageName()
            {
                return MakeDefaultPackageName("stories", null);
            }

            private string GetAppSlug()
            {
                return MakeProjectSlug(_appName);
            }

            internal override IEnumerable<RabTrackedBookInfo> GetCollectionBooksForSizeEstimates()
            {
                return _trackedBooks.Select(book => new RabTrackedBookInfo
                {
                    BookId = book.BookId,
                    FolderPath = book.FolderPath,
                    Title = book.Title,
                });
            }

            internal override List<RabBookPublishInfo> ExportPrepareBooks(RabWorkspacePaths paths)
            {
                return ExportBooks(paths, _trackedBooks);
            }

            internal override List<RabBookPublishInfo> ExportTrackedBooks(
                RabWorkspacePaths paths,
                RabPrepareState state
            )
            {
                Assert.That(state.Books, Is.Not.Null);
                Assert.That(
                    state.Books.Select(book => book.FolderPath),
                    Is.EqualTo(_trackedBooks.Select(book => book.FolderPath))
                );
                return ExportBooks(paths, _trackedBooks, state.Books);
            }

            internal override RabProjectSupportFiles EnsureProjectSupportFiles(
                RabWorkspacePaths paths
            )
            {
                Directory.CreateDirectory(paths.ProjectAssetsRoot);
                Directory.CreateDirectory(paths.LauncherIconRoot);
                RobustFile.WriteAllText(
                    paths.AboutTextPath,
                    "Sample App\r\n\r\nCreated with Bloom."
                );

                var launcherIcons = new[] { 36, 48, 72 }
                    .Select(size =>
                    {
                        var iconPath = Path.Combine(paths.LauncherIconRoot, $"icon-{size}.png");
                        RobustFile.WriteAllBytes(iconPath, Encoding.UTF8.GetBytes($"png-{size}"));
                        return iconPath;
                    })
                    .ToArray();

                return new RabProjectSupportFiles
                {
                    AboutTextPath = paths.AboutTextPath,
                    LauncherIconPaths = launcherIcons,
                };
            }

            internal override void EnsureKeystore(string keystorePath, string password)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(keystorePath));
                RobustFile.WriteAllText(keystorePath, password);
            }

            internal override void RunRabCommand(
                IReadOnlyList<string> rabArguments,
                string workingDirectory
            )
            {
                Commands.Add(string.Join(" ", rabArguments));
                var tokens = rabArguments.ToList();

                if (tokens.Contains("-install-sdks-if-needed"))
                {
                    JavaExistsBeforeInstallSdksCommand = RobustFile.Exists(
                        GetRabJavaExecutablePath()
                    );
                    TzdbExistsBeforeInstallSdksCommand = RobustFile.Exists(
                        Path.Combine(GetRabJdkRootPath(), "lib", "tzdb.dat")
                    );
                    CreateBuildToolMarkers();
                    foreach (var line in InstallSdksOutputLines)
                        ReportProcessOutputLine(line);
                    if (InstallSdksFailure != null)
                        throw InstallSdksFailure;
                    return;
                }

                Assert.That(tokens, Does.Contain("-a"));
                Assert.That(tokens, Does.Contain("-ic"));
                Assert.That(tokens, Does.Contain("-ks"));
                Assert.That(tokens, Does.Contain("-ksp"));
                Assert.That(tokens, Does.Contain("-ka"));
                Assert.That(tokens, Does.Contain("-kap"));

                if (tokens.Contains("-new"))
                {
                    CreateAppDef(tokens);
                    ImportBooksIntoProject(
                        tokens,
                        Path.Combine(_paths.RabRoot, GetAppSlug() + ".appDef")
                    );
                    return;
                }

                if (tokens.Contains("-load"))
                    ImportBooksIntoProject(tokens, GetTokenValue(tokens, "-load"));

                if (tokens.Contains("-load") && tokens.Contains("-build"))
                {
                    EmitSimulatedBuildOutput(string.Join(" ", rabArguments));
                    if (FailNextBuild)
                    {
                        if (TruncateSafeApkOnFailedBuild)
                        {
                            // Mimic RAB being killed while writing the finished APK: the deliverable
                            // in SafeApkRoot is left truncated. The interrupted-build cleanup should
                            // delete this file this attempt rewrote.
                            Directory.CreateDirectory(_paths.SafeApkRoot);
                            RobustFile.WriteAllText(
                                Path.Combine(_paths.SafeApkRoot, GetAppSlug() + ".apk"),
                                "PK-truncated"
                            );
                        }
                        else if (CompleteSafeApkBeforeFailure)
                        {
                            // Mimic RAB finishing a complete, signed APK in SafeApkRoot and only then
                            // the build ending abnormally (e.g. a cancel that arrived a moment later);
                            // the interrupted-build cleanup must keep this usable app, not delete it.
                            CreateApk(tokens);
                        }
                        // Mimic Gradle having written an unsigned intermediate .apk under the build
                        // folder before the build failed; the interrupted-build cleanup should delete
                        // it while leaving any finished app in SafeApkRoot alone.
                        var intermediateApk = Path.Combine(
                            _paths.BuildRoot,
                            "app",
                            "build",
                            "outputs",
                            "apk",
                            "release",
                            "app-release-unsigned.apk"
                        );
                        Directory.CreateDirectory(Path.GetDirectoryName(intermediateApk));
                        RobustFile.WriteAllText(intermediateApk, "unsigned-intermediate");
                        throw new ApplicationException("cmd.exe exited with code 1.");
                    }
                    if (SkipApkOnNextBuild)
                    {
                        SkipApkOnNextBuild = false;
                        ReportProcessOutputLine(
                            "Exception in thread \"main\" java.io.UncheckedIOException: A required file for this app is missing: CharisSIL-Regular.ttf"
                        );
                        return;
                    }
                    CreateApk(tokens);
                }
            }

            // When true, the next simulated build exits normally without writing an APK, as RAB did
            // when it failed but its exit code was lost (BL-16959).
            public bool SkipApkOnNextBuild { get; set; }

            internal override string GetUserDownloadsDirectory()
            {
                return UserDownloadsDirectoryToReturn;
            }

            private void EmitSimulatedBuildOutput(string rabArguments)
            {
                foreach (
                    var line in new[]
                    {
                        "*** Building Android app ***",
                        "*** Setting paths ***",
                        "*** JDK ***",
                        "*** Android SDK ***",
                        "*** Compiling Android APK ***",
                        "> Task :mergeReleaseNativeLibs",
                        "> Task :generateReleaseResources",
                        "> Task :mergeReleaseResources",
                        "> Task :compressReleaseAssets",
                        "> Task :processReleaseResources",
                        "> Task :compileReleaseJavaWithJavac",
                        "> Task :minifyReleaseWithR8",
                        "> Task :packageRelease",
                        "> Task :assembleRelease",
                        "BUILD SUCCESSFUL in 1m 38s",
                    }
                )
                {
                    ReportProcessOutputLine(line);
                }
            }

            internal override void StartDetachedProcess(
                string fileName,
                string arguments,
                string workingDirectory,
                IReadOnlyDictionary<string, string> environmentVariables = null
            )
            {
                DetachedFileName = fileName;
                DetachedArguments = arguments;
                DetachedWorkingDirectory = workingDirectory;
                DetachedEnvironmentVariables = environmentVariables;
            }

            internal override string FindRabLauncherPath()
            {
                return RabLauncherPathToReturn;
            }

            internal override bool IsRabInstalledForPrepare()
            {
                return IsRabInstalledForPrepareResult;
            }

            // The installed Reading App Builder for Bloom version the test pretends to have. Null
            // (unknown) means Prepare never updates it, so tests don't depend on this machine's
            // real registry.
            public string InstalledRabVersionText { get; set; }

            internal override string GetInstalledRabVersionText()
            {
                return InstalledRabVersionText;
            }

            internal override string FindRabSetupInstallerPath()
            {
                return RabSetupInstallerPathToReturn;
            }

            // When set, the simulated installer download throws this (e.g. a timeout).
            public Exception DownloadFailure { get; set; }

            internal override string DownloadRabSetupInstaller()
            {
                DownloadedRabSetupInstallerPaths.Add(RabSetupInstallerDownloadPathToReturn);
                if (DownloadFailure != null)
                    throw DownloadFailure;

                if (!string.IsNullOrWhiteSpace(RabSetupInstallerDownloadPathToReturn))
                {
                    Directory.CreateDirectory(
                        Path.GetDirectoryName(RabSetupInstallerDownloadPathToReturn)
                    );
                    RobustFile.WriteAllText(
                        RabSetupInstallerDownloadPathToReturn,
                        "downloaded installer"
                    );
                }

                return RabSetupInstallerDownloadPathToReturn;
            }

            public string CallPrepareRabInstallerForLaunch(string installerPath)
            {
                return PrepareRabInstallerForLaunch(installerPath);
            }

            internal override void LaunchExternalTarget(string pathOrUrl)
            {
                ExternalTargetsStarted.Add(pathOrUrl);
                if (LaunchExternalTargetException != null)
                    throw LaunchExternalTargetException;
            }

            internal override void InstallRabFromSetup(string installerPath)
            {
                InstalledRabFromSetupPaths.Add(installerPath);
                if (LaunchExternalTargetException != null)
                    throw LaunchExternalTargetException;
                if (InstallerFailure != null)
                    throw InstallerFailure;

                IsRabInstalledForPrepareResult = true;
                InstalledRabVersionText =
                    InstalledRabVersionTextAfterInstall
                    ?? RabProjectService.kRabInstallerVersionNumber.ToString();
            }

            // The version the installed Reading App Builder reports after InstallRabFromSetup;
            // by default, the version Bloom installs.
            public string InstalledRabVersionTextAfterInstall { get; set; }

            // When set, the real download code talks to this handler instead of the network.
            public HttpMessageHandler InstallerHttpHandler { get; set; }

            internal override HttpClient CreateRabInstallerHttpClient()
            {
                return InstallerHttpHandler == null
                    ? base.CreateRabInstallerHttpClient()
                    : new HttpClient(InstallerHttpHandler, false);
            }

            // When set, the simulated installer starts but then fails with this exception, leaving
            // any installed Reading App Builder in place.
            public Exception InstallerFailure { get; set; }

            internal override string GetRabInstallerStagingDirectory()
            {
                return RabInstallerStagingDirectory ?? base.GetRabInstallerStagingDirectory();
            }

            internal override string GetRabJdkInstallFolder()
            {
                return RabJdkInstallFolder;
            }

            internal override string GetRabAndroidSdkInstallFolder()
            {
                return RabAndroidSdkInstallFolder;
            }

            internal override string GetRabAppDataFolder()
            {
                return RabAppDataFolder;
            }

            internal override bool TryBringRunningRabToFront()
            {
                TryBringRunningRabToFrontCallCount++;
                return TryBringRunningRabToFrontResult;
            }

            internal override string FindAdbPath()
            {
                return AdbPathToReturn;
            }

            internal override RabAdbConnectedDevice GetSingleConnectedDevice(string adbPath)
            {
                return ConnectedDeviceToReturn;
            }

            internal override (int ExitCode, string Output) InstallApkOnDevice(
                string adbPath,
                string deviceSerial,
                string apkPath,
                string workingDirectory
            )
            {
                InstallCommandCount++;
                if (InstallApkResults.Count > 0)
                    return InstallApkResults.Dequeue();

                return (0, string.Empty);
            }

            internal override void UninstallAppFromDevice(
                string adbPath,
                string deviceSerial,
                string packageName,
                string workingDirectory
            )
            {
                UninstallCommands.Add($"-s \"{deviceSerial}\" uninstall \"{packageName}\"");
                DuringUninstall?.Invoke();
            }

            internal override void CopyRabInstallerDownloadStream(
                Stream responseStream,
                Stream fileStream,
                long totalBytes,
                Action<long, long> reportProgress,
                CancellationToken cancellationToken
            )
            {
                if (CopyDownloadStreamOverride != null)
                {
                    CopyDownloadStreamOverride(fileStream);
                    return;
                }

                base.CopyRabInstallerDownloadStream(
                    responseStream,
                    fileStream,
                    totalBytes,
                    reportProgress,
                    cancellationToken
                );
            }

            internal override void RunProcess(
                string fileName,
                string arguments,
                string workingDirectory,
                IReadOnlyDictionary<string, string> environmentVariables = null
            )
            {
                RunProcessCommands.Add(arguments);
            }

            private void CreateBuildToolMarkers()
            {
                if (InstallSdksCreatesJdk)
                    CreateJdkMarkers();
                if (InstallSdksCreatesAndroidSdk)
                {
                    var adbPath = Path.Combine(
                        RabAndroidSdkInstallFolder,
                        "platform-tools",
                        "adb.exe"
                    );
                    Directory.CreateDirectory(Path.GetDirectoryName(adbPath));
                    RobustFile.WriteAllText(adbPath, "adb");
                }
            }

            private void CreateJdkMarkers()
            {
                var javaPath = Path.Combine(
                    RabJdkInstallFolder,
                    "zulu17.42.19-ca-jdk17.0.7-win_x64",
                    "bin",
                    "java.exe"
                );
                Directory.CreateDirectory(Path.GetDirectoryName(javaPath));
                RobustFile.WriteAllText(javaPath, "java");

                var tzdbPath = Path.Combine(
                    RabJdkInstallFolder,
                    "zulu17.42.19-ca-jdk17.0.7-win_x64",
                    "lib",
                    "tzdb.dat"
                );
                Directory.CreateDirectory(Path.GetDirectoryName(tzdbPath));
                RobustFile.WriteAllText(tzdbPath, "tzdb");
            }

            private List<RabBookPublishInfo> ExportBooks(
                RabWorkspacePaths paths,
                IEnumerable<RabBookPublishInfo> books,
                IEnumerable<RabBookPublishInfo> existingBooks = null
            )
            {
                Directory.CreateDirectory(paths.BloomPubRoot);
                var existingByFolder = (
                    existingBooks ?? Enumerable.Empty<RabBookPublishInfo>()
                ).ToDictionary(book => book.FolderPath, StringComparer.OrdinalIgnoreCase);
                var booksToExport = books.ToList();
                var bloomPubPathsToKeep = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                foreach (var book in booksToExport)
                {
                    var bloomPubPath = existingByFolder.TryGetValue(
                        book.FolderPath,
                        out var existing
                    )
                        ? existing.BloomPubPath
                        : book.BloomPubPath;
                    bloomPubPathsToKeep.Add(bloomPubPath);
                }

                foreach (
                    var existingBloomPubPath in Directory.GetFiles(paths.BloomPubRoot, "*.bloompub")
                )
                {
                    if (bloomPubPathsToKeep.Contains(existingBloomPubPath))
                        continue;

                    RobustFile.Delete(existingBloomPubPath);
                }

                return booksToExport
                    .Select(book =>
                    {
                        var bloomPubPath = existingByFolder.TryGetValue(
                            book.FolderPath,
                            out var existing
                        )
                            ? existing.BloomPubPath
                            : book.BloomPubPath;
                        if (RobustFile.Exists(bloomPubPath))
                        {
                            Progress.MessageWithoutLocalizing(
                                $"Reusing existing BloomPUB for {book.Title}..."
                            );
                        }
                        else
                        {
                            WriteBloomPub(bloomPubPath, book);
                        }
                        return new RabBookPublishInfo
                        {
                            BookId = book.BookId,
                            FolderPath = book.FolderPath,
                            Title = book.Title,
                            BloomPubPath = bloomPubPath,
                            ThumbnailFileName = RabProjectService.GetBloomPubThumbnailFileName(
                                bloomPubPath
                            ),
                        };
                    })
                    .ToList();
            }

            public Dictionary<string, string> FontsCssByFolderPath { get; } =
                new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            private void WriteBloomPub(string bloomPubPath, RabBookPublishInfo book)
            {
                BloomPubWriteCount++;
                if (RobustFile.Exists(bloomPubPath))
                    RobustFile.Delete(bloomPubPath);

                using var archive = ZipFile.Open(bloomPubPath, ZipArchiveMode.Create);
                using (var htmlWriter = new StreamWriter(archive.CreateEntry("index.htm").Open()))
                {
                    htmlWriter.Write($"<html><body>{book.Title}</body></html>");
                }

                using (
                    var thumbnailWriter = new StreamWriter(
                        archive.CreateEntry(book.ThumbnailFileName ?? "thumbnail.png").Open()
                    )
                )
                {
                    thumbnailWriter.Write("thumbnail of " + book.Title);
                }

                if (!FontsCssByFolderPath.TryGetValue(book.FolderPath, out var fontsCss))
                    return;

                using (var cssWriter = new StreamWriter(archive.CreateEntry("fonts.css").Open()))
                {
                    cssWriter.Write(fontsCss);
                }

                foreach (Match match in Regex.Matches(fontsCss, @"url\('(?<file>[^']+)'\)"))
                {
                    var fileName = match.Groups["file"].Value;
                    if (string.IsNullOrWhiteSpace(fileName))
                        continue;

                    using var fontWriter = new StreamWriter(archive.CreateEntry(fileName).Open());
                    fontWriter.Write("font-data");
                }
            }

            private void CreateAppDef(IReadOnlyList<string> tokens)
            {
                var appName = GetTokenValue(tokens, "-n");
                var keystorePath = GetTokenValue(tokens, "-ks");
                var keystorePassword = GetTokenValue(tokens, "-ksp");
                var alias = GetTokenValue(tokens, "-ka");
                var aliasPassword = GetTokenValue(tokens, "-kap");
                var appDefPath = Path.Combine(_paths.RabRoot, GetAppSlug() + ".appDef");

                var project = new XDocument(
                    new XElement(
                        "app-definition",
                        new XAttribute("type", "RAB"),
                        new XAttribute("program-version", "13.4"),
                        new XElement("project-name", GetAppSlug()),
                        new XElement("app-name", new XAttribute("lang", "default"), appName),
                        new XElement("package", GetTokenValue(tokens, "-p")),
                        new XElement(
                            "signing",
                            new XElement("keystore", keystorePath),
                            new XElement("keystore-password", keystorePassword),
                            new XElement("alias", alias),
                            new XElement("alias-password", aliasPassword)
                        ),
                        new XElement(
                            "books",
                            new XAttribute("id", "C01"),
                            new XElement("book-collection-name", "Main Collection")
                        )
                    )
                );

                project.Save(appDefPath);
            }

            private void CreateApk(IReadOnlyList<string> tokens)
            {
                var appDefPath = GetTokenValue(tokens, "-load");
                Assert.That(appDefPath, Is.Not.Null);
                Assert.That(RobustFile.Exists(appDefPath), Is.True);
                var project = RabAppProject.Load(appDefPath);

                var apkOutputRoot = GetRabProjectPathValue(tokens, "apk.output") ?? _paths.ApkRoot;
                Directory.CreateDirectory(apkOutputRoot);
                var apkPath = Path.Combine(apkOutputRoot, GetAppSlug() + ".apk");
                if (RobustFile.Exists(apkPath))
                    RobustFile.Delete(apkPath);

                using (var archive = ZipFile.Open(apkPath, ZipArchiveMode.Create))
                {
                    var manifest = archive.CreateEntry("AndroidManifest.xml");
                    using (var writer = new StreamWriter(manifest.Open()))
                    {
                        writer.Write("<manifest package=\"" + project.PackageName + "\" />");
                    }

                    foreach (var book in _trackedBooks)
                    {
                        var entry = archive.CreateEntry(
                            $"assets/{Path.GetFileName(book.BloomPubPath)}"
                        );
                        using var sourceStream = File.OpenRead(book.BloomPubPath);
                        using var destinationStream = entry.Open();
                        sourceStream.CopyTo(destinationStream);
                    }

                    var projectDataRoot = Path.Combine(
                        Path.GetDirectoryName(appDefPath),
                        Path.GetFileNameWithoutExtension(appDefPath) + "_data"
                    );
                    var generatedBooksRoot = Path.Combine(projectDataRoot, "books", "C01");
                    if (Directory.Exists(generatedBooksRoot))
                    {
                        foreach (
                            var generatedBookDirectory in Directory.GetDirectories(
                                generatedBooksRoot
                            )
                        )
                        {
                            var entry = archive.CreateEntry(
                                $"assets/{Path.GetFileName(generatedBookDirectory)}/meta.json"
                            );
                            using var writer = new StreamWriter(entry.Open());
                            writer.Write(Path.GetFileName(generatedBookDirectory));
                        }
                    }
                }
            }

            private static string GetRabProjectPathValue(IReadOnlyList<string> tokens, string key)
            {
                foreach (var tokenValue in GetTokenValues(tokens, "-fp"))
                {
                    if (!tokenValue.StartsWith(key + "=", StringComparison.OrdinalIgnoreCase))
                        continue;

                    return tokenValue.Substring(key.Length + 1);
                }

                return null;
            }

            private void ImportBooksIntoProject(IReadOnlyList<string> tokens, string appDefPath)
            {
                var bloomPubPaths = GetTokenValues(tokens, "-b");
                if (bloomPubPaths.Count == 0)
                    return;

                var document = XDocument.Load(appDefPath);
                var booksElement = document.Root?.Element("books");
                Assert.That(booksElement, Is.Not.Null);
                var nextBookIndex = booksElement.Elements("book").Count() + 1;

                foreach (var bloomPubPath in bloomPubPaths)
                {
                    var trackedBook = _trackedBooks.First(book =>
                        string.Equals(
                            book.BloomPubPath,
                            bloomPubPath,
                            StringComparison.OrdinalIgnoreCase
                        )
                    );
                    var bookElementId = $"B{nextBookIndex:000}";
                    booksElement.Add(
                        new XElement(
                            "book",
                            new XAttribute("id", bookElementId),
                            new XAttribute("type", "bloom-player"),
                            new XAttribute("bloom", "true"),
                            new XAttribute("format", "html"),
                            new XElement("name", trackedBook.Title),
                            new XElement("font-choice", new XAttribute("type", "book-collection")),
                            new XElement("filename", "index.htm"),
                            new XElement("source", bloomPubPath),
                            new XElement(
                                "features",
                                new XAttribute("type", "book"),
                                new XElement(
                                    "feature",
                                    new XAttribute("name", "show-chapter-numbers"),
                                    new XAttribute("value", "false")
                                )
                            )
                        )
                    );
                    CreateGeneratedBookFolder(appDefPath, bookElementId, trackedBook.Title);
                    nextBookIndex++;
                }

                document.Save(appDefPath);
            }

            private static void CreateGeneratedBookFolder(
                string appDefPath,
                string bookElementId,
                string title
            )
            {
                var metaJsonPath = Path.Combine(
                    Path.GetDirectoryName(appDefPath),
                    Path.GetFileNameWithoutExtension(appDefPath) + "_data",
                    "books",
                    "C01",
                    bookElementId,
                    "bloom",
                    "meta.json"
                );
                Directory.CreateDirectory(Path.GetDirectoryName(metaJsonPath));
                RobustFile.WriteAllText(metaJsonPath, "{\"title\":\"" + title + "\"}");
            }

            private static List<string> TokenizeArguments(string arguments)
            {
                var tokens = new List<string>();
                var current = new StringBuilder();
                var inQuotes = false;

                foreach (var ch in arguments)
                {
                    if (ch == '"')
                    {
                        inQuotes = !inQuotes;
                        continue;
                    }

                    if (char.IsWhiteSpace(ch) && !inQuotes)
                    {
                        if (current.Length > 0)
                        {
                            tokens.Add(current.ToString());
                            current.Clear();
                        }

                        continue;
                    }

                    current.Append(ch);
                }

                if (current.Length > 0)
                    tokens.Add(current.ToString());

                return tokens;
            }

            private static string GetTokenValue(IReadOnlyList<string> tokens, string key)
            {
                var index = -1;
                for (var i = 0; i < tokens.Count; i++)
                {
                    if (tokens[i] == key)
                    {
                        index = i;
                        break;
                    }
                }
                Assert.That(index, Is.GreaterThanOrEqualTo(0), $"Expected argument {key}.");
                Assert.That(index + 1, Is.LessThan(tokens.Count), $"Expected value after {key}.");
                return tokens[index + 1];
            }

            private static List<string> GetTokenValues(IReadOnlyList<string> tokens, string key)
            {
                var values = new List<string>();

                for (var index = 0; index < tokens.Count - 1; index++)
                {
                    if (tokens[index] == key)
                        values.Add(tokens[index + 1]);
                }

                return values;
            }
        }

        private class ArgumentFileCapturingRabProjectService : RabProjectService
        {
            public string CapturedFileName { get; private set; }
            public string CapturedArguments { get; private set; }
            public string CapturedArgumentFileReference { get; private set; }
            public string[] CapturedArgumentFileContents { get; private set; }
            public byte[] CapturedArgumentFileBytes { get; private set; }
            public bool ArgumentFileExistsAfterRun { get; private set; }

            public ArgumentFileCapturingRabProjectService()
                : base(null, null, null, null, null) { }

            internal override string FindRabLauncherPath()
            {
                return @"C:\Program Files\SIL\Reading App Builder\rab.bat";
            }

            internal override IReadOnlyDictionary<
                string,
                string
            > GetRabProcessEnvironmentVariables()
            {
                return new Dictionary<string, string>();
            }

            internal override string GetRabArgumentFileDirectory()
            {
                return Path.Combine(AppContext.BaseDirectory, "RabArgs");
            }

            internal override void RunProcess(
                string fileName,
                string arguments,
                string workingDirectory,
                IReadOnlyDictionary<string, string> environmentVariables = null
            )
            {
                CapturedFileName = fileName;
                CapturedArguments = arguments;

                var match = Regex.Match(arguments, "-i \\\"([^\\\"]+)\\\"");
                Assert.That(
                    match.Success,
                    Is.True,
                    "Expected RunRabCommand() to launch rab.bat with -i <args file>."
                );

                CapturedArgumentFileReference = match.Groups[1].Value;
                var argumentFilePath = CapturedArgumentFileReference;
                CapturedArgumentFileBytes = File.ReadAllBytes(argumentFilePath);
                CapturedArgumentFileContents = File.ReadAllLines(argumentFilePath, Encoding.UTF8);
            }

            internal override void RunRabCommand(
                IReadOnlyList<string> rabArguments,
                string workingDirectory
            )
            {
                base.RunRabCommand(rabArguments, workingDirectory);

                var argumentFilePath = CapturedArgumentFileReference;
                ArgumentFileExistsAfterRun = RobustFile.Exists(argumentFilePath);
            }
        }

        // Runs RAB commands through the real cmd.exe process path, with a given launcher.
        private class RealProcessRabProjectService : RabProjectService
        {
            private readonly string _launcherPath;
            private readonly string _argumentFileDirectory;

            public RealProcessRabProjectService(string launcherPath, string argumentFileDirectory)
                : base(null, null, null, null, null, new ProgressSpy())
            {
                _launcherPath = launcherPath;
                _argumentFileDirectory = argumentFileDirectory;
            }

            internal override string FindRabLauncherPath()
            {
                return _launcherPath;
            }

            internal override IReadOnlyDictionary<
                string,
                string
            > GetRabProcessEnvironmentVariables()
            {
                return new Dictionary<string, string>();
            }

            internal override string GetRabArgumentFileDirectory()
            {
                return _argumentFileDirectory;
            }
        }

        private class LanguageAwareRabProjectService : RabProjectService
        {
            private readonly string _appName;

            public LanguageAwareRabProjectService(
                string appName,
                CollectionSettings collectionSettings
            )
                : base(null, null, null, collectionSettings, null, new ProgressSpy())
            {
                _appName = appName;
            }

            internal override string GetAppName()
            {
                return _appName;
            }

            public string GetPackageNameForTest()
            {
                return GetPackageName();
            }
        }

        private class RealPathRabProjectService : RabProjectService
        {
            public RealPathRabProjectService(TemporaryFolder tempFolder)
                : base(
                    new FakeCollectionModel(tempFolder, new CollectionSettings()),
                    null,
                    null,
                    new CollectionSettings(),
                    null,
                    new ProgressSpy()
                ) { }

            public RabWorkspacePaths ReadPaths()
            {
                return GetPaths();
            }
        }

        private class RegistryAwareRabProjectService : RabProjectService
        {
            private readonly string _defaultInstallDir;
            private readonly string _registryInstallDir;
            private readonly string _registryVersion;
            public string BundledIconRootToReturn { get; set; }

            public RegistryAwareRabProjectService(
                string defaultInstallDir,
                string registryInstallDir,
                string registryVersion
            )
                : base(null, null, null, null, null)
            {
                _defaultInstallDir = defaultInstallDir;
                _registryInstallDir = registryInstallDir;
                _registryVersion = registryVersion;
            }

            internal override string GetDefaultRabInstallDir()
            {
                return _defaultInstallDir;
            }

            internal override string GetRabRegistryValue(string valueName)
            {
                if (valueName == "InstallDir")
                    return _registryInstallDir;

                if (valueName == "Version")
                    return _registryVersion;

                return null;
            }

            internal override string GetBundledIconRoot()
            {
                return BundledIconRootToReturn;
            }
        }

        private class InstallerSearchRabProjectService : RabProjectService
        {
            private readonly string _userDownloadsDirectory;
            private readonly string _installerDownloadDirectory;

            public InstallerSearchRabProjectService(
                string userDownloadsDirectory,
                string installerDownloadDirectory
            )
                : base(null, null, null, null, null)
            {
                _userDownloadsDirectory = userDownloadsDirectory;
                _installerDownloadDirectory = installerDownloadDirectory;
            }

            internal override string GetUserDownloadsDirectory()
            {
                return _userDownloadsDirectory;
            }

            internal override string GetRabInstallerDownloadDirectory()
            {
                return _installerDownloadDirectory;
            }
        }
    }
}
