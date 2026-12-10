import { css } from "@emotion/react";
import * as React from "react";
import Slider from "@mui/material/Slider";
import { Div } from "./l10nComponents";
import theOneLocalizationManager from "../lib/localizationManager/localizationManager";

// A bold label, a slider, and below it the current value in seconds (in the UI language's number
// format). By default the slider goes up to 10 seconds, in half seconds.
export const SecondsSlider: React.FunctionComponent<{
    l10nKey: string;
    label: string;
    min: number;
    max?: number;
    step?: number;
    value: number;
    onChange: (seconds: number) => void;
}> = (props) => {
    // The label names the slider for screen readers.
    const labelId = React.useId();
    return (
        <div
            css={css`
                // The label can extend well beyond the end of the slider, so we need some extra space.
                padding-right: 30px;
            `}
        >
            <Div
                id={labelId}
                l10nKey={props.l10nKey}
                css={css`
                    margin-bottom: 2px;
                    margin-top: 20px;
                    font-weight: bold;
                `}
            >
                {props.label}
            </Div>
            <div className="bgSliderWrapper">
                <Slider
                    aria-labelledby={labelId}
                    max={props.max ?? 10}
                    min={props.min}
                    value={props.value}
                    step={props.step ?? 0.5}
                    onChange={(event, value) => props.onChange(value as number)}
                    size="small"
                />
            </div>
            <Div
                css={css`
                    text-align: center;
                    // The slider's own padding leaves a gap below it; pull the value up to it.
                    margin-top: -10px;
                    margin-bottom: 2px;
                `}
                l10nKey="Common.Seconds"
                // e.g. 1,5 where the UI language uses a decimal comma
                l10nParam0={props.value.toLocaleString(
                    theOneLocalizationManager.getCurrentUILocale(),
                )}
                l10nComment="%0 is a number of seconds"
            >
                %0 seconds
            </Div>
        </div>
    );
};
