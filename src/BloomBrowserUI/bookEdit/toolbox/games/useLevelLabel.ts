import { useL10n } from "../../../react_components/l10nHooks";

/** What a level is called: "Level 1". Levels have no names; they go by their order. */
export function useLevelLabel(): (number: number) => string {
    const label = useL10n(
        "Level {0}",
        "EditTab.Toolbox.GameTool.LevelNumber",
        undefined,
        "{0}",
    );
    return (number) => label.replace("{0}", String(number));
}
