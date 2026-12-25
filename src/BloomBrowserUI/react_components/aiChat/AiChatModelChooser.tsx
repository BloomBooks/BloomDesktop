import { css } from "@emotion/react";
import * as React from "react";
import { MenuItem, TextField } from "@mui/material";
import { postJson } from "../../utils/bloomApi";
import { IAiModels } from "./aiChatConversation";
import { kChatProblemText, kChatQuietText } from "./aiChatTheme";

const kThinkingNames: Record<string, string> = {
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra high",
    max: "Maximum",
};

// Lets the person choose which of the AI's models to use, and how much it thinks before it answers. The
// AI itself tells us what there is to choose from (AiChatApi.cs). Until it has, this takes the same room.
export const AiChatModelChooser: React.FunctionComponent<{
    // Undefined, or without any models, until the AI has told us.
    models?: IAiModels;
    // The name of the AI.
    name: string;
}> = (props) => {
    const { models, model, thinking } = props.models ?? {
        models: [],
        model: "",
        thinking: "",
    };
    const current = models.find((m) => m.id === model);

    const use = (newModel: string, newThinking: string) =>
        postJson("aiChat/useModel", { model: newModel, thinking: newThinking });

    return (
        <div
            role="group"
            aria-label={`Model and thinking of ${props.name}`}
            aria-busy={!current}
            css={css`
                display: flex;
                flex-direction: column;
                gap: 16px;
            `}
        >
            <TextField
                select
                size="small"
                label="Model"
                data-testid="ai-chat-model"
                disabled={!current}
                value={current ? model : ""}
                helperText={
                    current ? (
                        <>
                            {current.description}
                            {current.oftenMakesMistakes && (
                                <span
                                    css={css`
                                        display: block;
                                        margin-top: 4px;
                                        color: ${kChatProblemText};
                                    `}
                                >
                                    This model often makes mistakes with books,
                                    so look over its work.
                                </span>
                            )}
                        </>
                    ) : (
                        `Asking ${props.name} for its models…`
                    )
                }
                onChange={(e) => {
                    const levels = models.find(
                        (m) => m.id === e.target.value,
                    )!.thinkingLevels;
                    use(
                        e.target.value,
                        levels.includes(thinking) ? thinking : levels[0],
                    );
                }}
            >
                {models.map((m) => (
                    <MenuItem key={m.id} value={m.id}>
                        {m.name}
                    </MenuItem>
                ))}
            </TextField>
            <TextField
                select
                size="small"
                label="Thinking"
                data-testid="ai-chat-thinking"
                disabled={!current}
                value={current ? thinking : ""}
                helperText="More thinking is slower, and uses up your limits faster."
                onChange={(e) => use(model, e.target.value)}
            >
                {current?.thinkingLevels.map((level) => (
                    <MenuItem key={level} value={level}>
                        {kThinkingNames[level]}
                    </MenuItem>
                ))}
            </TextField>
            <div
                css={css`
                    color: ${kChatQuietText};
                    font-size: 12px;
                `}
            >
                A change applies from your next message on.
            </div>
        </div>
    );
};
