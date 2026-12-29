import { css, ThemeProvider } from "@emotion/react";
import Menu from "@mui/material/Menu";
import { default as MenuIcon } from "@mui/icons-material/MoreHorizSharp";
import * as React from "react";
import { lightTheme } from "../../../bloomMaterialUITheme";
import { LocalizableMenuItem } from "../../../react_components/localizableMenuItem";
import { useL10n } from "../../../react_components/l10nHooks";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";

const kControlsId = "game-buttons-controls";

// The menu button by the selected row of game buttons, as canvas elements have one, with the row's one command.
const GameButtonsControls: React.FunctionComponent<{
    // Whether the row has a place of its own in the state that shows.
    canPutBack: boolean;
    onPutBack: () => void;
    // Counts the times that the menu was asked for with a right click.
    openCount: number;
}> = (props) => {
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
    const button = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
        if (props.openCount > 0) setAnchor(button.current);
    }, [props.openCount]);
    const label = useL10n("Options", "EditTab.Toolbox.DragActivity.Options");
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
                    box-shadow: 0 0 5px rgba(0, 0, 0, 0.4);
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
                    disabled={!props.canPutBack}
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

// Shows it by the row, or shows it as things now are.
export function showGameButtonsMenu(
    row: HTMLElement,
    canPutBack: boolean,
    onPutBack: () => void,
    isOpen = false,
): void {
    let controls = document.getElementById(kControlsId);
    if (controls?.parentElement !== row) {
        removeGameButtonsMenu();
        controls = document.createElement("div");
        controls.id = kControlsId;
        controls.className = "bloom-ui";
        row.appendChild(controls);
        openCount = 0;
    }
    if (isOpen) openCount++;
    renderRoot(
        <GameButtonsControls
            canPutBack={canPutBack}
            onPutBack={onPutBack}
            openCount={openCount}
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
