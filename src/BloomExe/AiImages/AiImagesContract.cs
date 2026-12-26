using System.Collections.Generic;
using Bloom.web.controllers;
using Newtonsoft.Json;
using Newtonsoft.Json.Serialization;

namespace Bloom.AiImages
{
    /// <summary>
    /// What a program, usually a person's own AI, asks of the AI Image Editor without its window.
    /// It is the same JSON for the aiImages command and for external/ai-images.
    /// </summary>
    [JsonObject(NamingStrategyType = typeof(CamelCaseNamingStrategy))]
    public class AiImagesRequest
    {
        /// <summary>
        /// "tools": what can be done, and which pictures the book has.
        /// "estimate": what a run would cost. Spends nothing.
        /// "run": make the pictures. They go into the book's history, and the book stays as it is.
        /// "apply": put results of a run into the book.
        /// </summary>
        public string Action;

        public string BookFolder;

        /// <summary>For "estimate" and "run": a tool's id, as "tools" lists it.</summary>
        public string Tool;

        /// <summary>The tool's parameters that differ from its defaults.</summary>
        public Dictionary<string, string> Params;

        /// <summary>One of the tool's models, or null for the one that the window would use.</summary>
        public string Model;

        /// <summary>
        /// Which pictures, each by its file name in the book folder or by a slot's id. Null or empty
        /// means all of them.
        /// </summary>
        public List<string> Pictures;

        /// <summary>
        /// The most, in US dollars, that a run may cost. Null means
        /// <see cref="AiImageRuns.kMostWithoutApprovalUsd"/>; a higher amount says that the person
        /// has agreed to it.
        /// </summary>
        public double? MaxCostUsd;

        /// <summary>
        /// The conversation of the Assistant whose AI asks this, or null. When the person stops that AI, Bloom
        /// stops making pictures for it.
        /// </summary>
        public string Chat;

        /// <summary>For "apply": the ids of the results.</summary>
        public List<string> Results;

        /// <summary>
        /// For "apply": replace a picture even if somebody has changed it since the result was made
        /// from it. Only when the person has said so.
        /// </summary>
        public bool ReplaceChanged;
    }

    /// <summary>One picture of the book, which can show in several places.</summary>
    [JsonObject(NamingStrategyType = typeof(CamelCaseNamingStrategy))]
    public class AiImagesPicture
    {
        /// <summary>The slot that stands for this picture: the largest that shows it.</summary>
        public string Id;

        /// <summary>Its file in the book folder.</summary>
        public string File;

        /// <summary>The names of the places that show it, such as "Page 3 - Image 1".</summary>
        public List<string> Where;

        /// <summary>Those places. Their files can be several with the same content.</summary>
        internal List<AiImageEditorApi.BookImage> Slots;

        /// <summary>
        /// What each of those places shows; see AiImageRuns.GetFingerprint.
        /// </summary>
        internal string Fingerprint;
    }

    /// <summary>
    /// The answer to a request. Only what belongs to the action is present, and what the AI Image
    /// Editor itself answers (its tools, prices and results) is passed on as it came.
    /// </summary>
    [JsonObject(
        NamingStrategyType = typeof(CamelCaseNamingStrategy),
        ItemNullValueHandling = NullValueHandling.Ignore
    )]
    public class AiImagesReply
    {
        /// <summary>Why nothing, or not everything, was done. Null when all went well.</summary>
        public string Error;

        /// <summary>
        /// A word for the program that asked, when it can do something about the error:
        /// "needs-finish" (have Bloom finish the book first), "needs-lock" (lock the book first),
        /// "changed" (somebody has changed the picture since; see <see cref="AiImagesRequest.ReplaceChanged"/>) or,
        /// from the AI Image Editor,
        /// "not-connected", "over-limit", "playground" or "no-price".
        /// </summary>
        public string Reason;

        /// <summary>True when the person must do or decide something before this can work.</summary>
        [JsonProperty(DefaultValueHandling = DefaultValueHandling.Ignore)]
        public bool PersonMustAct;

        /// <summary>For "tools", "estimate" and "run": the pictures concerned.</summary>
        public List<AiImagesPicture> Pictures;

        /// <summary>For "tools", "estimate" and "run": what the AI Image Editor answered.</summary>
        public object Editor;

        /// <summary>
        /// For "run": the file of each result, by its id, also of those that were finished before a run
        /// broke off.
        /// </summary>
        public Dictionary<string, string> ResultFiles;

        /// <summary>For "apply": the places in the book that changed.</summary>
        public List<AiImagesApplied> Applied;

        /// <summary>
        /// For "apply": where the book is now. For "run", only if the book got another folder
        /// while the pictures were being made.
        /// </summary>
        public string NewBookFolder;
    }

    /// <summary>One place in the book that now shows a result.</summary>
    [JsonObject(NamingStrategyType = typeof(CamelCaseNamingStrategy))]
    public class AiImagesApplied
    {
        public string Result;

        public string Where;

        public string OldFile;

        public string NewFile;
    }
}
