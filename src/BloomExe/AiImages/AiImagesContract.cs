using System.Collections.Generic;
using Newtonsoft.Json;

namespace Bloom.AiImages
{
    /// <summary>
    /// What a program, usually a person's own AI, asks of the AI Image Editor without its window.
    /// It is the same JSON for the aiImages command and for external/ai-images.
    /// </summary>
    public class AiImagesRequest
    {
        /// <summary>
        /// "tools": what can be done, and which pictures the book has.
        /// "estimate": what a run would cost. Spends nothing.
        /// "run": make the pictures. They go into the book's history, and the book stays as it is.
        /// "apply": put results of a run into the book.
        /// </summary>
        [JsonProperty("action")]
        public string Action;

        [JsonProperty("bookFolder")]
        public string BookFolder;

        /// <summary>For "estimate" and "run": a tool's id, as "tools" lists it.</summary>
        [JsonProperty("tool")]
        public string Tool;

        /// <summary>The tool's parameters that differ from its defaults.</summary>
        [JsonProperty("params")]
        public Dictionary<string, string> Params;

        /// <summary>One of the tool's models, or null for the one that the window would use.</summary>
        [JsonProperty("model")]
        public string Model;

        /// <summary>
        /// Which pictures, each by its file name in the book folder or by a slot's id. Null or empty
        /// means all of them.
        /// </summary>
        [JsonProperty("pictures")]
        public List<string> Pictures;

        /// <summary>
        /// The most, in US dollars, that a run may cost. Null means
        /// <see cref="AiImageRuns.kMostWithoutApprovalUsd"/>; a higher amount says that the person
        /// has agreed to it.
        /// </summary>
        [JsonProperty("maxCostUsd")]
        public double? MaxCostUsd;

        /// <summary>
        /// The conversation of the AI Helper whose AI asks this, or null. When the person stops that AI, Bloom
        /// stops making pictures for it.
        /// </summary>
        [JsonProperty("chat", NullValueHandling = NullValueHandling.Ignore)]
        public string Chat;

        /// <summary>For "apply": the ids of the results.</summary>
        [JsonProperty("results")]
        public List<string> Results;

        /// <summary>
        /// For "apply": replace a picture even if somebody has changed it since the result was made
        /// from it. Only when the person has said so.
        /// </summary>
        [JsonProperty("replaceChanged")]
        public bool ReplaceChanged;
    }

    /// <summary>One picture of the book, which can show in several places.</summary>
    public class AiImagesPicture
    {
        /// <summary>The slot that stands for this picture: the largest that shows it.</summary>
        [JsonProperty("id")]
        public string Id;

        /// <summary>Its file in the book folder.</summary>
        [JsonProperty("file")]
        public string File;

        /// <summary>The names of the places that show it, such as "Page 3 - Image 1".</summary>
        [JsonProperty("where")]
        public List<string> Where;

        /// <summary>The ids of those places.</summary>
        [JsonIgnore]
        public List<string> SlotIds;

        /// <summary>The files that those places name: one, or several with the same content.</summary>
        [JsonIgnore]
        public List<string> Files;

        /// <summary>
        /// What each of those places shows, by its id; see AiImageRuns.GetFingerprint.
        /// </summary>
        [JsonIgnore]
        public Dictionary<string, string> Fingerprints;
    }

    /// <summary>
    /// The answer to a request. Only what belongs to the action is present, and what the AI Image
    /// Editor itself answers (its tools, prices and results) is passed on as it came.
    /// </summary>
    public class AiImagesReply
    {
        /// <summary>Why nothing, or not everything, was done. Null when all went well.</summary>
        [JsonProperty("error", NullValueHandling = NullValueHandling.Ignore)]
        public string Error;

        /// <summary>
        /// A word for the program that asked, when it can do something about the error:
        /// "needs-finish" (have Bloom finish the book first), "needs-lock" (lock the book first),
        /// "changed" (somebody has changed the picture since; see <see cref="AiImagesRequest.ReplaceChanged"/>) or,
        /// from the AI Image Editor,
        /// "not-connected", "over-limit", "playground" or "no-price".
        /// </summary>
        [JsonProperty("reason", NullValueHandling = NullValueHandling.Ignore)]
        public string Reason;

        /// <summary>True when the person must do or decide something before this can work.</summary>
        [JsonProperty("personMustAct", DefaultValueHandling = DefaultValueHandling.Ignore)]
        public bool PersonMustAct;

        /// <summary>For "tools", "estimate" and "run": the pictures concerned.</summary>
        [JsonProperty("pictures", NullValueHandling = NullValueHandling.Ignore)]
        public List<AiImagesPicture> Pictures;

        /// <summary>For "tools", "estimate" and "run": what the AI Image Editor answered.</summary>
        [JsonProperty("editor", NullValueHandling = NullValueHandling.Ignore)]
        public object Editor;

        /// <summary>For "run": the file of each result, by its id.</summary>
        [JsonProperty("resultFiles", NullValueHandling = NullValueHandling.Ignore)]
        public Dictionary<string, string> ResultFiles;

        /// <summary>For "apply": the places in the book that changed.</summary>
        [JsonProperty("applied", NullValueHandling = NullValueHandling.Ignore)]
        public List<AiImagesApplied> Applied;

        /// <summary>
        /// For "apply": where the book is now. For "run", only if the book got another folder
        /// while the pictures were being made.
        /// </summary>
        [JsonProperty("newBookFolder", NullValueHandling = NullValueHandling.Ignore)]
        public string NewBookFolder;
    }

    /// <summary>One place in the book that now shows a result.</summary>
    public class AiImagesApplied
    {
        [JsonProperty("result")]
        public string Result;

        [JsonProperty("where")]
        public string Where;

        [JsonProperty("oldFile")]
        public string OldFile;

        [JsonProperty("newFile")]
        public string NewFile;
    }
}
