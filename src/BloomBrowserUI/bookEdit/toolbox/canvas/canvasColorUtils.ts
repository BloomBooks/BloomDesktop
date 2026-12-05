import { IColorInfo } from "../../../react_components/color-picking/colorSwatch";
import { getRgbaColorStringFromColorAndOpacity } from "../../../utils/colorUtils";

export function getPersistedCanvasColor(colorInfo: IColorInfo): string {
    const firstColor = colorInfo.colors[0];
    if (colorInfo.opacity >= 1) {
        return firstColor;
    }

    return getRgbaColorStringFromColorAndOpacity(firstColor, colorInfo.opacity);
}

/**
 * The color that the Background Color picker starts with, for an element whose background is
 * `currentColor`. A fully transparent background starts the picker fully opaque, so that the user
 * can choose a color at once and lower its opacity if they want (BL-9922). `currentColor` itself
 * is left as it is, since it is the Canvas tool's state and may be one of the palette's swatches.
 */
export function getInitialBackgroundPickerColor(
    currentColor: IColorInfo,
): IColorInfo {
    if (currentColor.opacity === 0) return { ...currentColor, opacity: 1 };
    return currentColor;
}
