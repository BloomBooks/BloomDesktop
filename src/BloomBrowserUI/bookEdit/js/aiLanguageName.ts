import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

// A text box holding an AI translation has a language tag with an "-x-ai" private-use part, such
// as "tum-x-senga-x-ai-alpha2". The tool that adds the translation also stores a name for that
// language in the box's data-languagetipcontent attribute, such as "✨ Senga". Bloom cannot work
// that name out for itself: its language-name lookup uses only the part of the tag before the
// first hyphen, so it would name this box "Tumbuka". So the name already stored on such a box is
// the one to show wherever Bloom names the box's language. (See BL-17156.)

// The private-use part that marks a language tag as an AI translation. PublishHelper.cs in
// BloomExe recognizes AI translations by the same fragment.
const kAiLanguageTagFragment = "-x-ai";

/**
 * The language name stored on `element` in its data-languagetipcontent attribute, if `element`
 * holds an AI translation and has a non-empty name stored; otherwise undefined.
 */
export function storedAiLanguageName(element: Element): string | undefined {
    if (!element.getAttribute("lang")?.includes(kAiLanguageTagFragment))
        return undefined;
    return element.getAttribute("data-languagetipcontent") || undefined;
}

/**
 * The name to show for the language of the text box `box`: the name stored with an AI
 * translation, else the localized name of its language tag, else the tag itself.
 */
export function languageNameForBox(box: Element): string {
    const langTag = box.getAttribute("lang") ?? "";
    return (
        storedAiLanguageName(box) ||
        theOneLocalizationManager.getLanguageName(langTag) ||
        langTag
    );
}
