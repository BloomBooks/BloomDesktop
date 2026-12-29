import * as React from "react";
import { MenuItem } from "@mui/material";
import { kWaysToGetAttention } from "bloom-player";
import { useL10n } from "../../../react_components/l10nHooks";
import { ToolSelect, ToolSetting } from "../ToolSettings";

const kIds = "EditTab.Toolbox.DragActivity.GetAttention.";
const kNone = "none";

// The English of each way (bloom-player's getAttention.ts). The id of its string is made from its value.
const kLabels: Record<string, string> = {
    [kNone]: "None",
    "gentle-pulse": "Gentle pulse",
    "strong-pulse": "Strong pulse",
    wiggle: "Wiggle",
    "tapping-hand": "Tapping hand",
    "dragging-hand": "Dragging hand",
};

type Way = (typeof kWaysToGetAttention)[number];

// A list of the ways in which something gets the reader's attention, for something that can have those that isOffered allows.
export const WayToGetAttentionSetting: React.FunctionComponent<{
    testId: string;
    label: string;
    l10nKey: string;
    // The value of the page's HTML. Null for none.
    value: string | null;
    isOffered: (way: Way) => boolean;
    onChange: (value: string | undefined) => void;
}> = (props) => {
    const value = props.value || kNone;
    const values = [
        kNone,
        ...kWaysToGetAttention
            .filter((way) => way.value === value || props.isOffered(way))
            .map((way) => way.value),
    ];
    // One of a newer Bloom stays until the author chooses something else.
    if (!values.includes(value)) values.push(value);
    return (
        <ToolSetting
            testId={props.testId}
            label={props.label}
            l10nKey={props.l10nKey}
        >
            <ToolSelect
                value={value}
                onChange={(event) => {
                    const chosen = event.target.value as string;
                    props.onChange(chosen === kNone ? undefined : chosen);
                }}
            >
                {values.map((v) => (
                    <MenuItem key={v} value={v}>
                        <WayLabel value={v} />
                    </MenuItem>
                ))}
            </ToolSelect>
        </ToolSetting>
    );
};

const WayLabel: React.FunctionComponent<{ value: string }> = (props) => {
    const english = kLabels[props.value];
    const label = useL10n(
        english ?? props.value,
        english ? kIds + (props.value === kNone ? "None" : props.value) : null,
    );
    return <div>{label}</div>;
};
