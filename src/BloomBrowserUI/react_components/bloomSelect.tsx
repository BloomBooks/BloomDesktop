import * as React from "react";
import { useState } from "react";
import Select, { SelectProps } from "@mui/material/Select";
import { callOnBlur } from "../utils/menuCloseOnBlur";

const BloomSelect = <TValue,>(
    props: SelectProps<TValue>,
): React.ReactElement => {
    const [isOpen, setIsOpen] = useState(false);

    const handleOpen: NonNullable<SelectProps<TValue>["onOpen"]> = (event) => {
        setIsOpen(true);
        props.onOpen?.(event);
        callOnBlur(() => setIsOpen(false));
    };

    const handleClose: NonNullable<SelectProps<TValue>["onClose"]> = (
        event,
    ) => {
        setIsOpen(false);
        props.onClose?.(event);
    };

    return (
        <Select
            {...props}
            open={isOpen}
            onOpen={handleOpen}
            onClose={handleClose}
            onMouseEnter={(event) => {
                showWholeChoiceIfCutOff(event.currentTarget as HTMLElement);
                props.onMouseEnter?.(event);
            }}
        />
    );
};

// Gives a dropdown the whole of its choice as a tooltip when there is no room to show all of it.
const showWholeChoiceIfCutOff = (select: HTMLElement) => {
    const shown = select.querySelector<HTMLElement>(".MuiSelect-select");
    if (!shown) return;
    const isCutOff = [shown, ...Array.from(shown.children)].some(
        (e) => e.scrollWidth > e.clientWidth,
    );
    shown.title = isCutOff ? (shown.textContent ?? "") : "";
};

export default BloomSelect;
