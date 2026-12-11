import { FunctionComponent, useReducer, useRef, useState } from "react";
import { ReaderToolSwitch } from "../ReaderToolSwitch";
import { css } from "@emotion/react";
import { getTheOneReaderToolsModel } from "../readerToolsModel";
import { isReaderToolEnabledOnCurrentPage } from "../readerToolPageState";
import BloomButton from "../../../../react_components/bloomButton";
import { ReaderToolNav } from "../ReaderToolNav";
import { ReaderSetupButton } from "../ReaderSetupButton";
import {
    kReaderAccent,
    kReaderMuted,
    readerSectionHeaderCss,
    readerTextButtonCss,
} from "../readerToolStyles";
import { Div, Span } from "../../../../react_components/l10nComponents";
import { useMountEffect } from "../../../../utils/useMountEffect";
import { Link } from "../../../../react_components/link";
import { ContentCopySharp, ReportProblemOutlined } from "@mui/icons-material";
import { ShrinkTextToFit } from "../../../../react_components/ShrinkTextToFit";

// Colors used to flag a measure as within/over the current level's limit.
const kWithinLevelColor = "lightgreen";
const kOverLevelColor = "orange";
// Quiet grey used for the column headers and the (de-emphasized) Max values,
// so the eye lands on the colored Actual figures instead of the limits.
const kMutedColor = kReaderMuted;

// Small, quiet uppercase styling shared by the Measure/Max/Actual column headers.
const kColumnHeaderCss = css`
    color: ${kMutedColor};
    font-size: x-small;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    align-self: end;
`;

// The Max or Actual column header. min-width: 0 lets the grid narrow its column below
// the header's width when the panel is tight (see LeveledReaderStats); then the header
// wraps at its spaces, shrinks, and as a last resort breaks mid-word (Russian
// "Максимальный" needs that) rather than being clipped or running into the next
// column. overflow: hidden is only a backstop for a single character too wide for its
// column.
const ShrinkingColumnHeader: FunctionComponent<{
    l10nKey: string;
    paddingRightPx: number;
    children: string;
}> = (props) => {
    return (
        <ShrinkTextToFit
            minFontSizePx={8}
            breakWordsAtMinimum={true}
            css={css`
                ${kColumnHeaderCss};
                min-width: 0;
                overflow: hidden;
                padding-right: ${props.paddingRightPx}px;
                text-align: right;
            `}
        >
            <Span l10nKey={props.l10nKey}>{props.children}</Span>
        </ShrinkTextToFit>
    );
};

const MaxActualRow: FunctionComponent = () => {
    return (
        <>
            {/* Unlike Max and Actual, this header doesn't shrink: it keeps the
                first column at least as wide as its longest word, so that the
                first column isn't the one squeezed. */}
            <Div
                l10nKey="EditTab.Toolbox.LeveledReaderTool.Measure"
                css={css`
                    ${kColumnHeaderCss};
                    grid-column: 1;
                    padding-right: 8px;
                `}
            >
                Measure
            </Div>
            <ShrinkingColumnHeader
                l10nKey="EditTab.Toolbox.LeveledReaderTool.Max"
                paddingRightPx={6}
            >
                Max
            </ShrinkingColumnHeader>
            <ShrinkingColumnHeader
                l10nKey="EditTab.Toolbox.LeveledReaderTool.Actual"
                paddingRightPx={3}
            >
                Actual
            </ShrinkingColumnHeader>
        </>
    );
};

const StatsRow: FunctionComponent<{
    l10nKeySuffix: string;
    maxNum: number;
    actualNum: number;
    // When true, the Max cell is left blank, but maxNum is still used to decide
    // whether the actual value is over the limit (and so shown in orange).
    // Two rows have always behaved this way: "This Book / longest sentence" and
    // "Word Lengths / max in book" share their limit with the row above them,
    // and the pre-React version never displayed it. See BL-16408.
    hideMaxNum?: boolean;
    // Averages are displayed rounded to one decimal place. They are still
    // compared to the max at full precision, so e.g. an average of 9.04 with a
    // max of 9 counts as over the limit even though it displays as "9.0".
    isAverage?: boolean;
    // Put on the Actual cell as its data-testid, for the rows a test needs to read.
    actualTestId?: string;
    children: string;
}> = (props) => {
    return (
        <>
            <Div
                l10nKey={`EditTab.Toolbox.LeveledReaderTool.${props.l10nKeySuffix}`}
                // No min-width: a label wraps to fit the first column (see
                // LeveledReaderStats).
                css={css`
                    padding-right: 8px;
                    align-self: center;
                    // Capitalize the first letter of each label (e.g. "Per
                    // page"). Doing it here keeps the localized source strings
                    // lowercase and avoids capitalizing every word, which
                    // text-transform: capitalize would do.
                    &::first-letter {
                        text-transform: uppercase;
                    }
                `}
            >
                {props.children}
            </Div>
            <div
                css={css`
                    max-width: 40px;
                    padding-right: 6px;
                    word-wrap: break-word;
                    overflow-wrap: break-word;
                    text-align: right;
                    align-self: start;
                    // The limit is de-emphasized (quiet grey) so the eye lands
                    // on the colored Actual figure beside it.
                    color: ${kMutedColor};
                `}
            >
                {props.maxNum !== 0 &&
                props.maxNum !== Infinity &&
                !props.hideMaxNum
                    ? props.maxNum
                    : "—"}
            </div>
            <div
                data-testid={props.actualTestId}
                // Says whether this value violates the level's limit, so that tests
                // (and any future styling) have something stable to look at instead of
                // the color. These are the names the pre-React code used; as it noted,
                // neither may be a substring of the other.
                className={
                    isOverMax(props.actualNum, props.maxNum)
                        ? "tooLarge"
                        : "acceptable"
                }
                css={css`
                    max-width: 40px;
                    padding-right: 3px;
                    word-wrap: break-word;
                    overflow-wrap: break-word;
                    text-align: right;
                    align-self: start;
                    color: ${Number(props.actualNum) > props.maxNum &&
                    props.maxNum !== 0
                        ? kOverLevelColor
                        : kWithinLevelColor};
                `}
            >
                {props.isAverage
                    ? formatAverage(props.actualNum)
                    : props.actualNum}
            </div>
        </>
    );
};

const StatsGrid: FunctionComponent<{
    children: React.ReactNode;
    header1L10nText?: string;
    header2L10nText?: string;
}> = (props) => {
    return (
        <div
            css={css`
                // Each section uses the columns of the grid that holds all the
                // sections (see LeveledReaderStats), so they line up from one
                // section to the next.
                grid-column: 1 / -1;
                display: grid;
                grid-template-columns: subgrid;
                row-gap: 4px;
                margin-bottom: 25px;
            `}
        >
            {props.header1L10nText && (
                <Div
                    l10nKey={`EditTab.Toolbox.LeveledReaderTool.${props.header1L10nText.replace(/\s/g, "")}`} // the ending of the l10n key is just the text, but with all spaces removed. So, remove all the spaces from the text to use it in the key.
                    css={css`
                        ${readerSectionHeaderCss};
                        // Span the section header across all three columns, so the
                        // section rule carries the structure (the individual data
                        // rows are intentionally rule-free).
                        grid-column: 1 / -1;
                        margin-bottom: 2px;
                    `}
                >
                    {props.header1L10nText}
                </Div>
            )}
            {props.header2L10nText && (
                <Div
                    l10nKey={`EditTab.Toolbox.LeveledReaderTool.${props.header2L10nText.replace(/\s/g, "")}`} // same deal here
                    css={css`
                        // "This Page" / "This Book" are sub-labels within a
                        // section: quieter, uppercase, spanning the full width.
                        grid-column: 1 / -1;
                        color: ${kMutedColor};
                        font-size: x-small;
                        letter-spacing: 0.1em;
                        text-transform: uppercase;
                        margin-top: 6px;
                        // Half-em breathing room before the column headers/rows
                        // that follow the "This Page"/"This Book" sub-label.
                        margin-bottom: 0.5em;
                    `}
                >
                    {props.header2L10nText}
                </Div>
            )}
            <MaxActualRow />
            {props.children}
        </div>
    );
};

// Legend explaining the green/orange coloring of the Actual figures.
const StatsLegend: FunctionComponent = () => {
    const swatch = (color: string) => css`
        display: inline-block;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: ${color};
        margin-right: 6px;
    `;
    const item = css`
        display: inline-flex;
        align-items: center;
        margin-left: 16px;
    `;
    return (
        <div
            css={css`
                display: flex;
                justify-content: flex-end;
                margin-top: 8px;
                font-size: x-small;
                color: ${kMutedColor};
            `}
        >
            <span css={item}>
                <span css={swatch(kWithinLevelColor)} />
                <Div l10nKey="EditTab.Toolbox.LeveledReaderTool.WithinLevel">
                    Within level
                </Div>
            </span>
            <span css={item}>
                <span css={swatch(kOverLevelColor)} />
                <Div l10nKey="EditTab.Toolbox.LeveledReaderTool.OverLevel">
                    Over level
                </Div>
            </span>
        </div>
    );
};

// Warning banner shown at the top of the stats when any measure with a
// limit exceeds that limit for the current level.
const OverLevelBanner: FunctionComponent<{ levelNumber: number }> = (props) => {
    return (
        <div
            css={css`
                display: flex;
                align-items: center;
                gap: 8px;
                margin: 10px 0 0 0;
                padding: 8px 10px;
                border-left: 3px solid ${kOverLevelColor};
                background-color: rgba(255, 165, 0, 0.12);
            `}
        >
            <ReportProblemOutlined
                css={css`
                    color: ${kOverLevelColor};
                    font-size: 18px;
                `}
            />
            <Span
                l10nKey="EditTab.Toolbox.LeveledReaderTool.OverLevelWarning"
                l10nParam0={props.levelNumber.toString()}
                css={css`
                    font-weight: bold;
                `}
            >
                {"This book reads above Level {0}"}
            </Span>
        </div>
    );
};

// This simple function is used in LeveledReaderStats to cut all
// of the average values down to one decimal place
function formatAverage(value: number): string {
    return value.toFixed(1);
}

// A statistic violates the current level when it exceeds the level's maximum.
// A maximum of 0 means the level does not limit this statistic at all, and
// Infinity means we don't know the limit yet (no level data loaded); neither
// counts as a violation.
function isOverMax(actualNum: number, maxNum: number): boolean {
    return maxNum != 0 && maxNum != Infinity && actualNum > maxNum;
}

// True when at least one measured statistic exceeds the current level's
// limit. Mirrors the per-row orange coloring rule in StatsRow.
function isBookOverLevel(
    model: ReturnType<typeof getTheOneReaderToolsModel>,
    stats: { [key: string]: number },
): boolean {
    const pairs: Array<[number, number | string]> = [
        [model.maxWordsPerPage(), stats["actualWordsPerPage"]],
        [
            model.maxWordsPerSentenceOnThisPage(),
            stats["actualWordsPerSentence"],
        ],
        [model.maxWordsPerBook(), stats["actualWordCount"]],
        [model.maxWordsPerPage(), stats["actualWordsPerPageBook"]],
        [model.maxUniqueWordsPerBook(), stats["actualUniqueWords"]],
        [
            model.maxAverageWordsPerSentence(),
            stats["actualAverageWordsPerSentence"],
        ],
        [model.maxAverageWordsPerPage(), stats["actualAverageWordsPerPage"]],
        [model.maxGlyphsPerWord(), stats["actualLettersPerWord"]],
        [model.maxAverageGlyphsPerWord(), stats["actualAverageGlyphsPerWord"]],
        [model.maxSentencesPerPage(), stats["actualSentencesPerPage"]],
        [model.maxSentencesPerBook(), stats["actualSentenceCount"]],
        [
            model.maxAverageSentencesPerPage(),
            stats["actualAverageSentencesPerPage"],
        ],
    ];
    // Compare against the actual value rounded to the same one decimal place
    // the rows display (see formatAverage), so the banner never disagrees with
    // the per-row coloring: e.g. a raw 5.04 shows as "5.0" within-level, so it
    // must not trip the "reads above level" banner either. Rounding is a no-op
    // for the integer stats.
    return pairs.some(([max, actual]) => {
        if (max === 0 || max === Infinity) {
            return false;
        }
        const roundedActual = Number(Number(actual).toFixed(1));
        return roundedActual > max;
    });
}

// Exported for testing.
export const LeveledReaderStats: FunctionComponent<{
    bookStats: { [key: string]: number };
}> = (props) => {
    const model = getTheOneReaderToolsModel();

    return (
        <div
            css={css`
                margin-top: 20px;
                // One set of columns for every section's rows (each StatsGrid is
                // a subgrid of this one), sized from all of them together.
                display: grid;
                // Max and Actual are auto rather than minmax(min-content, auto):
                // a min-content minimum would hold them at their headers' full
                // width, where auto respects the headers' min-width: 0 and lets
                // them shrink (see ShrinkingColumnHeader). The first column is 1fr
                // (that is, minmax(auto, 1fr)) so that it only gets what is left
                // once they are as wide as their headers: its labels can wrap,
                // while a header that doesn't fit has to shrink. Its auto minimum
                // is the longest word of its labels and of the Measure header, so
                // none of them spills into the Max column.
                grid-template-columns: 1fr auto auto;
            `}
        >
            <StatsGrid
                header1L10nText="Word Counts"
                header2L10nText="This Page"
            >
                <StatsRow
                    l10nKeySuffix="PerPage"
                    maxNum={model.maxWordsPerPage()}
                    actualNum={props.bookStats["actualWordsPerPage"]}
                    actualTestId="leveled-reader-words-this-page"
                >
                    per page
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="PerSentence"
                    maxNum={model.maxWordsPerSentenceOnThisPage()}
                    actualNum={props.bookStats["actualWordsPerSentence"]}
                    actualTestId="leveled-reader-longest-sentence-this-page"
                >
                    longest sentence
                </StatsRow>
            </StatsGrid>
            {/* Here, header2 is used instead of header1 because the header text
            "This Book" is a sub-label within the "Word Counts" section. */}
            <StatsGrid header2L10nText="This Book">
                <StatsRow
                    l10nKeySuffix="Total"
                    maxNum={model.maxWordsPerBook()}
                    actualNum={props.bookStats["actualWordCount"]}
                    actualTestId="leveled-reader-words-in-book"
                >
                    total
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="PerPage"
                    maxNum={model.maxWordsPerPage()}
                    actualNum={props.bookStats["actualWordsPerPageBook"]}
                    actualTestId="leveled-reader-words-per-page-in-book"
                >
                    per page
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="Unique"
                    maxNum={model.maxUniqueWordsPerBook()}
                    actualNum={props.bookStats["actualUniqueWords"]}
                    actualTestId="leveled-reader-unique-words-in-book"
                >
                    unique
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="MaxSentenceLength"
                    // The longest sentence in the book is measured against the same
                    // limit as the longest sentence on this page, but (as before the
                    // React conversion) we don't repeat the number in the Max column.
                    maxNum={model.maxWordsPerSentenceOnThisPage()}
                    hideMaxNum={true}
                    actualNum={props.bookStats["actualMaxWordsPerSentence"]}
                    actualTestId="leveled-reader-longest-sentence-in-book"
                >
                    longest sentence
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="Average"
                    maxNum={model.maxAverageWordsPerSentence()}
                    actualNum={props.bookStats["actualAverageWordsPerSentence"]}
                    isAverage={true}
                    actualTestId="leveled-reader-average-words-per-sentence"
                >
                    avg per sentence
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="AveragePerPage"
                    maxNum={model.maxAverageWordsPerPage()}
                    actualNum={props.bookStats["actualAverageWordsPerPage"]}
                    actualTestId="leveled-reader-average-words-per-page"
                    isAverage={true}
                >
                    avg per page
                </StatsRow>
            </StatsGrid>
            <StatsGrid header1L10nText="Word Lengths">
                <StatsRow
                    l10nKeySuffix="ThisPageLC"
                    maxNum={model.maxGlyphsPerWord()}
                    actualNum={props.bookStats["actualLettersPerWord"]}
                    actualTestId="leveled-reader-longest-word-this-page"
                >
                    this page
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="MaxInBook"
                    // Like "longest sentence" above, this shares the limit of the row
                    // above it ("this page"), so we don't repeat it in the Max column.
                    maxNum={model.maxGlyphsPerWord()}
                    hideMaxNum={true}
                    actualNum={props.bookStats["actualMaxGlyphsPerWord"]}
                    actualTestId="leveled-reader-longest-word-in-book"
                >
                    max in book
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="AverageInBook"
                    maxNum={model.maxAverageGlyphsPerWord()}
                    actualNum={props.bookStats["actualAverageGlyphsPerWord"]}
                    actualTestId="leveled-reader-average-letters-per-word"
                    isAverage={true}
                >
                    avg in book
                </StatsRow>
            </StatsGrid>
            <StatsGrid header1L10nText="Sentence Counts">
                <StatsRow
                    l10nKeySuffix="ThisPageLC"
                    maxNum={model.maxSentencesPerPage()}
                    actualNum={props.bookStats["actualSentencesPerPage"]}
                    actualTestId="leveled-reader-sentences-this-page"
                >
                    this page
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="TotalInBook"
                    maxNum={model.maxSentencesPerBook()} // this function seems to always return 0, even if all of the level maximums in the leveled reader setup are checked and given values
                    actualNum={props.bookStats["actualSentenceCount"]}
                    actualTestId="leveled-reader-sentences-in-book"
                >
                    total in book
                </StatsRow>
                <StatsRow
                    l10nKeySuffix="AverageInBook"
                    maxNum={model.maxAverageSentencesPerPage()}
                    actualNum={props.bookStats["actualAverageSentencesPerPage"]}
                    actualTestId="leveled-reader-average-sentences-per-page"
                    isAverage={true}
                >
                    avg in book
                </StatsRow>
            </StatsGrid>
        </div>
    );
};

const LeveledReaderList: FunctionComponent<{
    l10nKeySuffix: string;
    listItems: string[] | JSX.Element[];
    listHeaderText: string;
}> = (props) => {
    return (
        <div
            css={css`
                margin-top: 15px;
                margin-bottom: 5px;
            `}
        >
            <Div
                l10nKey={`EditTab.Toolbox.LeveledReaderTool.${props.l10nKeySuffix}`}
                css={readerSectionHeaderCss}
            >
                {props.listHeaderText}
            </Div>
            <ul
                css={css`
                    padding-left: 16px;
                    margin-top: 5px;
                `}
            >
                {props.listItems.map((item, index) => (
                    <li key={index}>{item}</li>
                ))}
            </ul>
        </div>
    );
};

export const LeveledReaderToolControls: FunctionComponent = () => {
    const model = getTheOneReaderToolsModel();
    // Read on every render rather than kept in state: the toolbox can mount this panel before
    // the page has loaded (BL-17436). Once the page is ready, the panel re-renders: ToolboxRoot
    // re-renders every tool's panel when the page generation changes, and newPageReady()
    // refreshes the running tool's panel through the model.
    const showTool = isReaderToolEnabledOnCurrentPage(true);

    // first, retrieve the starting stats, which are all zeroes, to avoid
    // any errors when trying to retrieve data from this dictionary
    const [bookStats, setBookStats] = useState<{ [key: string]: number }>(
        model.getStarterBookStats(),
    );

    // allows the leveled reader component to rerender whenever data changes
    const [, forceUpdate] = useReducer((x) => x + 1, 0);

    function updateState(): void {
        // only update the book stats state when all the book stats have
        // been placed in the actual book stats dictionary in the reader
        // tools model.
        if (model.areBookStatsReady()) {
            setBookStats(model.getActualBookStats());
        }
        forceUpdate();
    }

    function changeLevel(increment: boolean): void {
        if (increment) {
            model.incrementLevel();
        } else {
            model.decrementLevel();
        }
        forceUpdate();
    }

    const updateStateRef = useRef(updateState);
    updateStateRef.current = updateState;

    // This mount effect synchronizes this React component with the external reader tools model refresh callback,
    // ensuring this component rerenders whenever data changes
    useMountEffect(() => {
        model.refreshFuncLeveled = () => updateStateRef.current();
        return () => {
            model.refreshFuncLeveled = undefined;
        };
    });

    // This functions returns a list of Link components to be used
    // as list items for the LeveledReaderList component
    function getKeepInMindLinks(): JSX.Element[] {
        const linkContents = [
            "Vocabulary",
            "Formatting",
            "Predictability",
            "Illustration Support",
            "Choice of Topic",
        ];
        const linkSuffixes = [
            "Vocabulary",
            "Formatting",
            "Predictability",
            "IllustrationSupport",
            "ChoiceOfTopic",
        ];
        const listOfLinks: JSX.Element[] = [];
        for (let idx = 0; idx < linkContents.length; idx++) {
            listOfLinks.push(
                <Link
                    l10nKey={`EditTab.Toolbox.LeveledReaderTool.${linkSuffixes[idx]}`}
                    href={`api/externalLink?path=leveledRTInfo/leveledReaderInfo-en.html&fragment=${linkSuffixes[idx]}`}
                    css={css`
                        color: ${kReaderAccent};
                        text-decoration: underline;
                    `}
                >
                    {linkContents[idx]}
                </Link>,
            );
        }
        return listOfLinks;
    }

    // "For this Level" holds level-specific reminders the team entered in the
    // setup dialog. An empty reminders field comes back as [""] (one blank
    // string), so filter out blank entries; the section is only shown below
    // when something real remains.
    const levelReminders = model
        .getLevelReminders()
        .filter((reminder) => reminder.trim().length > 0);

    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                height: 100%;
                min-height: 0;
                overflow-x: hidden;
            `}
        >
            <div
                css={css`
                    display: flex;
                    flex-direction: column;
                    flex: 1 1 auto;
                    min-height: 0;
                    overflow-x: hidden;
                    // Stated rather than left implicit: this is what keeps
                    // everything reachable in a panel too short for the nav,
                    // the scrolling region's floor and the control block --
                    // the whole tool scrolls. (It is what overflow-x: hidden
                    // alone already computes to, since a non-visible axis
                    // forces the other to auto, but the fallback matters
                    // enough not to leave it as a side effect.)
                    overflow-y: auto;
                    // A single horizontal padding on the whole panel keeps
                    // every row (including "Level x of y") on one left edge,
                    // instead of each section supplying its own left margin.
                    padding: 8px 12px 0 12px;
                `}
            >
                {showTool && (
                    <>
                        {/* "Level x of y" and its arrows stay pinned at the top,
                            outside the scrolling region below, just as the
                            Decodable Reader's stage nav does. (BL-16585) */}
                        <ReaderToolNav
                            isForLeveled={true}
                            changeFunction={changeLevel}
                        />
                        {/* The stats and lists scroll here, inside the panel,
                            rather than letting the whole panel scroll. That
                            keeps the nav above and the control block below (the
                            "Book is Leveled" toggle and Set Up Levels) always
                            visible, the way the Decodable Reader's word lists
                            scroll between its fixed nav and control block. */}
                        <div
                            css={css`
                                display: flex;
                                flex-direction: column;
                                flex: 1 1 auto;
                                // A floor, not min-height:0, for the same reason
                                // the Decodable Reader's sections have one: with
                                // nothing to stop it, this region is the only
                                // shrinkable thing in the column, so in a short
                                // panel it would shrink to 0 and the stats would
                                // be invisible AND unscrollable. Kept short so it
                                // rarely forces the panel to scroll; when the
                                // panel is too short even for this, the panel
                                // scrolls as a whole (as it did before) and
                                // everything stays reachable.
                                min-height: 120px;
                                overflow-y: auto;
                                overflow-x: hidden;
                                // Reserve space for the vertical scrollbar so
                                // its appearance (when the stats grow tall)
                                // doesn't shrink/reflow the content, matching
                                // the Decodable Reader's word grids.
                                scrollbar-gutter: stable;
                            `}
                        >
                            {/* The over-level warning banner and the within/over
                                legend only make sense when at least one measure
                                is actually over the current level's limit. */}
                            {isBookOverLevel(model, bookStats) && (
                                <>
                                    <OverLevelBanner
                                        levelNumber={model.levelNumber}
                                    />
                                    <StatsLegend />
                                </>
                            )}
                            <LeveledReaderStats bookStats={bookStats} />
                            {levelReminders.length > 0 && (
                                <LeveledReaderList
                                    l10nKeySuffix="FoThisLevel"
                                    listHeaderText="For this Level"
                                    listItems={levelReminders}
                                />
                            )}
                            <LeveledReaderList
                                l10nKeySuffix="KeepInMind"
                                listHeaderText="Keep in mind"
                                listItems={getKeepInMindLinks()}
                            />
                        </div>
                    </>
                )}
                {/* Bottom group, top to bottom: Copy Book Stats, the "Book is
                    Leveled" toggle, then the Set Up Levels button last. It
                    never shrinks or scrolls: the scrolling region above takes
                    all the leftover height, so this group stays parked at the
                    bottom of the panel however tall the stats get. The toggle
                    stays mounted even when the content is hidden so the user
                    can turn the book back into a leveled reader. */}
                <div
                    css={css`
                        display: flex;
                        flex-direction: column;
                        align-items: flex-start;
                        flex: 0 0 auto;
                        gap: 8px;
                        margin-bottom: 10px;
                        ${showTool ? "padding-top: 12px;" : ""}
                    `}
                >
                    {showTool && (
                        <BloomButton
                            l10nKey="EditTab.Toolbox.LeveledReaderTool.CopyBookStatistics"
                            variant="text"
                            enabled={true}
                            hasText={true}
                            iconBeforeText={
                                <ContentCopySharp
                                    css={css`
                                        // currentColor picks up the button's
                                        // accent text color.
                                        color: currentColor;
                                    `}
                                />
                            }
                            onClick={() =>
                                model.copyLeveledReaderStatsToClipboard()
                            }
                            css={readerTextButtonCss}
                        >
                            Copy Book Stats
                        </BloomButton>
                    )}
                    <ReaderToolSwitch
                        isForLeveled={true}
                        changeDisplayFunc={forceUpdate}
                    />
                    {showTool && <ReaderSetupButton isForLeveled={true} />}
                </div>
            </div>
        </div>
    );
};
