import * as React from "react";
import { Button } from "@mui/material";
import { postString } from "../../utils/bloomApi";
import { Problem, Progress, Quiet } from "./aiChatParts";
import { IAiReadiness } from "./aiChatConversation";

// What Bloom calls these programs among those that it can install. See AiSetup.cs.
const kHelperPrograms = "helperPrograms";

// Lets the person download the programs that the Assistant itself needs (AssistantPrograms.cs).
export const AiHelperPrograms: React.FunctionComponent<{
    readiness: IAiReadiness;
}> = (props) => {
    const { hasHelperPrograms, hasAi, downloadSize, helperProgramsSetup } =
        props.readiness;
    if (hasHelperPrograms) return <Quiet>Installed</Quiet>;

    const download = (label: string) => (
        <Button
            size="small"
            variant="contained"
            data-testid="ai-chat-download-helpers"
            onClick={() => postString("aiChat/install", kHelperPrograms)}
        >
            {label}
        </Button>
    );
    if (helperProgramsSetup?.problem) {
        return (
            <>
                <Problem>{helperProgramsSetup.problem}</Problem>
                {download("Try again")}
            </>
        );
    }
    if (helperProgramsSetup) {
        return (
            <>
                <Progress
                    label="Downloading"
                    progress={helperProgramsSetup.progress}
                />
                <Button
                    size="small"
                    variant="outlined"
                    data-testid="ai-chat-cancel-helpers"
                    onClick={() =>
                        postString("aiChat/cancelSetup", kHelperPrograms)
                    }
                >
                    Cancel
                </Button>
            </>
        );
    }
    return (
        <>
            {hasAi ? (
                // They were here when the person set up their AI.
                <Problem>
                    These programs are missing from this computer, so the
                    Assistant cannot work. {downloadSize} to download.
                </Problem>
            ) : (
                <Quiet>
                    The Assistant needs two programs, Node and Git, to work on
                    your books and to undo its changes. {downloadSize} to
                    download.
                </Quiet>
            )}
            {download("Download")}
        </>
    );
};
