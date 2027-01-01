import { GameScriptModule, kGameScriptAttribute, TaskRow } from "bloom-player";

import { getAsync } from "../../../utils/bloomApi";
import { getGameOfPage, getPagesOfBook, kGameAttribute } from "./gamesOfBook";

// The rounds of a scripted game, for the dialog in which the author edits them (EditRoundsDialog.tsx).
// Each level of the game has them (gamesOfBook.ts): a row of values for each round, which bloom-player gives to the
// script one row at a time. The script says which values a row has (declareWhatGameNeeds), and here, for
// the author, what to call them and what they may be (describeRounds).

// Words that the script supplies for the author: in one language, or by language tag.
export type ScriptWords = string | Record<string, string>;

// What a script's optional describeRounds() returns.
export type RoundsDescription = {
    // By the names in expectTaskValues.
    columns?: Record<
        string,
        {
            label?: ScriptWords;
            // For numbers. A number is whole unless allowsFractions.
            lowest?: number;
            highest?: number;
            allowsFractions?: boolean;
            // For the kinds "choice" and "choices".
            choices?: { value: string; label?: ScriptWords }[];
        }
    >;
};

export type Choice = { value: string; label: string };

// One value of every round, ready to show.
export type RoundsColumn = {
    name: string;
    label: string;
    type: "number" | "boolean" | "choice" | "text";
    isList: boolean;
    lowest?: number;
    highest?: number;
    allowsFractions: boolean;
    choices: Choice[];
};

// A value while the author edits it. A number is the text in its field, which can be empty or wrong.
export type DraftValue = string | boolean | string[] | TextByLanguage;

// The text of a value of the kind "text", by language tag.
export type TextByLanguage = Record<string, string>;

export type DraftRound = {
    // For React, since rounds can be alike.
    key: number;
    isPlayed: boolean;
    // The id of the item that it takes from the set of its level. Undefined: any.
    media?: string;
    values: Record<string, DraftValue>;
    // The row as the page has it, for what the dialog does not show.
    row: TaskRow;
};

type ScriptWithRounds = GameScriptModule & {
    describeRounds?: () => RoundsDescription;
};

// Imports the page's script and works out what its rounds look like. The fresh query is there because
// the browser would otherwise give the script as it was when it was first imported. The page can also be one of the game
// that its script does not play, such as the one with the score; this frame must then have loaded the games.
export async function loadRoundsColumns(
    page: HTMLElement,
    language: string,
): Promise<RoundsColumn[]> {
    const url = new URL(
        encodeURIComponent(
            page.getAttribute(kGameScriptAttribute) ??
                getGameOfPage(page)!.script!,
        ),
        page.ownerDocument.baseURI,
    );
    url.searchParams.set("v", String(Date.now()));
    const [script, playedPage] = await Promise.all([
        import(/* @vite-ignore */ url.href) as Promise<ScriptWithRounds>,
        getPlayedPage(page),
    ]);
    return makeRoundsColumns(script, playedPage, language);
}

// The page of the game that its script plays, which has the elements that a round can name: this page, or else the first
// such page of its game, as it was last saved.
async function getPlayedPage(page: HTMLElement): Promise<HTMLElement> {
    if (page.hasAttribute(kGameScriptAttribute)) return page;
    const played = getPagesOfBook().find(
        (other) =>
            other.isPlayedByScript &&
            other.game === page.getAttribute(kGameAttribute),
    );
    if (!played) return page;
    const { data } = await getAsync(
        `pageList/pageContent?page-id=${encodeURIComponent(played.id)}`,
    );
    // The pictures of a document made this way do not load.
    return new DOMParser().parseFromString(data.content, "text/html").body;
}

export function makeRoundsColumns(
    script: ScriptWithRounds,
    page: HTMLElement,
    language: string,
): RoundsColumn[] {
    const description = script.describeRounds?.() ?? {};
    return Object.entries(
        // The kinds "choice" and "choices" are newer than some versions of bloom-player.
        script.declareWhatGameNeeds().expectTaskValues as Record<
            string,
            string
        >,
    ).map(([name, kind]): RoundsColumn => {
        const about = description.columns?.[name] ?? {};
        const column = {
            name,
            label: pickWords(about.label, language) ?? name,
            lowest: about.lowest,
            highest: about.highest,
            allowsFractions: !!about.allowsFractions,
            isList: ["numbers", "choices", "elementIds"].includes(kind),
            choices: [] as Choice[],
        };
        switch (kind) {
            case "number":
            case "numbers":
                return { ...column, type: "number" };
            case "boolean":
                return { ...column, type: "boolean" };
            case "text":
                return { ...column, type: "text" };
            case "choice":
            case "choices":
                if (!about.choices?.length) {
                    throw new Error(
                        `describeRounds() gives no choices for "${name}".`,
                    );
                }
                return {
                    ...column,
                    type: "choice",
                    choices: about.choices.map((choice) => ({
                        value: choice.value,
                        label:
                            pickWords(choice.label, language) ?? choice.value,
                    })),
                };
            case "elementId":
            case "elementIds":
                return {
                    ...column,
                    type: "choice",
                    choices: getNamedElements(page),
                };
            default:
                throw new Error(
                    `Bloom cannot edit "${name}", a value of the kind "${kind}".`,
                );
        }
    });
}

// The elements of the page that a round can name, by the words in them, or else by their ids.
function getNamedElements(page: HTMLElement): Choice[] {
    const attribute = "data-game-element-id";
    return Array.from(page.querySelectorAll(`[${attribute}]`)).map(
        (element) => {
            const value = element.getAttribute(attribute)!;
            const words = element
                .querySelector(".bloom-editable.bloom-visibility-code-on")
                ?.textContent?.trim();
            return { value, label: words || value };
        },
    );
}

// The words in the given language, or in the same language elsewhere ("pt" for "pt-BR"), or in English,
// or in whatever language there is.
export function pickWords(
    words: ScriptWords | undefined,
    language: string,
): string | undefined {
    if (words === undefined || typeof words === "string") {
        return words;
    }
    return (
        words[language] ??
        words[language.split("-")[0]] ??
        words.en ??
        Object.values(words)[0]
    );
}

let lastKey = 0;

export function readDraftRounds(
    rows: TaskRow[],
    columns: RoundsColumn[],
): DraftRound[] {
    return (rows.length ? rows : [{}]).map((row: TaskRow) => ({
        key: ++lastKey,
        isPlayed: !(row as TaskRow & { skip?: boolean }).skip,
        media: (row as TaskRow & { media?: string }).media,
        values: Object.fromEntries(
            columns.map((column) => [
                column.name,
                toDraftValue(row.values?.[column.name], column),
            ]),
        ),
        row,
    }));
}

function toDraftValue(value: unknown, column: RoundsColumn): DraftValue {
    if (column.isList) {
        return Array.isArray(value) ? value.map(String) : [];
    }
    if (column.type === "boolean") {
        return value === true;
    }
    if (column.type === "text") {
        return { ...(value as TextByLanguage | undefined) };
    }
    return value === undefined ? "" : String(value);
}

// Another round like the given one, because the next round often differs from it in one value. Its texts
// are empty.
export function copyRound(
    round: DraftRound,
    columns: RoundsColumn[],
): DraftRound {
    const values = { ...round.values };
    columns
        .filter((column) => column.type === "text")
        .forEach((column) => (values[column.name] = {}));
    const { id: _, ...row } = round.row as TaskRow & { id?: string };
    return {
        ...round,
        key: ++lastKey,
        isPlayed: true,
        media: undefined,
        values,
        row,
    };
}

// Whether one number or one choice, as it stands in its field, is one that the script allows.
export function isItemValid(item: string, column: RoundsColumn): boolean {
    if (column.type === "choice") {
        return column.choices.some((choice) => choice.value === item);
    }
    const number = Number(item);
    return (
        item.trim() !== "" &&
        Number.isFinite(number) &&
        (column.allowsFractions || Number.isInteger(number)) &&
        number >= (column.lowest ?? -Infinity) &&
        number <= (column.highest ?? Infinity)
    );
}

export function isRoundValid(
    round: DraftRound,
    columns: RoundsColumn[],
): boolean {
    return columns.every((column) => {
        const value = round.values[column.name];
        // A text can be empty: the round is then not for that language.
        if (typeof value === "boolean" || column.type === "text") {
            return true;
        }
        return Array.isArray(value)
            ? value.length > 0 &&
                  value.every((item) => isItemValid(item, column))
            : isItemValid(value as string, column);
    });
}

// The rounds as the game keeps them. They must be valid. Each gets an id that stays with it, so that a record of a
// game can say which round was played.
export function makeRows(
    rounds: DraftRound[],
    columns: RoundsColumn[],
): TaskRow[] {
    return rounds.map((round) => {
        const {
            skip: _,
            media: __,
            ...rest
        } = round.row as TaskRow & { skip?: boolean; media?: string };
        const values = { ...rest.values };
        columns.forEach((column) => {
            const value = round.values[column.name];
            if (column.type !== "number") {
                values[column.name] = value;
            } else {
                values[column.name] = Array.isArray(value)
                    ? value.map(Number)
                    : Number(value);
            }
        });
        return {
            id: crypto.randomUUID(),
            ...rest,
            values,
            ...(round.media && { media: round.media }),
            ...(!round.isPlayed && { skip: true }),
        } as TaskRow;
    });
}
