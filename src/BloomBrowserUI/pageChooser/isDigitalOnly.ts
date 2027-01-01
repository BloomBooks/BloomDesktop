import { kGameMediaPageClass } from "../bookEdit/toolbox/games/gamesOfBook";

/** Whether a reader sees the page only in a digital book, and not in a PDF. */
export const isDigitalOnly = (templatePage: HTMLElement): boolean => {
    const classes = templatePage.classList;
    return (
        classes.contains("bloom-nonprinting") &&
        !classes.contains("bloom-noreader") &&
        // No reader ever sees it.
        !classes.contains(kGameMediaPageClass)
    );
};
