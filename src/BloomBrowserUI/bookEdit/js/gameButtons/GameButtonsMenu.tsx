import { css, ThemeProvider } from "@emotion/react";
import Menu from "@mui/material/Menu";
import { default as MenuIcon } from "@mui/icons-material/MoreHorizSharp";
import * as React from "react";
import { lightTheme } from "../../../bloomMaterialUITheme";
import { LocalizableMenuItem } from "../../../react_components/localizableMenuItem";
import { useL10n } from "../../../react_components/l10nHooks";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";

const kControlsId = "game-buttons-controls";

// The one command of the row, which puts it where it is on the other tabs. "none": there is no such place, and so no menu.
export type PutBack = "enabled" | "disabled" | "none";

// The menu button by the selected row of game buttons, as canvas elements have one, with the row's one command.
const GameButtonsControls: React.FunctionComponent<{
    putBack: PutBack;
    onPutBack: () => void;
    // Counts the times that the menu was asked for with a right click.
    openCount: number;
    onShown: () => void;
}> = (props) => {
    React.useLayoutEffect(() => props.onShown());
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
    const button = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
        if (props.openCount > 0) setAnchor(button.current);
    }, [props.openCount]);
    const label = useL10n("Options", "EditTab.Toolbox.DragActivity.Options");
    if (props.putBack === "none") return null;
    return (
        <ThemeProvider theme={lightTheme}>
            <button
                ref={button}
                data-testid="game-buttons-menu-button"
                aria-label={label}
                css={css`
                    display: flex;
                    padding: 1px 6px;
                    border: none;
                    border-radius: 4px;
                    background-color: white;
                    cursor: pointer;
                `}
                onClick={() => setAnchor(button.current)}
            >
                <MenuIcon color="primary" />
            </button>
            <Menu
                open={!!anchor}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
            >
                <LocalizableMenuItem
                    english="Same place as on the other tabs"
                    l10nId="EditTab.Toolbox.DragActivity.GameButtons.SamePlace"
                    disabled={props.putBack === "disabled"}
                    hasLeadingIconSpace={false}
                    onClick={() => {
                        setAnchor(null);
                        props.onPutBack();
                    }}
                />
            </Menu>
        </ThemeProvider>
    );
};

let openCount = 0;

// Shows it in the caption of the row, or shows it as things now are.
export function showGameButtonsMenu(
    caption: HTMLElement,
    putBack: PutBack,
    onPutBack: () => void,
    // Hears when it shows, or shows something else, because its size may have changed.
    onShown: () => void,
    isOpen = false,
): void {
    let controls = document.getElementById(kControlsId);
    if (controls?.parentElement !== caption) {
        removeGameButtonsMenu();
        controls = document.createElement("div");
        controls.id = kControlsId;
        controls.className = "bloom-ui";
        caption.appendChild(controls);
        openCount = 0;
    }
    if (isOpen) openCount++;
    renderRoot(
        <GameButtonsControls
            putBack={putBack}
            onPutBack={onPutBack}
            openCount={openCount}
            onShown={onShown}
        />,
        controls,
    );
}

export function removeGameButtonsMenu(): void {
    const controls = document.getElementById(kControlsId);
    if (!controls) return;
    unmountRoot(controls);
    controls.remove();
}
