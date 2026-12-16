using System;
using System.Collections.Generic;
using System.Dynamic;
using System.IO;
using System.Linq;
using Bloom;
using Bloom.Book;
using BloomTemp;
using Newtonsoft.Json;
using NUnit.Framework;
using SIL.Extensions;
using SIL.IO;

namespace BloomTests.Book
{
    public class AppearanceSettingsTests
    {
        [SetUp]
        public void SetupFixture() { }

        [Test]
        public void NewGetsDefaults()
        {
            var appearance = new AppearanceSettings();
            Assert.AreEqual("default", appearance.TestOnlyPropertiesAccess.cssThemeName);
        }

        [Test]
        public void NewDoesNotGetDefaultsForNulls()
        {
            var appearance = new AppearanceSettings();
            Assert.That(
                ((IDictionary<string, object>)appearance.TestOnlyPropertiesAccess).Keys,
                Does.Not.Contain("marginBox-border-color")
            );
        }

        // coverIsImage is a legacy field that BookStorage.MigrateToLevel14CoverIsImageToCustomLayout
        // removes, so this version of Bloom knows it; a field that no version of Bloom has is
        // still reported. (BL-17500)
        [TestCase("coverIsImage", false)]
        [TestCase("noSuchAppearanceField", true)]
        public void GetCssOwnPropsDeclaration_ReportsOnlyFieldsThatThisBloomDoesNotKnow(
            string field,
            bool expectReport
        )
        {
            var appearance = new AppearanceSettings();
            appearance.UpdateFromJson("{\"" + field + "\":true}");
            Assert.That(
                ((IDictionary<string, object>)appearance.TestOnlyPropertiesAccess).Keys,
                Does.Contain(field),
                "Sanity check: the field should be among the appearance properties"
            );
            NonFatalProblem.LastNonFatalProblemReported = null;

            var css = appearance.GetCssOwnPropsDeclaration();

            Assert.That(css, Does.Not.Contain(field));
            if (expectReport)
                Assert.That(
                    NonFatalProblem.LastNonFatalProblemReported,
                    Does.Contain("Unexpected field " + field)
                );
            else
                Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
        }

        [Test]
        public void GetCssOwnPropsDeclaration_HasCorrectTitleFieldsVariableValues()
        {
            var appearance = new AppearanceSettingsTest();
            // This comes from a default in the propertyDefinitions. If we switch to making the
            // default unspecified, this test will need to change.
            Assert.That(
                appearance.GetCssOwnPropsDeclaration(),
                Does.Contain($"--boolean-test-L2-show: doShow-css-will-ignore-this-and-use-default")
            );
            //appearance.Update(new { boolean-test-L2-show = false, foo = "blah" });
            appearance.UpdateFromJson("{\"boolean-test-L2-show\":false}");
            Assert.That(
                appearance.GetCssOwnPropsDeclaration(),
                Does.Contain("--boolean-test-L2-show: none;")
            );
        }

        [Test]
        public void GetCssOwnPropsDeclaration_WithBrandingAndXmatter_ProducesCorrectCss()
        {
            var appearance = new AppearanceSettingsTest();
            dynamic brandingSettings = JsonConvert.DeserializeObject<ExpandoObject>(
                @"{
  ""boolean-test-L2-show"": false,
  ""boolean-test-L3-show"": true,
  ""cover-topic-show"": false,
  ""cover-languageName-show"": false
}"
            );

            dynamic xmatterSettings = JsonConvert.DeserializeObject<ExpandoObject>(
                @"{
  ""cover-topic-show"": true
}"
            );

            var css = appearance.ToCss(
                brandingJson: brandingSettings,
                xmatterJson: xmatterSettings
            );
            var parts = css.Split(
                new[] { "/* From xmatter.json */" },
                StringSplitOptions.RemoveEmptyEntries
            );
            var xmatterCss = parts[1];
            parts = parts[0]
                .Split(new[] { "/* From branding.json */" }, StringSplitOptions.RemoveEmptyEntries);
            var brandingCss = parts[1];
            parts = parts[0]
                .Split(
                    new[] { "/* From this book's appearance settings */" },
                    StringSplitOptions.RemoveEmptyEntries
                );
            ;
            var ownCss = parts[1];

            Assert.That(
                ownCss,
                Does.Contain("--boolean-test-L2-show: doShow-css-will-ignore-this-and-use-default;")
            );
            Assert.That(ownCss, Does.Contain($"--boolean-test-L3-show: none"));

            Assert.That(brandingCss, Does.Contain($"--boolean-test-L2-show: none"));

            Assert.That(
                brandingCss,
                Does.Contain("--boolean-test-L3-show: doShow-css-will-ignore-this-and-use-default;")
            );
            Assert.That(brandingCss, Does.Contain("--cover-topic-show: none;"));

            Assert.That(
                xmatterCss,
                Does.Contain("--cover-topic-show: doShow-css-will-ignore-this-and-use-default;")
            );
        }

        [Test]
        public void ToCss_RoundedBorderTheme_LeavesPageNumberDefaultsOnPageNotPseudo()
        {
            var appearance = new AppearanceSettings();
            appearance.CssThemeName = "rounded-border-ebook";

            var css = appearance.ToCss();

            // The theme factors the Ebook* and Device* page sizes into a single :is() per
            // selector (see appearance-theme-rounded-border-ebook.css), so the page rule is
            // written once for both sizes rather than duplicated per size.
            Assert.That(
                css,
                Does.Contain(
                    ":is([class*=\"Ebook\"], [class*=\"Device\"]).numberedPage:not(\r\n        .bloom-interactive-page\r\n    ) {"
                )
            );
            Assert.That(css, Does.Contain("--pageNumber-background-color: #ffffff;"));
            Assert.That(css, Does.Contain("--pageNumber-outline-color: white;"));
            Assert.That(
                css,
                Does.Not.Contain(
                    ":is([class*=\"Ebook\"], [class*=\"Device\"]).numberedPage:not(\r\n        .bloom-interactive-page\r\n    )::after {\r\n    --pageNumber-bottom: var(--page-margin-bottom);\r\n    --pageNumber-top: unset;\r\n    --pageNumber-font-size: 11pt;\r\n    --pageNumber-border-radius: 50%;\r\n    --pageNumber-background-color: #ffffff;"
                )
            );
            Assert.That(
                css,
                Does.Not.Contain(
                    ":is([class*=\"Ebook\"], [class*=\"Device\"]).numberedPage:not(\r\n        .bloom-interactive-page\r\n    )::after {\r\n    --pageNumber-bottom: var(--page-margin-bottom);\r\n    --pageNumber-top: unset;\r\n    --pageNumber-font-size: 11pt;\r\n    --pageNumber-outline-color: white;"
                )
            );
        }

        [Test]
        public void ToCss_EdgeToEdgeTheme_LeavesPageNumberOutlineDefaultOnPageNotPseudo()
        {
            var appearance = new AppearanceSettings();
            appearance.CssThemeName = AppearanceSettings.kEdgeToEdgeThemeName;

            var css = appearance.ToCss();

            Assert.That(css, Does.Contain(".numberedPage {"));
            Assert.That(css, Does.Contain("--pageNumber-outline-color: white;"));
            Assert.That(
                css,
                Does.Not.Contain(
                    ".Device16x9Landscape.numberedPage::after {\r\n    --pageNumber-bottom: 0mm;\r\n    --pageNumber-top: unset;\r\n    --pageNumber-font-size: 11pt;\r\n    --pageNumber-outline-color: white;"
                )
            );
        }

        [Test]
        public void GetCssOwnPropsDeclaration_ItemVisibility_ChildOverrides_UsesChildValue()
        {
            var collectionAppearance = new AppearanceSettingsTest();
            collectionAppearance.UpdateFromJson("{\"boolean-test-L2-show\":false}");
            var bookAppearance = new AppearanceSettingsTest();
            bookAppearance.UpdateFromJson(
                "{\"groupsToOverrideFromParent\":[\"coverFields\"], \"boolean-test-L2-show\":true}"
            );
            Assert.IsTrue(
                bookAppearance
                    .GetCssOwnPropsDeclaration(collectionAppearance)
                    .IndexOf(
                        $"--boolean-test-L2-show: {AppearanceSettings.kDoShowValueForDisplay};",
                        StringComparison.Ordinal
                    ) > -1
            );

            bookAppearance.UpdateFromJson(
                "{\"groupsToOverrideFromParent\":[\"coverFields\"],\"boolean-test-L2-show\":false}"
            );

            Assert.IsTrue(
                bookAppearance
                    .GetCssOwnPropsDeclaration(collectionAppearance)
                    .IndexOf(
                        $"--boolean-test-L2-show: {AppearanceSettings.kHideValueForDisplay};",
                        StringComparison.Ordinal
                    ) > -1,
                bookAppearance.GetCssOwnPropsDeclaration(collectionAppearance).ToString()
            );
        }

        [Test]
        public void GetCssOwnPropsDeclaration_ItemVisibility_NoOverride_UsesParentValue()
        {
            var collectionAppearance = new AppearanceSettingsTest();

            var bookAppearance = new AppearanceSettingsTest();
            bookAppearance.UpdateFromJson(
                "{\"groupsToOverrideFromParent\":[], \"boolean-test-L2-show\":true}"
            );
            collectionAppearance.UpdateFromJson("{\"boolean-test-L2-show\":false}");
            Assert.IsTrue(
                bookAppearance
                    .GetCssOwnPropsDeclaration(collectionAppearance)
                    .IndexOf(
                        $"--boolean-test-L2-show: {AppearanceSettings.kHideValueForDisplay};",
                        StringComparison.Ordinal
                    ) > -1
            );

            collectionAppearance.UpdateFromJson("{\"boolean-test-L2-show\":true}");
            bookAppearance.UpdateFromJson(
                "{\"groupsToOverrideFromParent\":[\"some-randome-thing\"],\"boolean-test-L2-show\":false}"
            );
            Assert.IsTrue(
                bookAppearance
                    .GetCssOwnPropsDeclaration(collectionAppearance)
                    .IndexOf(
                        $"--boolean-test-L2-show: {AppearanceSettings.kDoShowValueForDisplay};",
                        StringComparison.Ordinal
                    ) > -1,
                bookAppearance.GetCssOwnPropsDeclaration(collectionAppearance).ToString()
            );
        }

        /* [Test]
        public void GetCssOwnPropsDeclaration_ItemVisibility_ChildOverridesButDoesnotHaveProperty_UsesParentValue()
        {
            // I'm leaving this empty test here just to remind us that actually if a child doesn't have a property at all, currently the code will not notice that the parent has
            // such a property, and at will not be emitted at all. This may not be sufficient for our needs, but until that is clear, this case just isn't handled.
        }
        */

        static bool MayBeIncompatible(string css)
        {
            string unused;
            return AppearanceSettings.MayBeIncompatible("test", css, out unused);
        }

        [Test]
        public void MayBeIncompatible_null_False()
        {
            Assert.IsFalse(MayBeIncompatible(null));
        }

        [Test]
        public void MayBeIncompatible_empty_False()
        {
            Assert.IsFalse(MayBeIncompatible(""));
        }

        [Test]
        public void MayBeIncompatible_NotRelatedToMarginBox_False()
        {
            Assert.IsFalse(MayBeIncompatible(".foo{ background-color:yellow}"));
        }

        [Test]
        public void MayBeIncompatible_MarginBoxLeft_True()
        {
            Assert.IsTrue(MayBeIncompatible(".marginBox{ left: 2mm}"));
            // with more spaces
            Assert.IsTrue(MayBeIncompatible(" .marginBox {\r\n left: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_MarginBoxWidth_True()
        {
            Assert.IsTrue(MayBeIncompatible(".marginBox{ width: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_PaperSizeMarginBoxTop_True()
        {
            Assert.IsTrue(MayBeIncompatible(".A4Landscape .marginBox{ top: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_PaperSizeMarginBoxHeight_True()
        {
            Assert.IsTrue(MayBeIncompatible(".A4Landscape .marginBox{ height: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_MarginBoxMargin_True()
        {
            Assert.IsTrue(MayBeIncompatible(".marginBox{ margin: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_Variables_False()
        {
            Assert.IsFalse(MayBeIncompatible(".marginBox { --page-margin-left: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_InsideMarginBoxWidth_False()
        {
            Assert.IsFalse(MayBeIncompatible(".marginBox .foo{ width: 2mm}"));
        }

        [Test]
        public void MayBeIncompatible_compatibleWithAppearanceVersion_False()
        {
            Assert.IsFalse(
                MayBeIncompatible(
                    "/*{label: \"some test\";\r\n compatibleWithAppearanceVersion: 6.0;\r\n}*/ .marginBox{ left: 2mm}"
                )
            );
        }

        [Test]
        public void ToCss_ContainsSettingsFromJson()
        {
            var settings = new AppearanceSettingsTest();
            settings.UpdateFromJson(
                @"
{
  ""cssThemeName"": ""default"",
  ""boolean-test-L2-show"": false,
  ""boolean-test-L3-show"": true,
  ""cover-topic-show"": true,
  ""cover-languageName-show"": false
}"
            );
            var css = settings.ToCss();
            var fromSettings = css.Split(
                new string[] { "/* From this book's appearance settings */" },
                StringSplitOptions.None
            )[1];
            Assert.That(fromSettings, Does.Contain("--boolean-test-L2-show: none;"));
            Assert.That(
                fromSettings,
                Does.Contain("--boolean-test-L3-show: doShow-css-will-ignore-this-and-use-default;")
            );
            Assert.That(
                fromSettings,
                Does.Contain("--cover-topic-show: doShow-css-will-ignore-this-and-use-default;")
            );
            Assert.That(fromSettings, Does.Contain("--cover-languageName-show: none;"));
        }

        [Test]
        public void ToCss_ContainsPageNumberColorOverridesFromJson()
        {
            var settings = new AppearanceSettings();
            settings.UpdateFromJson(
                @"
{
  ""cssThemeName"": ""default"",
  ""pageNumber-color"": ""#123456"",
  ""pageNumber-outline-color"": ""#FFFFFF""
}"
            );

            var css = settings.ToCss();

            Assert.That(css, Does.Contain("--pageNumber-color: #123456;"));
            Assert.That(css, Does.Contain("--pageNumber-outline-color: #FFFFFF;"));
        }

        [TestCase("left", "right", true)]
        [TestCase("automatic", "center", true)]
        [TestCase("left", "hidden", false)]
        [TestCase("hidden", "automatic", false)]
        public void PropertiesThatPlaceThingsOnThePage_PageNumberPosition_ChangesOnlyWhenShownOrHidden(
            string before,
            string after,
            bool expectSame
        )
        {
            AppearanceSettings Make(string position)
            {
                var settings = new AppearanceSettings();
                settings.UpdateFromJson(
                    $@"{{""cssThemeName"": ""default"", ""pageNumber-position"": ""{position}""}}"
                );
                return settings;
            }

            var first = Make(before);
            var second = Make(after);
            Assert.That(
                first.GetStringPropertyValueOrDefault("pageNumber-position", ""),
                Is.EqualTo(before),
                "SANITY: the settings should hold the position we gave"
            );
            Assert.That(
                first.PropertiesThatPlaceThingsOnThePage
                    == second.PropertiesThatPlaceThingsOnThePage,
                Is.EqualTo(expectSame)
            );
        }

        [Test]
        public void PropertiesThatPlaceThingsOnThePage_NewColor_DoesNotChange()
        {
            var first = new AppearanceSettings();
            first.UpdateFromJson(
                @"{""cssThemeName"": ""default"", ""cover-background-color"": ""#123456""}"
            );
            var second = new AppearanceSettings();
            second.UpdateFromJson(
                @"{""cssThemeName"": ""default"", ""cover-background-color"": ""#654321""}"
            );
            Assert.That(
                first.GetStringPropertyValueOrDefault("cover-background-color", ""),
                Is.EqualTo("#123456"),
                "SANITY: the settings should hold the color we gave"
            );
            Assert.That(
                first.PropertiesThatPlaceThingsOnThePage,
                Is.EqualTo(second.PropertiesThatPlaceThingsOnThePage)
            );
        }

        [Test]
        public void PropertiesThatPlaceThingsOnThePage_NewTheme_Changes()
        {
            var first = new AppearanceSettings();
            first.UpdateFromJson(@"{""cssThemeName"": ""default""}");
            var second = new AppearanceSettings();
            second.UpdateFromJson(@"{""cssThemeName"": ""zero-margin-ebook""}");
            Assert.That(
                first.PropertiesThatPlaceThingsOnThePage,
                Is.Not.EqualTo(second.PropertiesThatPlaceThingsOnThePage)
            );
        }

        [TestCase(@"""pageNumber-position"": ""automatic""", true)]
        [TestCase(@"""pageNumber-position"": ""left""", true)]
        [TestCase(@"""pageNumber-position"": ""center""", true)]
        [TestCase(@"""pageNumber-position"": ""right""", true)]
        [TestCase(@"""pageNumber-position"": ""hidden""", false)]
        public void ToCss_EmitsSpecialPageMargin_property_andHasCorrectPageNumberShow(
            string settingsFragment,
            bool multiplicand1Expected
        )
        {
            var settings = new AppearanceSettings();
            settings.UpdateFromJson(
                @"
{
  ""cssThemeName"": ""default"",
  "
                    + settingsFragment
                    + @"
}"
            );
            var css = settings.ToCss();
            if (multiplicand1Expected)
            {
                Assert.That(css, Does.Not.Contain("--pageNumber-show: none;"));
                Assert.That(css, Does.Contain("--pageNumber-show-multiplicand: 1;"));
            }
            else
            {
                Assert.That(css, Does.Contain("--pageNumber-show: none;"));
                // settings already has --pageNumber-show-multiplicand: 0; by default. Check that it's not being overridden
                Assert.That(css, Does.Not.Contain("--pageNumber-show-multiplicand: 1;"));
            }
        }

        [TestCase(@"""pageNumber-position"": ""automatic""", "unset", "unset")]
        [TestCase(
            @"""pageNumber-position"": ""left""",
            "calc(var(--pageNumber-side-left-inset, var(--page-margin-left)) + var(--pageNumber-full-bleed-extra-margin, 0px) + var(--pageNumber-forced-side-extra-margin, 0px))",
            "deliberately-invalid"
        )]
        [TestCase(@"""pageNumber-position"": ""center""", "0", "0")]
        [TestCase(
            @"""pageNumber-position"": ""right""",
            "deliberately-invalid",
            "calc(var(--pageNumber-side-right-inset, var(--page-margin-right)) + var(--pageNumber-full-bleed-extra-margin, 0px) + var(--pageNumber-forced-side-extra-margin, 0px))"
        )]
        [TestCase(@"""pageNumber-position"": ""hidden""", "unset", "unset")]
        // [TestCase(null, null, null)]
        public void ToCss_SetsRelevantPageNumberPositionOverrides(
            string settingsFragment,
            string expectedLeftMargin,
            string expectedRightMargin
        )
        {
            var settings = new AppearanceSettings();
            var jsonContent = @"{""cssThemeName"": ""default""";

            if (settingsFragment != null)
            {
                jsonContent += @", " + settingsFragment;
            }

            jsonContent += @"}";

            settings.UpdateFromJson(jsonContent);
            var css = settings.ToCss();

            if (expectedLeftMargin != null)
            {
                Assert.That(
                    css,
                    Does.Contain($"--pageNumber-left-margin-override: {expectedLeftMargin};"),
                    $"Expected left margin override to be '{expectedLeftMargin}'"
                );
            }
            else
            {
                Assert.That(
                    css,
                    Does.Not.Contain("--pageNumber-left-margin-override:"),
                    "Expected no left margin override to be set"
                );
            }

            if (expectedRightMargin != null)
            {
                Assert.That(
                    css,
                    Does.Contain($"--pageNumber-right-margin-override: {expectedRightMargin};"),
                    $"Expected right margin override to be '{expectedRightMargin}'"
                );
            }
            else
            {
                Assert.That(
                    css,
                    Does.Not.Contain("--pageNumber-right-margin-override:"),
                    "Expected no right margin override to be set"
                );
            }
        }

        [TestCase(true)]
        [TestCase(false)]
        public void GetThemeAndSubstituteCss_BookHasCanvasElement_UsesLegacy(bool hasCanvasElement)
        {
            var settings = new AppearanceSettingsTest();
            var cssFilesToCheck = new[]
            {
                Tuple.Create("customBookStyles.css", ""),
                Tuple.Create("customCollectionStyles.css", ""),
            };
            var dom = hasCanvasElement
                ? new HtmlDom(
                    @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page'>
				<div class='bloom-imageContainer'>
					<div class='bloom-textOverPicture' data-bubble='"
                        + BookStorageTests.MinimalDataBubbleValue
                        + @"'/>
				</div>
			</div></body></html>"
                )
                : GetTrivialBookDom();
            var pathToCustomCss = settings.GetThemeAndSubstituteCss(cssFilesToCheck, dom);

            Assert.That(pathToCustomCss, Is.Null);
            Assert.That(
                settings.CssThemeName,
                Is.EqualTo(hasCanvasElement ? "legacy-5-6" : "default")
            );
        }

        /// <summary>
        /// A Bloom that stops while it saves appearance.json (killed, crashed, or the computer losing
        /// power) leaves on disk whatever the save had written so far, and an empty appearance.json
        /// makes the book an error book at the next start (BL-17519). The test makes a save stop
        /// just after the file that it writes was emptied, and checks that the book still has its
        /// old settings, as Bloom reads them at the next start.
        /// </summary>
        [Test]
        public void WriteToFolder_SaveThatStopsPartWay_LeavesOldSettings()
        {
            using (var tempFolder = new TemporaryFolder("WriteToFolder_SaveThatStopsPartWay"))
            {
                var folder = tempFolder.FolderPath;
                var oldSettings = new AppearanceSettings();
                oldSettings.UpdateFromJson("{\"page-margin-top\":\"15mm\"}");
                oldSettings.WriteToFolder(folder);
                var newSettings = new AppearanceSettings();
                newSettings.UpdateFromJson("{\"page-margin-top\":\"25mm\"}");
                Assert.That(newSettings.Json, Is.Not.EqualTo(oldSettings.Json));

                var writeFileText = AppearanceSettings.WriteFileText;
                AppearanceSettings.WriteFileText = (path, text) =>
                {
                    // What a write has done when its process stops part way: the file is open and
                    // emptied, and none of the text is in it yet.
                    using (File.Create(path)) { }
                    throw new IOException("the save stopped part way");
                };
                try
                {
                    Assert.Throws<IOException>(() => newSettings.WriteToFolder(folder));
                }
                finally
                {
                    AppearanceSettings.WriteFileText = writeFileText;
                }

                var settingsAtNextStart = new AppearanceSettings();
                settingsAtNextStart.UpdateFromFolder(folder);
                Assert.That(
                    settingsAtNextStart.Json,
                    Is.EqualTo(oldSettings.Json),
                    "the book keeps its old settings"
                );
                Assert.That(
                    Directory.GetFiles(folder).Select(Path.GetFileName),
                    Is.EquivalentTo(new[] { "appearance.json" }),
                    "the stopped save leaves no temporary file in the book folder"
                );
            }
        }

        [Test]
        public void WriteToFolder_ReplacesOldSettings_LeavesOnlyAppearanceJson()
        {
            using (var tempFolder = new TemporaryFolder("WriteToFolder_ReplacesOldSettings"))
            {
                var folder = tempFolder.FolderPath;
                var oldSettings = new AppearanceSettings();
                oldSettings.UpdateFromJson("{\"page-margin-top\":\"15mm\"}");
                oldSettings.WriteToFolder(folder);
                var newSettings = new AppearanceSettings();
                newSettings.UpdateFromJson("{\"page-margin-top\":\"25mm\"}");
                Assert.That(newSettings.Json, Is.Not.EqualTo(oldSettings.Json));

                newSettings.WriteToFolder(folder);

                Assert.That(
                    File.ReadAllText(AppearanceSettings.AppearanceJsonPath(folder)),
                    Is.EqualTo(newSettings.Json)
                );
                Assert.That(
                    Directory.GetFiles(folder).Select(Path.GetFileName),
                    Is.EquivalentTo(new[] { "appearance.json" })
                );
            }
        }

        public static HtmlDom GetTrivialBookDom()
        {
            return new HtmlDom(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page'>
				<div class='bloom-canvas'>
				</div>
			</div></body></html>"
            );
        }
    }

    /// <summary>
    /// Test primarily the GetThemeAndSubstituteCss method, though in the process, a good deal of
    /// the ToCss method of AppearanceSettings is also tested.
    /// </summary>
    public class GetThemeAndSubstituteCssSuccessTests
    {
        TemporaryFolder _tempFolder;
        string _bookFolder;
        AppearanceSettings _settings;
        private string _pathToCustomCss;
        AppearanceSettings _resultingAppearance;
        private string _generatedAppearanceCss;
        private string _cssOfDefaultTheme;
        private string _cssOfEbookEdgeToEdgeTheme;
        private string _cssOfSettingsObject;

        [OneTimeSetUp]
        public void OneTimeSetUp()
        {
            _tempFolder = new TemporaryFolder("GetThemeAndSubstituteCssSuccessTests");
            _bookFolder = _tempFolder.Combine("book");
            Directory.CreateDirectory(_bookFolder);
            _settings = new AppearanceSettingsTest();
            var cssFilesToCheck = new[]
            {
                Tuple.Create(
                    "customBookStyles.css",
                    AppearanceMigratorTests.cssThatTriggersEbookEdgeToEdgeTheme
                ),
                Tuple.Create(
                    "customCollectionStyles.css",
                    AppearanceMigratorTests.cssThatTriggersEbookEdgeToEdgeTheme
                ),
            };
            _pathToCustomCss = _settings.GetThemeAndSubstituteCss(
                cssFilesToCheck,
                AppearanceSettingsTests.GetTrivialBookDom()
            );
            var jsonSettings = Newtonsoft.Json.Linq.JObject.Parse("{\"page-margin-top\":\"15mm\"}");
            _settings.UpdateFromJson(jsonSettings.ToString());
            _settings.WriteToFolder(_bookFolder);
            _settings.WriteCssToFolder(_bookFolder);
            _resultingAppearance = new AppearanceSettingsTest();
            _resultingAppearance.UpdateFromFolder(_bookFolder);
            _resultingAppearance.CheckCssFilesForCompatibility(
                new[]
                {
                    cssFilesToCheck[0],
                    cssFilesToCheck[1],
                    Tuple.Create("customBookStyles2.css", RobustFile.ReadAllText(_pathToCustomCss)),
                },
                true
            );

            _generatedAppearanceCss = RobustFile.ReadAllText(
                Path.Combine(_bookFolder, "appearance.css")
            );
            var splits = _generatedAppearanceCss.Split(
                new[]
                {
                    "from the current appearance theme, 'edge-to-edge'",
                    "/* From this book's appearance settings */",
                },
                StringSplitOptions.None
            );
            _cssOfDefaultTheme = splits[0];
            _cssOfEbookEdgeToEdgeTheme = splits[1];
            _cssOfSettingsObject = splits[2];
        }

        [OneTimeTearDown]
        public void OneTimeTearDown()
        {
            _tempFolder.Dispose();
        }

        [Test]
        public void ReturnsCorrectCss()
        {
            Assert.That(
                _pathToCustomCss,
                Is.EqualTo(
                    Path.Combine(
                        AppearanceMigrator.GetFolderContainingAppearanceMigrations(),
                        "efl-ebook-1",
                        "customBookStyles.css"
                    )
                )
            );
        }

        [Test]
        public void GetsRightTheme()
        {
            Assert.That(_resultingAppearance.CssThemeName, Is.EqualTo("edge-to-edge"));
        }

        [Test]
        public void LoadsAppearanceSettings()
        {
            Assert.That(_resultingAppearance.ShouldUseAppearanceCss, Is.True);
        }

        [Test]
        public void DoesNotLoadOldCustomCss()
        {
            Assert.That(_resultingAppearance.ShouldUseCustomBookStyles, Is.False);
            Assert.That(_resultingAppearance.ShouldUseCustomCollectionStyles, Is.False);
        }

        [Test]
        public void LoadsNewCustomCss()
        {
            Assert.That(_resultingAppearance.ShouldUseCustomBookStyles2, Is.True);
        }

        [Test]
        public void UsesNewBasePage()
        {
            Assert.That(_resultingAppearance.BasePageCssName, Is.EqualTo("basePage.css"));
        }

        [Test]
        public void AppearanceCss_HasDefaultSettings()
        {
            // One that is not overridden in edge-to-edge
            AssertContainsButIgnoreWhitespace(
                _generatedAppearanceCss,
                "--cover-margin-top: var(--page-margin);"
            );
        }

        [Test]
        public void SettingsCss_DoesNotHaveSettingsWithNullDefaults()
        {
            Assert.That(_cssOfSettingsObject, Does.Not.Contain("--marginBox-border-color:"));
        }

        [Test]
        public void AppearanceCss_HasThemeSettings()
        {
            // from edge-to-edge
            Assert.That(_generatedAppearanceCss, Does.Contain("--page-margin: 3mm;"));
            Assert.That(
                _generatedAppearanceCss,
                Does.Contain(".numberedPage:not(.bloom-interactive-page)")
            );
            Assert.That(_generatedAppearanceCss, Does.Contain("--page-margin: 0mm;"));
        }

        [Test]
        public void AppearanceCss_HasMigrationSettings()
        {
            // from edge-to-edge
            Assert.That(_generatedAppearanceCss, Does.Contain("--pageNumber-show: none;"));
        }

        /// <summary>
        /// Regression test, we should never create rules in bloom books that target :root because they
        /// don't work in Bloom Player.
        /// </summary>
        [Test]
        public void AppearanceCss_HasNoRootRules()
        {
            // from edge-to-edge
            Assert.That(_generatedAppearanceCss, Does.Not.Contain(":root"));
        }

        /// <summary>
        /// The following several tests are partly to test that the order of the css is as expected:
        /// default theme, then chosen theme, then settings object.
        /// </summary>
        [Test]
        public void CssOfDefaultTheme_HasExpectedMargins()
        {
            // we expect the default settings before the theme ones
            AssertContainsButIgnoreWhitespace(_cssOfDefaultTheme, "--standard-page-margin: 12mm;");
            AssertContainsButIgnoreWhitespace(
                _cssOfDefaultTheme,
                "--page-margin: var(--standard-page-margin);"
            );
            AssertContainsButIgnoreWhitespace(
                _cssOfDefaultTheme,
                "--cover-margin-top: var(--page-margin);"
            );
            AssertContainsButIgnoreWhitespace(
                _cssOfDefaultTheme,
                @".LegalLandscape {
    --standard-page-margin: 15mm;"
            );
            AssertContainsButIgnoreWhitespace(
                _cssOfDefaultTheme,
                @".A6Landscape {
    --standard-page-margin: 10mm;"
            );
            AssertContainsButIgnoreWhitespace(
                _cssOfDefaultTheme,
                @".bloom-page[class*=""Device""] {
    --standard-page-margin: 10px;"
            );
            AssertContainsButIgnoreWhitespace(
                _cssOfDefaultTheme,
                @".Cm13Landscape {
    --standard-page-margin: 5mm;"
            );
        }

        [Test]
        public void CssOfDefaultTheme_SetsDefaultTopicVisibility()
        {
            Assert.That(
                _cssOfDefaultTheme,
                Does.Contain("--cover-topic-show: doShow-css-will-ignore-this-and-use-default")
            );
        }

        [Test]
        public void CssOfChosenTheme_OverridesMargin()
        {
            Assert.That(_generatedAppearanceCss, Does.Contain("--standard-page-margin: 12mm;"));
            Assert.That(
                _generatedAppearanceCss,
                Does.Contain(".numberedPage:not(.bloom-interactive-page)")
            );
            Assert.That(_cssOfEbookEdgeToEdgeTheme, Does.Contain("--page-margin: 0mm;"));
        }

        /// <summary>
        /// Custom CSS such as the Little Zebra customBookStyles2.css sets the per-side margins
        /// directly, so Edge to Edge must set them too, or its zero margins never apply (BL-17050).
        /// They must be in the two-class numbered-page rule: that is what makes them beat the
        /// custom CSS's single-class page-size rules (e.g. .A5Portrait), which load later.
        /// </summary>
        [Test]
        public void CssOfEdgeToEdgeTheme_OverridesPerSideMargins()
        {
            const string selector = ".numberedPage:not(.bloom-interactive-page) {";
            var start = _cssOfEbookEdgeToEdgeTheme.IndexOf(selector, StringComparison.Ordinal);
            Assert.That(
                start,
                Is.GreaterThanOrEqualTo(0),
                "Edge to Edge has no numbered-page rule"
            );
            var end = _cssOfEbookEdgeToEdgeTheme.IndexOf('}', start);
            var rule = _cssOfEbookEdgeToEdgeTheme.Substring(start, end - start);
            Assert.That(rule, Does.Contain("--page-margin: 0mm;"), "found the wrong rule");
            foreach (var side in new[] { "top", "bottom", "left", "right" })
            {
                Assert.That(rule, Does.Contain($"--page-margin-{side}: var(--page-margin);"));
            }
        }

        [Test]
        public void CssOfSettingsObject_OverridesMargin()
        {
            Assert.That(_cssOfSettingsObject, Does.Contain("--page-margin-top: 15mm;"));
        }

        [Test]
        public void CssOfSettingsObject_OverridesTitleVisibility()
        {
            // This property is only set by initialization of the AppearanceSettings object from the propertyDefinitions.
            // If we decide to support a "not specified" value, we'll need to change this test.
            Assert.That(
                _cssOfSettingsObject,
                Does.Contain("--boolean-test-L2-show: doShow-css-will-ignore-this-and-use-default")
            );
        }

        /// <summary>
        /// Helper method to remove all whitespace from CSS strings for consistent comparison
        /// </summary>
        private void AssertContainsButIgnoreWhitespace(string css, string mustContain)
        {
            var cssWithoutWhitespace = css?.Replace(" ", "").Replace("\n", "").Replace("\r", "");
            var mustContainWithoutWhitespace = mustContain
                ?.Replace(" ", "")
                .Replace("\n", "")
                .Replace("\r", "");
            Assert.That(
                cssWithoutWhitespace,
                Does.Contain(mustContainWithoutWhitespace),
                "Expected to find {0} in {1}"
            );
        }
    }
}

/// <summary>
/// A class for testing the AppearanceSettings class. It is a subclass of AppearanceSettings so that
/// we can add a couple of spurious properties to it for testing. These properties replace the cover-title-LX-show
/// properties, which we don't want to count on in testing CssDisplayVariableDef, since we are no longer counting
/// on generated variables to control visibility of those fields, and may stop generating them altogether.
/// </summary>
public class AppearanceSettingsTest : AppearanceSettings
{
    public AppearanceSettingsTest()
    {
        var testDef1 = new CssDisplayVariableDef("boolean-test-L2-show", "coverFields", true);
        var testDef2 = new CssDisplayVariableDef("boolean-test-L3-show", "coverFields", false);
        propertyDefinitions = propertyDefinitions.Concat(new[] { testDef1, testDef2 }).ToArray();
        testDef1.SetDefault(_properties);
        testDef2.SetDefault(_properties);
    }
}
