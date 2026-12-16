import $ from "jquery";
import axios from "axios";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

// Long-press: holding a key down in a text box shows a list of related characters to choose from
// (jquery.longpress.js), when the user has it turned on. It is a module of its own, with nothing of
// the page's editing code in it, so that unit tests can stub it out whatever order the editing
// modules (which import each other) are loaded in.

/** Give these elements long-press, if the user has it turned on. */
export function activateLongPressFor(jQuerySetOfMatchedElements) {
    const ensureLongPressPluginLoaded = async (): Promise<boolean> => {
        if (typeof $.fn.longPress === "function") {
            return true;
        }

        try {
            await import("../../lib/long-press/jquery.longpress.js");
        } catch (e) {
            console.error("Failed to import longpress plugin:", e);
            return false;
        }

        if (typeof $.fn.longPress !== "function") {
            console.error(
                "Longpress plugin import completed, but $.fn.longPress is still undefined.",
            );
            return false;
        }

        return true;
    };

    // using axios directly because we already have a catch...though not obviously better than the Bloom Api one?
    axios
        .get("/bloom/api/keyboarding/useLongpress")
        .then(async (response) => {
            if (response.data) {
                const pluginIsLoaded = await ensureLongPressPluginLoaded();
                if (!pluginIsLoaded) {
                    return;
                }

                theOneLocalizationManager
                    .asyncGetText(
                        "BookEditor.CharacterMap.Instructions",
                        "To select, use your mouse wheel or point at what you want, or press the key shown in purple. Finally, release the key that you pressed to show this list.",
                        "",
                    )
                    .done((translation) => {
                        jQuerySetOfMatchedElements.longPress({
                            instructions:
                                "<div class='instructions'>" +
                                translation +
                                "</div>",
                        });
                    });
            } else {
                console.log("Longpress disabled");
            }
        })
        .catch((e) => console.log("useLongpress query failed:" + e));
}

/**
 * True when long-press is attached to this text box, so that holding a letter down in it offers
 * the letter's special characters. activateLongPressFor attaches it only after Bloom has answered
 * two requests, and nothing on the page shows when it has. For the e2e suite, which waits on this
 * before it holds a key down.
 */
export function isLongPressAttachedTo(element: Element): boolean {
    // The name the plugin keeps its instance under: "plugin_" + pluginName in jquery.longpress.js.
    return $.data(element, "plugin_longPress") !== undefined;
}
