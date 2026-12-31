using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.Properties;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Newtonsoft.Json.Serialization;
using SIL.Extensions;
using SIL.IO;

namespace Bloom.web.controllers
{
    /// <summary>
    /// The reply to GET collection/settings for a user who may edit the settings (one who may not
    /// gets only a notAllowedMessage). The TypeScript interface ICollectionSettingsResponse in
    /// src/BloomBrowserUI/collection/collectionSettingsTypes.ts must match these classes; they
    /// are serialized with camelCase names.
    /// </summary>
    public class CollectionSettingsResponse
    {
        public CollectionSettingsValues Values;

        /// <summary>
        /// Dotted paths into Values whose change means Bloom has to restart, so the dialog can
        /// relabel its OK button and show the restart reminder.
        /// </summary>
        public string[] RestartPaths;

        /// <summary>
        /// Whether the open collection is a Team Collection (even if disconnected).
        /// </summary>
        public bool IsTeamCollection;

        /// <summary>
        /// Whether the collection holds a book downloaded from Bloom Library for editing, which
        /// must not become a Team Collection.
        /// </summary>
        public bool EditingABlorgBook;

        /// <summary>
        /// The folder the Create Team Collection dialog starts with: the user's Dropbox folder, or
        /// "" if we cannot find one.
        /// </summary>
        public string DefaultTeamCollectionFolder;

        /// <summary>
        /// Bloom's default font, sent so a language added in the dialog can show it at once.
        /// </summary>
        public string DefaultFontName;

        /// <summary>
        /// The choices for LanguagesValues.PageNumberStyle, with their names localized.
        /// </summary>
        public PageNumberStyleOption[] PageNumberStyleChoices;

        /// <summary>
        /// The front/back matter packs the collection may use; only the branding's when the
        /// branding chooses the pack.
        /// </summary>
        public XmatterPack[] XmatterPacks;

        public bool XmatterChosenByBranding;
    }

    /// <summary>
    /// A front/back matter pack, as the dialog's Style list offers it.
    /// </summary>
    public class XmatterPack
    {
        /// <summary>
        /// The pack's key, e.g. "Traditional", as FrontBackMatterValues.Xmatter holds it.
        /// </summary>
        public string Value;
        public string Label;
        public string Description;
    }

    /// <summary>
    /// A page numbering style, as the dialog's Page Numbering Style list offers it.
    /// </summary>
    public class PageNumberStyleOption
    {
        /// <summary>
        /// The style's key, e.g. "Decimal", as LanguagesValues.PageNumberStyle holds it.
        /// </summary>
        public string Value;
        public string Label;
    }

    /// <summary>
    /// Marks a value whose change means Bloom has to restart. GetRestartPaths collects them.
    /// </summary>
    [AttributeUsage(AttributeTargets.Property | AttributeTargets.Field)]
    public class RequiresRestartAttribute : Attribute { }

    /// <summary>
    /// The editable settings, grouped by the page of the dialog that shows them. Most of them
    /// are a live view of a CollectionSettings: serializing reads the collection's values, and
    /// populating from the posted JSON writes them straight back, so a simple setting is spelled
    /// out once here, as a property that reads and writes it. The languages, the subscription
    /// and the Team Collection values are the exceptions; see those properties.
    /// </summary>
    public class CollectionSettingsValues
    {
        private readonly CollectionSettings _settings;

        /// <param name="queueRenameOfCollection">called with the new folder name when a posted
        /// collection name differs from the current one; only needed when populating</param>
        public CollectionSettingsValues(
            CollectionSettings settings,
            Action<string> queueRenameOfCollection = null
        )
        {
            _settings = settings;
            Subscription = new SubscriptionValues { Code = settings.Subscription.Code ?? "" };
            TeamCollection = new TeamCollectionValues
            {
                Administrators = settings.AdministratorsDisplayString,
                CreateInFolder = "",
            };
            FrontBackMatter = new FrontBackMatterValues(settings);
            BloomLibrary = new BloomLibraryValues(settings);
            Advanced = new AdvancedValues(settings, queueRenameOfCollection);
            Experimental = new ExperimentalValues();
            ReaderTools = new ReaderToolsValues(settings);
        }

        /// <summary>
        /// The languages have to be applied together (changing one can reorder the collection's
        /// list of languages), so this one is a snapshot rather than a view: populating replaces it
        /// as a whole, and the setter applies it.
        /// </summary>
        [JsonProperty(ObjectCreationHandling = ObjectCreationHandling.Replace)]
        public LanguagesValues Languages
        {
            get => LanguagesValues.From(_settings);
            set => CollectionSettingsUpdater.ApplyLanguages(value, _settings);
        }

        /// <summary>
        /// The subscription is not written as it is read, because its rules need the bookshelf
        /// too: this is a copy of the collection's code, which populating overwrites with the
        /// posted one, and CollectionSettingsUpdater.Apply hands it to ApplySubscriptionAndBookshelf
        /// once all the values are in.
        /// </summary>
        public SubscriptionValues Subscription { get; }

        /// <summary>
        /// Like the subscription, the Team Collection values are not written as they are read:
        /// this is a copy, which populating overwrites with the posted values, and
        /// CollectionSettingsUpdater.Apply applies them once the rest of the collection is saved.
        /// </summary>
        public TeamCollectionValues TeamCollection { get; }

        public FrontBackMatterValues FrontBackMatter { get; }
        public BloomLibraryValues BloomLibrary { get; }
        public AdvancedValues Advanced { get; }
        public ExperimentalValues Experimental { get; }
        public ReaderToolsValues ReaderTools { get; }

        /// <summary>
        /// The dotted paths, as the dialog sees them, of every value marked RequiresRestart.
        /// </summary>
        public static string[] GetRestartPaths()
        {
            var paths = new List<string>();
            AddRestartPaths(typeof(CollectionSettingsValues), "", paths);
            return paths.ToArray();
        }

        private static void AddRestartPaths(Type type, string prefix, List<string> paths)
        {
            var contract = (JsonObjectContract)
                CollectionSettingsApi.kCamelCaseSettings.ContractResolver.ResolveContract(type);
            foreach (var property in contract.Properties.Where(p => !p.Ignored))
            {
                var path = prefix + property.PropertyName;
                if (
                    property
                        .AttributeProvider.GetAttributes(typeof(RequiresRestartAttribute), true)
                        .Any()
                )
                    paths.Add(path);
                else if (
                    property.PropertyType.Namespace == typeof(CollectionSettingsValues).Namespace
                )
                    AddRestartPaths(property.PropertyType, path + ".", paths);
            }
        }
    }

    /// <summary>
    /// A snapshot of the collection's languages; CollectionSettingsUpdater.ApplyLanguages
    /// applies a posted one.
    /// </summary>
    public class LanguagesValues
    {
        public LanguageValues Language1;
        public LanguageValues Language2;

        /// <summary>
        /// Null when the collection has no third language; posting null removes it.
        /// </summary>
        public LanguageValues Language3;

        /// <summary>
        /// Null when the collection has no sign language; posting null removes it.
        /// </summary>
        public SignLanguageValues SignLanguage;

        /// <summary>
        /// A non-localized key. It is for the whole collection, not one language, but it says
        /// which digits the page numbers are written in, so the dialog shows it with the languages.
        /// </summary>
        [RequiresRestart]
        public string PageNumberStyle;

        /// <summary>
        /// The languages as the collection has them now.
        /// </summary>
        public static LanguagesValues From(CollectionSettings settings)
        {
            var thirdLanguage = settings.AllLanguages[2];
            return new LanguagesValues
            {
                Language1 = LanguageValues.From(settings.AllLanguages[0]),
                Language2 = LanguageValues.From(settings.AllLanguages[1]),
                Language3 = string.IsNullOrEmpty(thirdLanguage?.Tag)
                    ? null
                    : LanguageValues.From(thirdLanguage),
                // The collection stores "no sign language" as an empty (or, if never saved,
                // null) tag; the dialog gets null instead.
                SignLanguage = string.IsNullOrEmpty(settings.SignLanguage.Tag)
                    ? null
                    : new SignLanguageValues
                    {
                        Tag = settings.SignLanguage.Tag,
                        Name = settings.SignLanguage.Name,
                        IsCustomName = settings.SignLanguage.IsCustomName,
                    },
                PageNumberStyle = settings.PageNumberStyle,
            };
        }
    }

    public class LanguageValues
    {
        [RequiresRestart]
        public string Tag;

        [RequiresRestart]
        public string Name;
        public bool IsCustomName;

        [RequiresRestart]
        public string FontName;

        [RequiresRestart]
        public bool IsRightToLeft;

        /// <summary>
        /// Goes into defaultLangStyles.css, which Bloom writes only when it loads a book, so the
        /// book open for editing would keep the old spacing without a restart (BL-17575).
        /// </summary>
        [RequiresRestart]
        public decimal LineHeight;
        public bool BreaksLinesOnlyAtSpaces;
        public int BaseUIFontSizeInPoints;

        /// <summary>
        /// One of the collection's languages as it is now.
        /// </summary>
        public static LanguageValues From(WritingSystem language)
        {
            return new LanguageValues
            {
                Tag = language.Tag,
                Name = language.Name,
                IsCustomName = language.IsCustomName,
                FontName = language.FontName,
                IsRightToLeft = language.IsRightToLeft,
                LineHeight = language.LineHeight,
                BreaksLinesOnlyAtSpaces = language.BreaksLinesOnlyAtSpaces,
                BaseUIFontSizeInPoints = language.BaseUIFontSizeInPoints,
            };
        }
    }

    /// <summary>
    /// A sign language has no font, text direction or line spacing.
    /// </summary>
    public class SignLanguageValues
    {
        [RequiresRestart]
        public string Tag;

        [RequiresRestart]
        public string Name;
        public bool IsCustomName;
    }

    /// <summary>
    /// The Front &amp; Back Matter page's values, read from and written to the collection.
    /// </summary>
    public class FrontBackMatterValues
    {
        private readonly CollectionSettings _settings;

        // The caption as the dialog was given it. The default caption is localized using the
        // collection's languages, which may already have changed by the time QrcodeCaption is set.
        private readonly string _qrcodeCaptionBeforeChanges;

        public FrontBackMatterValues(CollectionSettings settings)
        {
            _settings = settings;
            _qrcodeCaptionBeforeChanges = settings.BadgeQrCodeLabelLocalized;
        }

        /// <summary>
        /// Opening the collection makes this one the Style list offers
        /// (CollectionSettings.CheckAndFixDependencies). CollectionSettingsUpdater.Apply replaces a
        /// pack that is not available once all the values are in.
        /// </summary>
        [RequiresRestart]
        public string Xmatter
        {
            get => _settings.XMatterPackName;
            set => _settings.XMatterPackName = value;
        }

        // The QR code settings do not really need anything as drastic as a restart, but the
        // badge in every book has to be rebuilt somehow.
        [RequiresRestart]
        public bool ShowQrCode
        {
            get => _settings.ShowBlorgLanguageQrCode;
            set => _settings.ShowBlorgLanguageQrCode = value;
        }

        /// <summary>
        /// The caption on the badge's QR code. An empty BadgeQrCodeLabel means Bloom's default
        /// caption, translated for each book. The dialog is given that default filled in, so the
        /// user can tweak it, and it is stored only if changed: storing it untouched would freeze
        /// it in today's translation and language.
        /// </summary>
        [RequiresRestart]
        public string QrcodeCaption
        {
            get => _settings.BadgeQrCodeLabelLocalized;
            set
            {
                if (value != _qrcodeCaptionBeforeChanges)
                    _settings.BadgeQrCodeLabel = value;
            }
        }

        // A collection whose settings file never carried these leaves them null.
        public string Country
        {
            get => _settings.Country ?? "";
            set => _settings.Country = value;
        }
        public string Province
        {
            get => _settings.Province ?? "";
            set => _settings.Province = value;
        }
        public string District
        {
            get => _settings.District ?? "";
            set => _settings.District = value;
        }
    }

    /// <summary>
    /// The Subscription page's value.
    /// </summary>
    public class SubscriptionValues
    {
        /// <summary>
        /// The subscription code as the user typed it ("" for none). The branding, and so the
        /// look of every book, comes from it.
        /// </summary>
        [RequiresRestart]
        public string Code;
    }

    /// <summary>
    /// The Team Collection page's values.
    /// </summary>
    public class TeamCollectionValues
    {
        /// <summary>
        /// A Team Collection's administrators, separated by commas or spaces. The dialog checks
        /// them (the rules of CollectionSettings.ValidateAdministrators) before it posts them.
        /// </summary>
        [RequiresRestart]
        public string Administrators;

        /// <summary>
        /// The folder the user chose to make this collection a Team Collection in, or "" for
        /// none. The collection becomes one as it is saved.
        /// </summary>
        [RequiresRestart]
        public string CreateInFolder;
    }

    /// <summary>
    /// The Bloom Library page's values.
    /// </summary>
    public class BloomLibraryValues
    {
        private readonly CollectionSettings _settings;

        public BloomLibraryValues(CollectionSettings settings)
        {
            _settings = settings;
        }

        /// <summary>
        /// The url key of the bookshelf that books uploaded from this collection go into, or ""
        /// for none. While the subscription is expired this is "" and the collection remembers the
        /// shelf in ExpiredBookshelf; CollectionSettingsUpdater.ApplySubscriptionAndBookshelf
        /// keeps that shelf in the file when it is saved. Open books carry the bookshelf (in their
        /// body attributes and branding), so a change needs a restart.
        /// </summary>
        [RequiresRestart]
        public string DefaultBookshelf
        {
            get => _settings.DefaultBookshelf;
            set => _settings.DefaultBookshelf = value;
        }
    }

    /// <summary>
    /// The Advanced page's values.
    /// </summary>
    public class AdvancedValues
    {
        private readonly CollectionSettings _settings;
        private readonly Action<string> _queueRenameOfCollection;

        public AdvancedValues(CollectionSettings settings, Action<string> queueRenameOfCollection)
        {
            _settings = settings;
            _queueRenameOfCollection = queueRenameOfCollection;
        }

        /// <summary>
        /// AutoUpdate applies only to Windows: see https://silbloom.myjetbrains.com/youtrack/issue/BL-2317.
        /// Also, we are stranding pre-windows 10 people at 5.4.
        /// </summary>
        private static bool AutoUpdateSupportedOnThisPlatform =>
            SIL.PlatformUtilities.Platform.IsWindows && Environment.OSVersion.Version.Major >= 10;

        /// <summary>
        /// A user-level setting (Settings.Default.AutoUpdate), not part of the collection.
        /// </summary>
        public bool AutoUpdate
        {
            get => AutoUpdateSupportedOnThisPlatform && Settings.Default.AutoUpdate;
            set => Settings.Default.AutoUpdate = value && AutoUpdateSupportedOnThisPlatform;
        }

        /// <summary>
        /// Renaming moves the collection's folder, which happens as the collection reopens, so
        /// a new name is queued rather than set.
        /// </summary>
        [RequiresRestart]
        public string CollectionName
        {
            get => _settings.CollectionName;
            set
            {
                if (value != _settings.CollectionName)
                    _queueRenameOfCollection(value.SanitizeFilename('-'));
            }
        }
    }

    /// <summary>
    /// The experimental features the dialog offers, keyed by their ExperimentalFeatures token.
    /// These are user-level settings, not part of the collection.
    /// </summary>
    public class ExperimentalValues
    {
        [JsonProperty(ExperimentalFeatures.kTeamCollections)]
        [RequiresRestart]
        public bool TeamCollections
        {
            get => ExperimentalFeatures.IsFeatureEnabled(ExperimentalFeatures.kTeamCollections);
            set => ExperimentalFeatures.SetValue(ExperimentalFeatures.kTeamCollections, value);
        }

        // An open edit page fetched the table feature's status when it loaded and keeps that
        // answer (tableFeature.ts), so only a restart makes it see the new value.
        [JsonProperty(ExperimentalFeatures.kTables)]
        [RequiresRestart]
        public bool Tables
        {
            get => ExperimentalFeatures.IsFeatureEnabled(ExperimentalFeatures.kTables);
            set => ExperimentalFeatures.SetValue(ExperimentalFeatures.kTables, value);
        }

        // AiChatApi and the window ask for this only when the collection opens.
        [JsonProperty(ExperimentalFeatures.kAssistant)]
        [RequiresRestart]
        public bool Assistant
        {
            get => ExperimentalFeatures.IsFeatureEnabled(ExperimentalFeatures.kAssistant);
            set => ExperimentalFeatures.SetValue(ExperimentalFeatures.kAssistant, value);
        }
    }

    /// <summary>
    /// The two reader tools settings that describe the first language's script: its alphabet and
    /// the sentence-ending punctuation Bloom does not already know. They live in the reader tools'
    /// own file (ReaderToolsSettings-{tag}.json in the collection folder, named for the first
    /// language) beside the stages and levels, which only the Reader Setup dialog edits. Populating
    /// writes a changed value straight into that file and keeps everything else in it.
    /// </summary>
    public class ReaderToolsValues
    {
        private readonly string _settingsFilePath;

        // Null when the file is there but is not valid JSON.
        private readonly JObject _settingsFileContent;

        public ReaderToolsValues(CollectionSettings settings)
        {
            _settingsFilePath = DecodableReaderToolSettings.GetReaderToolsSettingsFilePath(
                settings
            );
            // With no file yet, show what the reader tools would start with. Nothing is written
            // unless the user changes a value.
            var json =
                DecodableReaderToolSettings.ReadSettingsFile(settings)
                ?? DecodableReaderToolSettings.GetDefaultSettingsJson(settings.Language1.Tag);
            try
            {
                _settingsFileContent = JObject.Parse(json);
            }
            catch (JsonReaderException)
            {
                // A damaged reader tools file must not keep the user out of every other
                // collection setting, so its values show as empty and the dialog does not let
                // them be edited (see IsUnreadable). SetValue refuses to write over it, since
                // that would lose the stages and levels we could not read.
            }
        }

        /// <summary>
        /// Whether the file is there but cannot be read, so the dialog must not offer its values
        /// for editing. Only the GET uses it; a posted value is ignored.
        /// </summary>
        public bool IsUnreadable => _settingsFileContent == null;

        /// <summary>
        /// The letters and letter combinations of the first language, separated by spaces. A tool
        /// that is open keeps the settings it loaded, so a change needs a restart.
        /// </summary>
        [RequiresRestart]
        public string Letters
        {
            get => GetValue("letters");
            set => SetValue("letters", value);
        }

        /// <summary>
        /// Unicode escapes (like \U0020) of characters that also end a sentence in this language.
        /// </summary>
        [RequiresRestart]
        public string SentencePunct
        {
            get => GetValue("sentencePunct");
            set => SetValue("sentencePunct", value);
        }

        private string GetValue(string key)
        {
            return (string)_settingsFileContent?[key] ?? "";
        }

        private void SetValue(string key, string value)
        {
            if (value == GetValue(key))
                return;
            if (_settingsFileContent == null)
                throw new InvalidOperationException(
                    $"Cannot save the reader tools' {key}: {_settingsFilePath} is not valid JSON."
                );
            _settingsFileContent[key] = value;
            RobustFile.WriteAllText(
                _settingsFilePath,
                _settingsFileContent.ToString(Formatting.None),
                Encoding.UTF8
            );
        }
    }

    /// <summary>
    /// The body of POST collection/settings. The dialog works out RestartRequired from the
    /// restart paths, which it needs anyway to label OK. Values stays raw JSON, because it is
    /// populated into a CollectionSettingsValues bound to the open collection.
    /// </summary>
    public class CollectionSettingsSaveRequest
    {
        public JObject Values;
        public bool RestartRequired;
    }
}
