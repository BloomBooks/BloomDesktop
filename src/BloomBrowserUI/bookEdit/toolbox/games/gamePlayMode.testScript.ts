import { GameHost, GameScriptModule } from "bloom-player";

// A game script for gamePlayMode.browser.spec.ts, which plays a page that names this file. Each run
// of this module counts itself in gameScriptLoads, so that a test can tell whether a play loaded
// the script again.
const counters = window as unknown as { gameScriptLoads?: number };
counters.gameScriptLoads = (counters.gameScriptLoads ?? 0) + 1;

const script: GameScriptModule = {
    declareWhatGameNeeds: () => ({
        expectTaskValues: {},
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    }),
    startGame: (page: HTMLElement, host: GameHost) => {
        page.querySelector(".beans")!.textContent = "changed by the script";
        host.enableCheckButton(true);
        return { isPlayersAnswerRight: () => true };
    },
};
export const { declareWhatGameNeeds, startGame } = script;
