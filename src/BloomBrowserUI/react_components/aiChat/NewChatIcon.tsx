import * as React from "react";
import { SvgIcon, SvgIconProps } from "@mui/material";

// A round speech bubble with a plus on a disk at its lower right, like the one that starts a new session in Claude's
// extension for Chrome. The set of icons that Bloom uses has none like it.
export const NewChatIcon: React.FunctionComponent<SvgIconProps> = (props) => (
    <SvgIcon {...props}>
        <path
            d="M19.65 12.6A7.95 7.95 0 1 0 5.85 17.07L4 20h7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
        {/* The plus is a hole, so that it has the color of whatever is behind the button. */}
        <path
            fillRule="evenodd"
            d="M17.5 12.7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm-.8 2h1.6v2.2h2.2v1.6h-2.2v2.2h-1.6v-2.2h-2.2v-1.6h2.2z"
        />
    </SvgIcon>
);
