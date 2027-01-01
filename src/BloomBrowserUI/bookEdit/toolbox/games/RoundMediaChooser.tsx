import { css } from "@emotion/react";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import ShuffleIcon from "@mui/icons-material/Shuffle";
import { Menu, MenuItem } from "@mui/material";
import * as React from "react";
import { useState } from "react";
import { useL10n } from "../../../react_components/l10nHooks";
import { GameMediaItem, GameMediaSet } from "./gameMediaSets";

const kId = "EditTab.Toolbox.GameTool.EditRounds.";

// The image of an item of a set, and its name.
const Item: React.FunctionComponent<{
    item?: GameMediaItem;
    size: number;
}> = (props) => {
    const any = useL10n("Any", kId + "AnyMedia");
    return (
        <span
            css={css`
                display: inline-flex;
                align-items: center;
                gap: 8px;
            `}
        >
            <span
                css={css`
                    width: ${props.size}px;
                    height: ${props.size}px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #707070;
                `}
            >
                {props.item ? (
                    props.item.image && (
                        <img
                            src={props.item.image}
                            alt=""
                            css={css`
                                max-width: 100%;
                                max-height: 100%;
                            `}
                        />
                    )
                ) : (
                    <ShuffleIcon fontSize="small" />
                )}
            </span>
            <span>{props.item ? props.item.text : any}</span>
            {props.item?.video && (
                <video
                    src={props.item.video}
                    muted
                    preload="metadata"
                    css={css`
                        height: ${props.size}px;
                        border-radius: 3px;
                    `}
                />
            )}
        </span>
    );
};

/** Which item of the set a round uses: one of them, or any. */
export const RoundMediaChooser: React.FunctionComponent<{
    set: GameMediaSet;
    // The id of an item. Undefined: any.
    value: string | undefined;
    onChange: (value: string | undefined) => void;
}> = (props) => {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const noImage = useL10n("no image", kId + "NoImage");
    const chosen = props.set.items.find((item) => item.id === props.value);
    const choose = (value: string | undefined) => {
        setAnchor(null);
        props.onChange(value);
    };
    return (
        <>
            <button
                type="button"
                data-testid="round-media"
                aria-label={props.set.name}
                aria-haspopup="menu"
                css={css`
                    min-width: 150px;
                    height: 32px;
                    box-sizing: border-box;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    padding: 0 2px 0 4px;
                    border: 1px solid #b0b0b0;
                    border-radius: 4px;
                    background: white;
                    cursor: pointer;
                    font-family: inherit;
                    // The page's own rules for its text reach this button, and make it huge.
                    font-size: 14px !important;
                `}
                onClick={(e) => setAnchor(e.currentTarget)}
            >
                <Item item={chosen} size={28} />
                <ArrowDropDownIcon />
            </button>
            <Menu
                open={!!anchor}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
            >
                <MenuItem selected={!chosen} onClick={() => choose(undefined)}>
                    <Item size={40} />
                </MenuItem>
                {props.set.items.map((item) => (
                    <MenuItem
                        key={item.id}
                        selected={item === chosen}
                        // This game has nothing to show of it.
                        disabled={!item.image}
                        onClick={() => choose(item.id)}
                    >
                        <Item item={item} size={40} />
                        {!item.image && (
                            <span
                                css={css`
                                    margin-inline-start: 8px;
                                `}
                            >
                                ({noImage})
                            </span>
                        )}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};
