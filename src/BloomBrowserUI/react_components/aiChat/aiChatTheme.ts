import { createTheme } from "@mui/material";
import { kUiFontStack } from "../../bloomMaterialUITheme";

// The sidebar is one of Bloom's dark panels (kPanelBackground), with these on it.
export const kChatText = "#f2f2f2";
export const kChatQuietText = "#b8b8b8";
export const kChatBorder = "#5c5c5c";
export const kChatBubble = "#434343";
export const kChatProblemText = "#ffd2cb";
// Bloom's blue is too dark to read as text on a dark panel.
export const kChatLink = "#8ad3dd";

export const aiChatTheme = createTheme({
    palette: {
        mode: "dark",
        primary: {
            main: kChatLink,
            // The background of a button under the mouse. MUI would make it darker, too close to its dark text.
            dark: "#b5e6ec",
            contrastText: "#000",
        },
        error: { main: kChatProblemText },
    },
    typography: { fontSize: 12, fontFamily: kUiFontStack },
    components: {
        MuiButton: { styleOverrides: { root: { textTransform: "none" } } },
    },
});
