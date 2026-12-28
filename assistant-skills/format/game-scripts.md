# A Custom Game with a script

For counted drops, multiple rounds, score groups and choosing the script's judging mode, see [advanced games](../skills/advanced-games/SKILL.md).

Use the Custom Game template when the page needs its own rule, such as remembering earlier moves. Add it with
`node <package>/tools/pages/add-page.mjs "<book>" "Custom Game" --write`. Keep the template's canvas and result
controls. Put the instruction and pieces on the canvas so they are visible on the Start tab and on paper.
Give each piece the script needs a `data-game-role` on its canvas element. Its words can then change in translation.
Bloom lets nobody delete or duplicate an element with a role, and lets people do both with one that has none. So give a
role to everything that the script would miss, and to nothing else. People can move and resize every element, and add
pictures, text and videos of their own, so find elements by role and read their places when play starts.

On a scripted page the Game Tool hides the theme and the play options, because the script may ignore them. Name the ones that
do work in `data-game-script-uses` on the page div, with spaces between: `theme` when the game takes its colors from the
page's theme, as a new game should ([game-colors.md](game-colors.md)), and the names of settings, such as `data-game-script-uses="theme allowTriesPerTask"`. The settings that the tool
can show are `allowTriesPerTask`, `shuffleOptions`, `tryAgainKeepsPlayersWork`, `offerShowAnswer`,
`keepPlayerOnPageUntilFinished`, `addScoreTo` and `goToPageWhenFinished`.

The page div's `data-game-script="activity.js"` names an **ES module beside the book's .htm file**. Give the files that you make
yourself (scripts, pictures, sounds) simple names of a-z, 0-9 and hyphens. Leave the names of files that are there already. The player
loads it when play starts. For a game that judges a tap immediately, set `data-game-settings='{"showCheckButton":false,"offerShowAnswer":false}'`
on the same page. This example finishes when the reader taps a piece marked with the role "finish":

```js
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    };
}

export function startGame(page, host) {
    const piece = page.querySelector('[data-game-role="finish"]');
    function tapped(event) {
        if (piece.contains(event.target)) host.playerAnsweredRight();
    }
    page.addEventListener("click", tapped, true);
    return {
        stopGame() {
            page.removeEventListener("click", tapped, true);
        },
    };
}
```

**Everything that the game uses must be on the page**: each picture on a canvas element, and each sound in `data-sound` on one. The script takes
them from there. It must not name or load a file by itself, nor import another script, because Bloom copies and keeps only what the page
mentions: a sound that only the script knows is missing when somebody copies the page into another book, and Bloom deletes such a picture.

Keep counters and other state inside `startGame`, which runs again on replay. Capture clicks on the page because
clicks in the editor's Play tab can stop bubbling before they reach it. Report a completed answer with
`host.playerAnsweredRight()` or `host.playerAnsweredWrong()` so Bloom shows the result. Bloom adds the
Play again control when the page finishes. Test the starting state, an intermediate move, the result and a second round in
**Play** and in the **BloomPUB preview**. Run `node <package>/tools/validate/validate-book.mjs "<book>"` too, but a
pass alone cannot tell whether the script actually ran.

## See also

[games.md](games.md) for what every game page shares.
