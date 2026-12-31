import * as React from "react";
import { MenuItem } from "@mui/material";
import { ToolSelect } from "../ToolSettings";
import { SoundType } from "./GameTool";

export const SoundSelect: React.FunctionComponent<{
    soundType: SoundType;
    options: { label: string; id: string; divider: boolean }[];
    value: string;
    setValue: (soundType: SoundType, value: string) => void;
}> = (props) => {
    return (
        <ToolSelect
            value={props.value}
            onChange={(event) => {
                const newSoundId = event.target.value as string;
                props.setValue(props.soundType, newSoundId);
            }}
        >
            {props.options.map((option) => (
                <MenuItem
                    value={option.id}
                    key={option.id}
                    disabled={false}
                    divider={option.divider}
                >
                    <div>{option.label}</div>
                </MenuItem>
            ))}
        </ToolSelect>
    );
};
