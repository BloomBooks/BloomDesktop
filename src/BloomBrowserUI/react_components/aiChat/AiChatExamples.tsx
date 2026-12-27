import { css } from "@emotion/react";
import * as React from "react";
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Button,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { addToMessage } from "./AiChatComposer";
import { kAiChatExampleGroups } from "./aiChatExampleGroups";
import { kChatBorder, kChatQuietText, kChatText } from "./aiChatTheme";

// The example requests of an empty chat: one row for each group, which opens to show its examples.
// Only one group is open at a time.
export const AiChatExamples: React.FunctionComponent = () => {
    const [openGroup, setOpenGroup] = React.useState<string>();
    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                gap: 8px;
            `}
        >
            {kAiChatExampleGroups.map((group) => (
                <Accordion
                    key={group.name}
                    variant="outlined"
                    disableGutters
                    expanded={openGroup === group.name}
                    onChange={(_, expanded) =>
                        setOpenGroup(expanded ? group.name : undefined)
                    }
                    // A closed group's examples are not there for the keyboard or a screen reader.
                    TransitionProps={{ unmountOnExit: true }}
                    css={css`
                        && {
                            border-color: ${kChatBorder};
                            border-radius: 10px;
                            background: transparent;
                        }
                        // MUI draws a line between neighbouring accordions.
                        &::before {
                            display: none;
                        }
                    `}
                >
                    <AccordionSummary
                        expandIcon={<ExpandMoreIcon fontSize="small" />}
                        data-testid="ai-chat-example-group"
                        css={css`
                            && {
                                min-height: 46px;
                                padding: 0 12px;
                                border-radius: 10px;
                            }
                            .MuiAccordionSummary-content {
                                align-items: center;
                                gap: 10px;
                                margin: 0;
                                color: ${kChatText};
                                font-weight: 500;
                            }
                            .MuiAccordionSummary-expandIconWrapper {
                                color: ${kChatQuietText};
                            }
                        `}
                    >
                        <group.Icon
                            fontSize="small"
                            css={css`
                                color: ${kChatQuietText};
                            `}
                        />
                        {group.name}
                    </AccordionSummary>
                    <AccordionDetails
                        css={css`
                            display: flex;
                            flex-direction: column;
                            padding: 0 6px 6px;
                        `}
                    >
                        {group.examples.map((example) => (
                            <Button
                                key={example}
                                size="small"
                                data-testid="ai-chat-example"
                                onClick={() => addToMessage(example)}
                                css={css`
                                    justify-content: flex-start;
                                    color: ${kChatText};
                                    text-align: left;
                                    // Under the group's name, clear of its icon.
                                    padding-left: 36px;
                                `}
                            >
                                {example}
                            </Button>
                        ))}
                    </AccordionDetails>
                </Accordion>
            ))}
        </div>
    );
};
