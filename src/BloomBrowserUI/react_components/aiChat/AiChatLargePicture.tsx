import { css } from "@emotion/react";
import * as React from "react";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import { Button, Dialog, IconButton } from "@mui/material";
import { kPanelBackground } from "../../bloomMaterialUITheme";
import { getBloomLocalFileUrl } from "../../utils/bloomApi";

// One of the choices that has a picture.
export interface IPictureChoice {
    name: string;
    path: string;
}

// A picture of the chat, as large as the window allows. A click closes it.
export const AiChatLargePicture: React.FunctionComponent<{
    // It is closed while there is none.
    url?: string;
    close: () => void;
}> = (props) => (
    <Dialog
        open={!!props.url}
        onClose={props.close}
        maxWidth={false}
        PaperProps={{
            onClick: props.close,
            style: { background: "white", margin: 24 },
        }}
    >
        <LargeImage
            url={props.url}
            name=""
            maxWidth="92vw"
            maxHeight="92vh"
            cursor="zoom-out"
        />
    </Dialog>
);

// One of the pictures that the person can choose from, large, with the way to the others.
export const AiChatLargeChoice: React.FunctionComponent<{
    // All the pictures of the question.
    pictures: IPictureChoice[];
    shown: IPictureChoice;
    show: (picture: IPictureChoice) => void;
    // Undefined if the person cannot choose the one that shows.
    choose?: () => void;
    close: () => void;
}> = (props) => {
    const count = props.pictures.length;
    // After the last one comes the first.
    const move = (step: number) =>
        props.show(
            props.pictures[
                (props.pictures.indexOf(props.shown) + step + count) % count
            ],
        );
    const makeArrow = (label: string, step: number, icon: React.ReactNode) =>
        count > 1 && (
            <IconButton aria-label={label} onClick={() => move(step)}>
                {icon}
            </IconButton>
        );
    return (
        <Dialog
            open={true}
            onClose={props.close}
            maxWidth={false}
            aria-label={props.shown.name}
            onKeyDown={(e) => {
                if (e.key === "ArrowLeft") move(-1);
                if (e.key === "ArrowRight") move(1);
            }}
            PaperProps={{
                style: {
                    background: kPanelBackground,
                    backgroundImage: "none",
                    margin: 24,
                },
            }}
        >
            <div
                css={css`
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 8px;
                    padding: 8px;
                `}
            >
                <IconButton
                    aria-label="Close"
                    onClick={props.close}
                    css={css`
                        align-self: flex-end;
                    `}
                >
                    <CloseIcon />
                </IconButton>
                <div
                    css={css`
                        display: flex;
                        align-items: center;
                        gap: 8px;
                    `}
                >
                    {makeArrow("Previous picture", -1, <ChevronLeftIcon />)}
                    <LargeImage
                        url={getBloomLocalFileUrl(props.shown.path)}
                        name={props.shown.name}
                        // Room for the buttons and the margin of the dialog, so that nothing scrolls.
                        maxWidth="calc(100vw - 180px)"
                        maxHeight="calc(100vh - 176px)"
                    />
                    {makeArrow("Next picture", 1, <ChevronRightIcon />)}
                </div>
                <div
                    css={css`
                        // The same with and without the button, so that the picture does not move.
                        height: 36px;
                    `}
                >
                    {props.choose && (
                        <Button
                            variant="contained"
                            onClick={props.choose}
                            css={css`
                                font-size: 15px;
                                font-weight: 700;
                            `}
                        >
                            Choose this one
                        </Button>
                    )}
                </div>
            </div>
        </Dialog>
    );
};

const LargeImage: React.FunctionComponent<{
    url?: string;
    name: string;
    maxWidth: string;
    maxHeight: string;
    cursor?: string;
}> = (props) => (
    <img
        src={props.url}
        alt={props.name}
        data-testid="ai-chat-large-picture"
        css={css`
            display: block;
            // Small pictures grow too, since that is why the person clicked.
            min-width: min(60vw, 700px);
            max-width: ${props.maxWidth};
            max-height: ${props.maxHeight};
            object-fit: contain;
            cursor: ${props.cursor ?? "default"};
        `}
    />
);
