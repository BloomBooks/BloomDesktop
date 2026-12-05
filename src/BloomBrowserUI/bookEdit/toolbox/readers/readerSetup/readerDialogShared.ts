// Styling and the settings-update helper shared across the Decodable Reader setup dialog: its
// three tabs, and the smaller pieces the Decodable Stages tab is built from, each in its own
// file alongside this one.

import { css, SerializedStyles } from "@emotion/react";
import { ReaderSettings } from "../ReaderSettings";
import { cloneReaderSettings } from "./decodableStagesUtils";

/** How the dialog shows the language's own letters and words. */
export interface ILanguageFont {
    name: string;
    /**
     * The language's "Font size when displayed in tools" (Collection Settings > Languages >
     * More), in points; 0 when that setting is Auto.
     */
    toolSizeInPoints: number;
}

/** The line height of the language's letters and words at its tool size, in em. */
const kLanguageLineHeight = 1.3;

/**
 * The font of the language's own letters and words. When the language has a "Font size when
 * displayed in tools", they take that size, as they do in the tool's panel, so that a script
 * that needs a larger size stays legible. On Auto they take `autoSize`, or, without one, the
 * size of the text around them.
 */
export function languageTextStyles(
    font: ILanguageFont,
    autoSize?: string,
): SerializedStyles {
    let size = autoSize ? `font-size: ${autoSize};` : "";
    if (font.toolSizeInPoints > 0) {
        size = `font-size: ${font.toolSizeInPoints}pt; line-height: ${kLanguageLineHeight};`;
    }
    return css`
        font-family: ${font.name};
        ${size}
    `;
}

/** The side of a square letter button, in px: 46, or more when a larger letter needs it. */
export function letterButtonSide(font: ILanguageFont): number {
    const kAutoSide = 46;
    // 4/3 px per point; the letter takes a little over half the button, as 14pt does in 46px.
    const sideForSize = Math.ceil(((font.toolSizeInPoints * 4) / 3) * 1.75);
    return Math.max(kAutoSide, sideForSize);
}

/**
 * The columns of the grid of letter buttons: seven on Auto, and as many as fit when the
 * language's tool size makes the buttons larger, since seven of them would no longer fit.
 */
export function letterGridColumns(font: ILanguageFont): string {
    const count = font.toolSizeInPoints > 0 ? "auto-fill" : "7";
    return `repeat(${count}, ${letterButtonSide(font)}px)`;
}

/**
 * The height of a text box of the language's words that shows `lines` lines: `autoHeight` on
 * Auto, and enough for that many lines at the language's tool size otherwise.
 */
export function languageTextBoxHeight(
    font: ILanguageFont,
    autoHeight: string,
    lines: number,
): string {
    if (font.toolSizeInPoints > 0) {
        // One line height per line, plus the box's padding and border.
        return `calc(${lines * kLanguageLineHeight}em + 18px)`;
    }
    return autoHeight;
}

/** The grey this dialog uses for anything that is not primary content. */
export const kMutedText = "#707477";

/** Explanatory text beside or under a control: hints, counts, empty-state messages. */
export const commonTextStyles = css`
    color: ${kMutedText};
    font-size: 9pt;
`;

/** The small uppercase label that sits above a control or a section of one. */
export const commonHeaderStyles = css`
    color: ${kMutedText};
    font-size: 8pt;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
`;

/**
 * Applies a change to a clone of the settings and publishes that clone as the new draft,
 * returning it.
 *
 * It returns the clone because a caller may need to act on the new settings in the same breath,
 * while `props.settings` still holds the old ones -- React has not re-rendered yet. Two do:
 * addNewStage selects the stage it just added, and removeSelectedStage asks whether any
 * remaining stage still uses the word-list file of the stage it removed before deleting that
 * file. Handing the clone back is what lets them stay on this one path; otherwise they would
 * clone, mutate and publish by hand, and there would be two ways to change the settings.
 */
export const updateSettings = (
    props: {
        settings: ReaderSettings;
        setSettings: (value: ReaderSettings) => void;
    },
    update: (settings: ReaderSettings) => void,
): ReaderSettings => {
    const updatedSettings = cloneReaderSettings(props.settings);
    update(updatedSettings);
    props.setSettings(updatedSettings);
    return updatedSettings;
};
