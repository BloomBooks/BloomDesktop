import { css, Global } from "@emotion/react";
import * as React from "react";
import { renderRootSync } from "../../utils/reactRender";
import { useCallback, useEffect, useRef, useState } from "react";
import { getWorkspaceBundleExports } from "../../bookEdit/js/workspaceFrames";
import { ThemeProvider, StyledEngineProvider } from "@mui/material/styles";
import { lightTheme } from "../../bloomMaterialUITheme";
import { get, postJson } from "../../utils/bloomApi";
import ColorPicker from "./colorPicker";
import tinycolor from "tinycolor2";
import { IColorInfo, normalizeColorInfoColorsAsHex } from "./colorSwatch";
import { getRgbaColorStringFromColorAndOpacity } from "../../utils/colorUtils";
import {
    BloomPalette,
    getColorInfoFromSpecialNameOrColorString,
    getDefaultColorsFromPalette,
    getSpecialColorName,
} from "./bloomPalette";
import {
    BloomDialog,
    DialogBottomButtons,
    DialogMiddle,
    DialogTitle,
} from "../BloomDialog/BloomDialog";
import {
    DialogCancelButton,
    DialogOkButton,
} from "../BloomDialog/commonDialogComponents";

// These helpers don't depend on component state/props; keeping them outside avoids hook-deps issues.
const colorFilter = (
    color: IColorInfo,
    transparency?: boolean,
    noGradientSwatches?: boolean,
): boolean => {
    if (!transparency && color.opacity !== 1) {
        return true;
    }
    if (noGradientSwatches && color.colors.length > 1) {
        return true;
    }
    return false;
};

const colorCompareFunc =
    (colorA: IColorInfo) =>
    (colorB: IColorInfo): boolean => {
        if (colorB.colors.length !== colorA.colors.length) {
            return false; // One is a gradient and the other is not.
        }
        if (colorA.colors.length > 1) {
            // In the case of both being gradients, check the second color first.
            const gradientAColor2 = tinycolor(colorA.colors[1]);
            const gradientBColor2 = tinycolor(colorB.colors[1]);
            if (gradientAColor2.toHex() !== gradientBColor2.toHex()) {
                return false;
            }
        }
        const gradientAColor1 = tinycolor(colorA.colors[0]);
        const gradientBColor1 = tinycolor(colorB.colors[0]);
        return (
            gradientAColor1.toHex() === gradientBColor1.toHex() &&
            colorA.opacity === colorB.opacity
        );
    };

const isColorInThisArray = (color: IColorInfo, arrayOfColors: IColorInfo[]) =>
    !!arrayOfColors.find(colorCompareFunc(color));

export interface IColorPickerDialogProps {
    open?: boolean;
    close?: (result: DialogResult) => void;
    localizedTitle: string;
    transparency?: boolean;
    noGradientSwatches?: boolean;
    initialColor: IColorInfo;
    // Either one of Bloom's palettes, to which the collection adds the colors that the user chooses, or just these colors.
    palette: BloomPalette | IColorInfo[];
    isForCanvasElement?: boolean;
    onChange: (color: IColorInfo) => void;
    onChangeComplete?: (color: IColorInfo) => void;
    onDefaultClick?: () => void;
    onInputFocus: (input: HTMLElement) => void;
    includeDefault?: boolean;
    defaultButtonLabel?: string;
    //defaultColor?: IColorInfo; eventually we'll need this
}

const getPaletteColors = (
    palette: IColorPickerDialogProps["palette"],
): IColorInfo[] =>
    Array.isArray(palette) ? palette : getDefaultColorsFromPalette(palette);

let externalSetOpen: React.Dispatch<React.SetStateAction<boolean>> = () => {};

const ColorPickerDialog: React.FC<IColorPickerDialogProps> = (props) => {
    const MAX_SWATCHES = 21;
    const [open, setOpen] = useState(
        props.open === undefined ? true : props.open,
    );
    const [currentColor, setCurrentColor] = useState(props.initialColor);
    const [eyedropperActive, setEyedropperActive] = useState(false);

    // Use a content-based key so we don't treat a new object reference with the
    // same values as a meaningful change (important for callers that compute
    // initialColor inline).
    const initialColorKey =
        props.initialColor.colors.join("|") + "|" + props.initialColor.opacity;

    const [swatchColorArray, setSwatchColorArray] = useState(
        getPaletteColors(props.palette),
    );

    externalSetOpen = setOpen;
    const dlgRef = useRef<HTMLDivElement>(null);

    // We come to here on opening to add colors already in the book and we come here on closing to see
    // if our new current color needs to be added to our array.
    // Enhance: What if the number of distinct colors already used in the book that we get back, plus the number
    // of other default colors is more than will fit in our array (current 21)? When we get colors from the book,
    // we should maybe start with the current page, to give them a better chance of being included in the picker.
    const addNewColorsToArrayIfNecessary = useCallback(
        (newColors: IColorInfo[]) => {
            // Every time we reference the current swatchColorArray inside
            // this setter, we must use previousSwatchColorArray.
            // Otherwise, we add to a stale array.
            setSwatchColorArray((previousSwatchColorArray) => {
                const newColorsAdded: IColorInfo[] = [];
                const lengthBefore = previousSwatchColorArray.length;
                let numberToDelete = 0;
                // CustomColorPicker is going to filter these colors out anyway.
                let numberToSkip = previousSwatchColorArray.filter((color) =>
                    colorFilter(
                        color,
                        props.transparency,
                        props.noGradientSwatches,
                    ),
                ).length;
                newColors.forEach((newColor) => {
                    if (
                        isColorInThisArray(newColor, previousSwatchColorArray)
                    ) {
                        return; // This one is already in our array of swatch colors
                    }
                    if (isColorInThisArray(newColor, newColorsAdded)) {
                        return; // We don't need to add the same color more than once!
                    }
                    // At first I wanted to do this filtering outside the loop, but some of them might be pre-filtered
                    // by the above two conditions.
                    if (
                        colorFilter(
                            newColor,
                            props.transparency,
                            props.noGradientSwatches,
                        )
                    ) {
                        numberToSkip++;
                    }
                    if (
                        lengthBefore + newColorsAdded.length + 1 >
                        MAX_SWATCHES + numberToSkip
                    ) {
                        numberToDelete++;
                    }
                    newColorsAdded.unshift(newColor); // add newColor to the beginning of the array.
                });
                const newSwatchColorArray = previousSwatchColorArray.slice(); // Get a new array copy of the old (a different reference)
                if (numberToDelete > 0) {
                    // Remove 'numberToDelete' swatches from oldest custom swatches
                    const defaultNumber = getPaletteColors(
                        props.palette,
                    ).length;
                    const indexToRemove =
                        previousSwatchColorArray.length -
                        defaultNumber -
                        numberToDelete;
                    if (indexToRemove >= 0) {
                        newSwatchColorArray.splice(
                            indexToRemove,
                            numberToDelete,
                        );
                    } else {
                        const excess = indexToRemove * -1; // index went negative; excess is absolute value
                        newSwatchColorArray.splice(0, numberToDelete - excess);
                        newColorsAdded.splice(
                            newColorsAdded.length - excess,
                            excess,
                        );
                    }
                }
                const result = newColorsAdded.concat(newSwatchColorArray);
                //console.log(result);
                return result;
            });
        },
        [props.noGradientSwatches, props.palette, props.transparency],
    );

    // When the dialog is (re)opened, initialize swatches and currentColor.
    // We depend on initialColorKey rather than props.initialColor to avoid resetting the UI
    // if a caller passes a new object reference with the same color values on each render.
    useEffect(() => {
        if (props.open || open) {
            const addCustomColors = (endpoint: string): void => {
                get(endpoint, (result) => {
                    const jsonArray = result.data;
                    if (!jsonArray.map) {
                        return; // this means the conversion string -> JSON didn't work. Bad JSON?
                    }
                    const customColors =
                        convertJsonColorArrayToColorInfos(jsonArray);
                    addNewColorsToArrayIfNecessary(customColors);
                });
            };

            setSwatchColorArray(getPaletteColors(props.palette));
            if (!Array.isArray(props.palette))
                addCustomColors(
                    `settings/getCustomPaletteColors?palette=${props.palette}`,
                );
            // Before we introduced the concept of a custom palette (BL-11433),
            // the canvas element tool color pickers would display all colors currently in
            // use in any canvas elements in the book. Rather than try some fancy migration,
            // we just continue to display those along with the custom palette colors.
            // Thus, users won't see colors disappear from their pickers.
            if (props.isForCanvasElement)
                addCustomColors("editView/getColorsUsedInBookCanvasElements");
            setCurrentColor(props.initialColor);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        open,
        props.open,
        props.palette,
        props.isForCanvasElement,
        initialColorKey,
        addNewColorsToArrayIfNecessary,
    ]);

    const onInputFocus = props.onInputFocus;

    // Install focus listeners on inputs so the client can restore focus when canvas updates steal it;
    // this effect is necessary because the inputs live in the rendered DOM, not in React props/state,
    // and we want the listener to stay aligned with the latest onInputFocus callback.
    useEffect(() => {
        const parent = dlgRef.current;
        if (!parent) {
            return;
        }

        const focusFunc = (ev: FocusEvent) => {
            onInputFocus(ev.currentTarget as HTMLElement);
        };

        // When we make incremental color changes while editing one of these inputs,
        // the process of applying the changed color to the canvas element moves the focus
        // to the canvas element. This makes it painfully necessary to click back in the input
        // box after each keystroke. This code arranges that when one of our inputs gets
        // focused, we pass that information to our client, which uses it to refocus
        // the appropriate control once things stabilize in the canvas element.
        const inputs = Array.from(parent.getElementsByTagName("input"));
        inputs.forEach((input) => input.addEventListener("focus", focusFunc));

        // In addition to this cleanup, I feel as if we should be doing something like
        // calling props.onInputFocus(null) when the input is no longer focused.
        // This is not easy. We can't simply add an onBlur; the reason for keeping track
        // of the focused input is that focus is being undesirably moved away and we want
        // to put it back. Also, we may have moved focus to another input and already
        // updated input focus to point to that. An onblur with a time delay is conceivable,
        // but it's hard to know what delay.
        // In any case, I don't think it's actually necessary. The focus is only put back
        // to an element passed to onInputFocus as a result of the dialog sending a color change.
        // Once the dialog closes (which it will if anything outside is clicked), it won't be
        // sending color changes so nothing will be done with the input focus. And there is
        // nothing else to focus inside the dialog (unless conceivably the direct manipulation
        // controls might be focused for accessibility? But someone who prefers keyboard is
        // much more likely to want to type into the boxes.)
        // If somehow something messes with color some other way, well, if the dialog is not
        // open I'm pretty sure the system won't set focus to one of its controls.
        return () => {
            const inputs = Array.from(parent!.getElementsByTagName("input"));
            inputs.forEach((input) =>
                input.removeEventListener("focus", focusFunc),
            );
        };
    }, [onInputFocus]);

    const convertJsonColorArrayToColorInfos = (
        jsonArray: IColorInfo[],
    ): IColorInfo[] => {
        return jsonArray.map((colorInfo: IColorInfo) => {
            const colorArray = colorInfo.colors;
            // check for a special color or gradient
            let colorKey = getSpecialColorName(colorArray);
            if (!colorKey) {
                // Not a gradient or other "known" color, so there'll only be one color.
                colorKey = colorArray[0];
                if (colorInfo.opacity !== 1) {
                    // The colorInfo may have been saved as a 6-digit hex with opacity only in the opacity field.
                    // But later code assumes that colors with opacity are in rgba format.
                    colorKey = getRgbaColorStringFromColorAndOpacity(
                        colorKey,
                        colorInfo.opacity,
                    );
                }
            }
            return getColorInfoFromSpecialNameOrColorString(colorKey);
        });
    };

    const onClose = (result: DialogResult) => {
        setOpen(false);
        if (result === DialogResult.Cancel) {
            props.onChange(props.initialColor);
            props.onChangeComplete?.(props.initialColor);
            setCurrentColor(props.initialColor);
        } else {
            if (
                !Array.isArray(props.palette) &&
                !isColorInCurrentSwatchColorArray(currentColor)
            ) {
                // Normalize a copy: when nothing was picked, currentColor is still the caller's
                // own initialColor object, which the caller goes on using (the Canvas tool gives
                // it back to Cancel the next time the dialog opens).
                const paletteColor: IColorInfo = {
                    ...currentColor,
                    colors: [...currentColor.colors],
                };
                normalizeColorInfoColorsAsHex(paletteColor);
                postJson(
                    `settings/addCustomPaletteColor?palette=${props.palette}`,
                    paletteColor,
                );
                addNewColorsToArrayIfNecessary([paletteColor]);
            }
        }
        if (props.close) {
            props.close(result);
        }
    };

    const isColorInCurrentSwatchColorArray = (color: IColorInfo): boolean =>
        isColorInThisArray(color, swatchColorArray);

    const handleOnChange = (color: IColorInfo) => {
        const clonedColor: IColorInfo = {
            ...color,
            colors: [...color.colors],
        };
        setCurrentColor(clonedColor);
        props.onChange(clonedColor);
    };

    const handleOnChangeComplete = (color: IColorInfo) => {
        const clonedColor: IColorInfo = {
            ...color,
            colors: [...color.colors],
        };
        props.onChangeComplete?.(clonedColor);
    };

    const dialogOpen = props.open === undefined ? open : props.open;

    // The color picker often opens from inside another dialog. MUI renders that
    // outer backdrop outside the nested dialog tree, so we suppress it at the body
    // level while keeping this dialog's own invisible backdrop for outside-click handling.
    useEffect(() => {
        if (!dialogOpen) {
            return;
        }
        document.body.classList.add("bloom-hide-color-picker-backdrop");
        return () => {
            document.body.classList.remove("bloom-hide-color-picker-backdrop");
        };
    }, [dialogOpen]);

    return (
        <StyledEngineProvider injectFirst>
            <ThemeProvider theme={lightTheme}>
                <Global
                    styles={css`
                        .bloom-hide-color-picker-backdrop .MuiBackdrop-root {
                            background-color: transparent !important;
                        }
                    `}
                />
                <BloomDialog
                    className="bloomModalDialog"
                    css={css`
                        z-index: 60001; // dialogZIndexPlusOne (yuck!)
                        .MuiBackdrop-root {
                            // Keep the backdrop transparent so native eyedropper sampling sees the real page color.
                            background-color: transparent !important;
                        }
                        .MuiDialog-paperScrollPaper {
                            max-height: unset;
                        }
                        overflow-y: unset !important; // something from bloomModalDialog that we don't want
                        .MuiDialogActions-spacing {
                            padding: 10px 14px 10px 10px; // maintain same spacing all around dialog content and between header/footer
                        }
                    `}
                    BackdropProps={{
                        invisible: true,
                    }}
                    slotProps={{
                        backdrop: {
                            invisible: true,
                        },
                    }}
                    open={dialogOpen}
                    ref={dlgRef}
                    onClose={(
                        _event,
                        reason: "backdropClick" | "escapeKeyDown",
                    ) => {
                        if (eyedropperActive) {
                            return;
                        }
                        if (reason === "backdropClick") {
                            onClose(DialogResult.OK);
                            return;
                        }
                        if (reason === "escapeKeyDown")
                            onClose(DialogResult.Cancel);
                    }}
                >
                    <DialogTitle
                        title={props.localizedTitle}
                        css={css`
                            text-align: center;
                            padding: 14px 24px; // maintain same spacing all around dialog content
                        `}
                    />
                    <DialogMiddle>
                        <ColorPicker
                            onChange={handleOnChange}
                            onChangeComplete={handleOnChangeComplete}
                            currentColor={currentColor}
                            swatchColors={swatchColorArray}
                            transparency={props.transparency}
                            noGradientSwatches={props.noGradientSwatches}
                            includeDefault={props.includeDefault}
                            onDefaultClick={props.onDefaultClick}
                            onEyedropperActiveChange={setEyedropperActive}
                            defaultButtonLabel={props.defaultButtonLabel}
                            //defaultColor={props.defaultColor}
                        />
                    </DialogMiddle>
                    <DialogBottomButtons>
                        <DialogOkButton
                            enabled={true}
                            default={true}
                            onClick={() => onClose(DialogResult.OK)}
                        />
                        <DialogCancelButton
                            default={false}
                            onClick_DEPRECATED={() =>
                                onClose(DialogResult.Cancel)
                            }
                        />
                    </DialogBottomButtons>
                </BloomDialog>
            </ThemeProvider>
        </StyledEngineProvider>
    );
};

export enum DialogResult {
    OK,
    Cancel,
}

export const showColorPickerDialog = (
    props: IColorPickerDialogProps,
    container?: Element | null,
) => {
    doRender(props, container);
    externalSetOpen(true);
};

export const hideColorPickerDialog = () => {
    externalSetOpen(false);
};

const doRender = (
    props: IColorPickerDialogProps,
    container?: Element | null,
) => {
    let modalContainer;
    if (container) modalContainer = container;
    else modalContainer = getWorkspaceBundleExports().getModalDialogContainer();
    try {
        renderRootSync(<ColorPickerDialog {...props} />, modalContainer);
    } catch (error) {
        console.error(error);
    }
};

// The following interface and function provide a simpler interface to the color
// choose dialog which doesn't depend on IColorInfo.
export interface ISimpleColorPickerDialogProps {
    localizedTitle: string;
    transparency?: boolean;
    initialColor: string;
    palette: BloomPalette;
    onChange: (color: string) => void;
    onInputFocus: (input: HTMLElement) => void;
    container?: Element;
}

export const showSimpleColorPickerDialog = (
    props: ISimpleColorPickerDialogProps,
) => {
    const fullProps: IColorPickerDialogProps = {
        localizedTitle: props.localizedTitle,
        transparency: props.transparency,
        noGradientSwatches: true,
        initialColor: getColorInfoFromSpecialNameOrColorString(
            props.initialColor,
        ),
        palette: props.palette,
        onChange: (color: IColorInfo) =>
            props.onChange(getColorStringFromColorInfo(color)),
        onInputFocus: props.onInputFocus,
    };
    showColorPickerDialog(fullProps, props.container);
};

/** The CSS color of a color that is not a gradient. */
export const getColorStringFromColorInfo = (color: IColorInfo): string => {
    const firstColor = color.colors[0];
    if (color.opacity === 1) {
        return firstColor;
    }
    return getRgbaColorStringFromColorAndOpacity(firstColor, color.opacity);
};

export interface IColorDisplayButtonProps {
    // This is slightly more than an initial color. The button will change color
    // independently of this to follow the state of the color picker dialog;
    // but if the client re-renders with a DIFFERENT initialColor, the button
    // will change to match.
    initialColor: string;
    localizedTitle: string;
    transparency: boolean;
    width?: number;
    disabled?: boolean;
    // When true, onChange is not called for every step of a drag in the picker, only when
    // the picker reports a change "complete". For the saturation, hue and alpha sliders that
    // means react-color's onChangeComplete, which is a 100ms debounce, not a mouse-up: a drag
    // that pauses still calls onChange before the button is released. So this reduces how
    // often onChange is called during a drag; it does not hold every change until the end.
    deferOnChangeUntilComplete?: boolean;
    onClose: (result: DialogResult, newColor: string) => void;
    onChange?: (newColor: string) => void;
    onColorPickerVisibilityChanged?: (open: boolean) => void;
    palette: BloomPalette;
}

export const ColorDisplayButton: React.FC<IColorDisplayButtonProps> = (
    props,
) => {
    const onColorPickerVisibilityChanged = props.onColorPickerVisibilityChanged;
    const deferOnChangeUntilComplete = props.deferOnChangeUntilComplete;
    const onChange = props.onChange;
    const [dialogOpen, setDialogOpen] = useState(false);
    const [colorAtDialogOpen, setColorAtDialogOpen] = useState(
        props.initialColor,
    );
    const [currentButtonColor, setCurrentButtonColor] = useState(
        props.initialColor,
    );
    const widthString = props.width ? `width: ${props.width}px;` : "";

    const initialColorInfo = React.useMemo(
        () =>
            getColorInfoFromSpecialNameOrColorString(
                dialogOpen ? colorAtDialogOpen : props.initialColor,
            ),
        [props.initialColor, dialogOpen, colorAtDialogOpen],
    );

    const handleDialogChange = React.useCallback(
        (color: IColorInfo) => {
            const newColor = getColorStringFromColorInfo(color);
            setCurrentButtonColor(newColor);
            if (!deferOnChangeUntilComplete && onChange) {
                onChange(newColor);
            }
        },
        [deferOnChangeUntilComplete, onChange],
    );

    const handleDialogChangeComplete = React.useCallback(
        (color: IColorInfo) => {
            const newColor = getColorStringFromColorInfo(color);
            setCurrentButtonColor(newColor);
            if (onChange) {
                onChange(newColor);
            }
        },
        [onChange],
    );

    useEffect(() => {
        if (currentButtonColor !== props.initialColor) {
            setCurrentButtonColor(props.initialColor);
        }
        // If the client changes the initial color, it should take effect.
        // Otherwise, it can follow what's going on in the dialog.
        // (For this to work, in defiance of lint, we MUST NOT put currentButtonColor
        // in the dependencies list; we want it NOT to get reset when something
        // other than a new props value changes it. )
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.initialColor]);

    // Clean up the visibility-changed callback when the component unmounts so the parent
    // dialog is not left permanently hidden if the color picker was open at unmount time.
    useEffect(() => {
        return () => {
            if (onColorPickerVisibilityChanged) {
                onColorPickerVisibilityChanged(false);
            }
        };
    }, [onColorPickerVisibilityChanged]);

    return (
        <>
            <div
                css={css`
                    position: relative;
                    height: 19px;
                    overflow: hidden;
                    border: solid 1px black;
                    padding: 2px;
                    opacity: ${props.disabled ? 0.2 : 1};
                    ${widthString}
                `}
            >
                <div
                    data-testid="color-display-button-transparency-background"
                    css={css`
                        position: absolute;
                        inset: 2px;
                        background-color: white;
                        background-image:
                            linear-gradient(
                                45deg,
                                #d0d0d0 25%,
                                transparent 25%
                            ),
                            linear-gradient(
                                -45deg,
                                #d0d0d0 25%,
                                transparent 25%
                            ),
                            linear-gradient(
                                45deg,
                                transparent 75%,
                                #d0d0d0 75%
                            ),
                            linear-gradient(
                                -45deg,
                                transparent 75%,
                                #d0d0d0 75%
                            );
                        background-position:
                            0 0,
                            0 5px,
                            5px -5px,
                            -5px 0;
                        background-size: 10px 10px;
                    `}
                />
                <div
                    data-testid="color-display-button-swatch"
                    css={css`
                        position: absolute;
                        inset: 2px;
                        background-color: ${currentButtonColor};
                    `}
                    onClick={() => {
                        if (props.disabled) return;
                        if (onColorPickerVisibilityChanged) {
                            onColorPickerVisibilityChanged(true);
                        }
                        setColorAtDialogOpen(props.initialColor);
                        setDialogOpen(true);
                    }}
                />
            </div>
            <ColorPickerDialog
                open={dialogOpen}
                close={(result: DialogResult) => {
                    setDialogOpen(false);
                    if (onColorPickerVisibilityChanged) {
                        onColorPickerVisibilityChanged(false);
                    }
                    if (result === DialogResult.Cancel) {
                        setCurrentButtonColor(colorAtDialogOpen);
                    }
                    props.onClose(
                        result,
                        result === DialogResult.OK
                            ? currentButtonColor
                            : colorAtDialogOpen,
                    );
                }}
                localizedTitle={props.localizedTitle}
                transparency={props.transparency}
                palette={props.palette}
                initialColor={initialColorInfo}
                onInputFocus={() => {}}
                onChange={handleDialogChange}
                onChangeComplete={
                    deferOnChangeUntilComplete
                        ? handleDialogChangeComplete
                        : undefined
                }
            />
        </>
    );
};
