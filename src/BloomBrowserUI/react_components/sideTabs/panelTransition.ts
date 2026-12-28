export const kPanelClosingMilliseconds = 200;

// The CSS with which a panel beside the side tabs opens and closes, so that they all move alike.
export const panelTransitionCss = (isOpen: boolean): string => `
    transition: all ${isOpen ? 250 : kPanelClosingMilliseconds}ms cubic-bezier(0.2, 0, 0, 1);
    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
`;
