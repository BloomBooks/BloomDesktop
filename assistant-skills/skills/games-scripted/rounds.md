# Rounds that the person can edit

A teacher may want only the sums that a class has learned. List `rounds` in `data-game-script-uses`, and the Game Tool has the button "Edit Rounds...": a table in which they choose, change, add and
delete rounds, shuffle them, or play only some. Do this for every game with rounds. The script says what the table shows:

```js
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: { first: "number", sign: "choice", second: "number" },
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}

export function describeRounds() {
    return {
        columns: {
            first: { label: { en: "First number" }, lowest: 0, highest: 12 },
            sign: { label: { en: "Sign" }, choices: [{ value: "+" }, { value: "×" }] },
            second: { label: { en: "Second number" }, lowest: 0, highest: 12 },
        },
    };
}
```

- **`label`** is the heading of the column: what the value is in this game, such as "Hour" or "Amount". Give English, and the language in which the person writes to you. The columns stand in the order of `expectTaskValues`, so give them the order in which the reader sees them.
- **Kinds of value**: `number`, `boolean` (a check box), `choice` (a menu, with `choices`), `elementId` (an element of the page with `data-game-element-id`), and the lists `numbers`, `choices` and `elementIds`. A choice can have a `label`.
- **`lowest` and `highest`**: every number between them must work, also in the layout. Numbers are whole, unless you say `allowsFractions: true`.
- **Never ask for what the script can work out**, such as the right answer. Then nobody can enter a wrong one.
- `"skip": true` in a row of `data-game-tasks` leaves the round in the table, unchecked. `shuffleTasks` and `stopAfterTasks` in `data-game-settings` are the shuffle and the number of rounds to play.
