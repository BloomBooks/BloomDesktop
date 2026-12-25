import { css } from "@emotion/react";
import * as React from "react";
import { MenuItem, TextField } from "@mui/material";
import { postJson } from "../../utils/bloomApi";
import { IAiModels } from "./aiChatConversation";
import { kChatQuietText } from "./aiChatTheme";

const kThinkingNames: Record<string, string> = {
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra high",
    max: "Maximum",
};

// Lets the person choose which of the AI's models to use, and how much it thinks before it answers. The
// AI itself tells us what there is to choose from (AiChatApi.cs).
export const AiChatModelChooser: React.FunctionComponent<{
    models: IAiModels;
}> = (props) => {
    const { models, model, thinking } = props.models;
    const current = models.find((m) => m.id === model);
    // The AI has not told us yet.
    if (!current) return null;

    const use = (newModel: string, newThinking: string) =>
        postJson("aiChat/useModel", { model: newModel, thinking: newThinking });

    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                gap: 16px;
                margin-top: 8px;
            `}
        >
            <TextField
                select
                size="small"
                label="Model"
                data-testid="ai-chat-model"
                value={model}
                helperText={current.description}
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
                value={thinking}
                helperText="More thinking is slower, and uses up your limits faster."
                onChange={(e) => use(model, e.target.value)}
            >
                {current.thinkingLevels.map((level) => (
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
