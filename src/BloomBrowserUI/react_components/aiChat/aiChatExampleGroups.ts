import * as React from "react";
import { SvgIconProps } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";

// What the person could ask for, offered while a chat is empty, in the groups that they open.
export const kAiChatExampleGroups: {
    name: string;
    Icon: React.ComponentType<SvgIconProps>;
    examples: string[];
}[] = [
    {
        name: "Add to this book",
        Icon: AddIcon,
        examples: [
            "Add a quiz at the end of this book",
            "Make a game from the words in this book",
        ],
    },
    {
        name: "Make another version",
        Icon: ContentCopyIcon,
        examples: [
            "Make a landscape version of this book",
            "Make a big book for reading to a class",
            "Make a black and white version for printing",
            "Make a practice version with a word missing on each page",
        ],
    },
    {
        name: "Check and tidy up",
        Icon: CheckIcon,
        examples: [
            "Which pages of this book have more than 35 words?",
            "Take out the blank strips between the pictures and the words",
        ],
    },
];
