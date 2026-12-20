import {
    classSetter,
    findPiecesOn,
    getAudioSentencesOfVisibleEditables,
    getTarget,
    kGameFinishedButtonsClass,
    kGameNextButtonClass,
    kGamePageFinishedClass,
    kGamePageHidesShowAnswerClass,
    kGamePlayAgainButtonClass,
    kGameSettingsAttribute,
    kTargetCountAttribute,
    playAllAudio,
    playCorrectOrWrongSound,
    prepareDraggables,
    readGamePageSettings,
    setReportPieceDropped,
    shuffle,
} from "bloom-player";
import { showCorrectOrWrongItems } from "./multipleChoiceRuntime";

// Playing a game page whose play comes from a script (data-game-script), in the editor's Play tab,
// by the API of design.md §3 and the states of play of §4, limited to what is decided. Scripts run
// only here; bloom-player does not load them (design §1.1).
//
// The page holds the table of tasks (data-game-tasks, §2.2) and the settings (data-game-settings,
// §2.1). Bloom imports the script, asks it what the page must supply (declareWhatGameNeeds), refuses
// a page that lacks it, and then runs the tasks in turn: it calls startGame for each with the row's
// values, counts the tries, and shows Bloom's Check, Try Again, Show Answer, Next and Play again
// buttons and the author's Correct and Wrong screens.

// The values of one task, by the names that the script declares.
export type TaskValues = Record<
    string,
    number | number[] | boolean | string | string[]
>;

// The kinds of value that a task can hold (design §3.1).
export type ValueKind =
    | "number"
    | "numbers"
    | "boolean"
    | "elementId"
    | "elementIds"
    | "thingValue";

// What a script's declareWhatGameNeeds returns (design §3.1), limited to what is decided.
export type WhatGameNeeds = {
    // The values that each row must give, by name.
    expectTaskValues: Record<string, ValueKind>;
    canPlayWithCheckButton: boolean;
    canPlayWithoutCheckButton: boolean;
    // false: the script judges no answers (design §4.17). Default true.
    judgesAnswers?: boolean;
    // true: the script drags its own pieces, and no element of the page may be a piece of Bloom's
    // dragging. Default false.
    doesOwnDragging?: boolean;
};

type AnswerResult = boolean | { isRight: boolean; wrongAnswer?: string };

// What startGame returns (design §3.2).
export type PlayingTask = {
    isPlayersAnswerRight?: () => AnswerResult | Promise<AnswerResult>;
    removeWhatCheckShowed?: () => void;
    showRightAnswer?: () => void;
    stopGame?: () => void;
    pieceWasDropped?: (
        piece: HTMLElement,
        target: HTMLElement | undefined,
    ) => boolean | void;
};

// What a script gets from Bloom (design §3.3), limited to what is decided.
export type GameHost = {
    enableCheckButton(isEnabled: boolean): void;
    playerAnsweredRight(): void;
    playerAnsweredWrong(): void;
    playerMovedRight(): void;
    playerMovedWrong(): void;
    addPoints(points: number): void;
    finishPage(): void;
    goToNextPage(): void;
    goToContentsPage(): void;
    goToPage(pageId: string): void;
    prepareDraggables(): void;
    findPiecesOn(target: HTMLElement): HTMLElement[];
    urlOfBookFile(fileName: string): string;
    playRecordingOf(textBox: HTMLElement): Promise<void>;
    readTextOf(textBox: HTMLElement): string;
    keepAcrossTasks(): Record<string, unknown>;
};

// What the module named by data-game-script exports (design §3.1).
export type GameScriptModule = {
    declareWhatGameNeeds(): WhatGameNeeds;
    startGame(page: HTMLElement, host: GameHost, task: TaskValues): PlayingTask;
};

// One row of the page's table of tasks (design §2.2).
export type TaskRow = {
    values?: TaskValues;
    // Replaces the page's allowTriesPerTask for this row.
    allowTries?: number;
};

export const kGameTasksAttribute = "data-game-tasks";

// On the page's parent in Play, as bloom-player's game classes are: a scripted page that shows no
// Check button, and one whose script judges no answers, so shows no game button (Games.less).
export const kGamePageHidesCheckClass = "game-page-hides-check";
export const kGamePageJudgesNothingClass = "game-page-judges-nothing";

// The page's rows. A page with no table has one task with no values (design §2.2). Throws when the
// attribute is not a JSON array.
export function readTaskRows(page: HTMLElement): TaskRow[] {
    const json = page.getAttribute(kGameTasksAttribute);
    if (!json) {
        return [{}];
    }
    const rows = JSON.parse(json);
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error(
            `${kGameTasksAttribute} must be a JSON array of at least one task: ${json}`,
        );
    }
    return rows;
}

// Whether a task's value is of the kind that the script declared for it (design §3.1).
function isValueOfKind(value: unknown, kind: ValueKind): boolean {
    const isList = (isItem: (item: unknown) => boolean) =>
        Array.isArray(value) && value.every(isItem);
    const isNumber = (item: unknown) =>
        typeof item === "number" && Number.isFinite(item);
    const isString = (item: unknown) => typeof item === "string";
    switch (kind) {
        case "number":
            return isNumber(value);
        case "numbers":
            return isList(isNumber);
        case "boolean":
            return typeof value === "boolean";
        case "elementId":
            return isString(value);
        case "elementIds":
            return isList(isString);
        default:
            // A thing's value may be any single value.
            return isNumber(value) || isString(value);
    }
}

// The page's settings as the JSON object it carries, including those that bloom-player's
// readGamePageSettings does not know (showCheckButton, shuffleTasks and the like).
function readSettingsObject(page: HTMLElement): Record<string, unknown> {
    const json = page.getAttribute(kGameSettingsAttribute);
    return json ? JSON.parse(json) : {};
}

// Why Bloom cannot play the page with this script, or undefined when it can (design §3.1, §2.7
// item 4). Each reason is the l10n id and English words of a message, with its one parameter.
// detail fills the message's {0}, for a message that has one.
export type ReasonToRefuse = { id: string; english: string; detail?: string };

export function findReasonToRefuse(
    page: HTMLElement,
    needs: WhatGameNeeds,
    rows: TaskRow[],
): ReasonToRefuse | undefined {
    for (const [name, kind] of Object.entries(needs.expectTaskValues ?? {})) {
        const missing = rows.findIndex((row) => !(name in (row.values ?? {})));
        if (missing >= 0) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseMissingValue",
                english:
                    "Task {0} of this page does not give a value that its game needs.",
                detail: `${missing + 1} (${name})`,
            };
        }
        const wrongKind = rows.findIndex(
            (row) => !isValueOfKind(row.values![name], kind),
        );
        if (wrongKind >= 0) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseWrongKindOfValue",
                english:
                    "Task {0} of this page gives a value of the wrong kind for its game.",
                detail: `${wrongKind + 1} (${name}: ${kind})`,
            };
        }
    }
    if (needs.judgesAnswers !== false) {
        const showCheckButton = doesPageShowCheckButton(page, needs);
        if (showCheckButton && !needs.canPlayWithCheckButton) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseCheckButton",
                english:
                    "This page has a Check button, but its game cannot be played with one.",
            };
        }
        if (!showCheckButton && !needs.canPlayWithoutCheckButton) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseNoCheckButton",
                english:
                    "This page has no Check button, but its game needs one.",
            };
        }
    }
    if (needs.doesOwnDragging && page.querySelector("[data-draggable-id]")) {
        return {
            id: "EditTab.Toolbox.DragActivity.RefuseDraggableWithOwnDragging",
            english:
                "This page's game moves its own pieces, so no element of the page may be Draggable.",
        };
    }
    return undefined;
}

// Whether the page shows a Check button: its showCheckButton setting, or, when it names none,
// whether the script can play with one (design §2.1 gives true as the default; a script that cannot
// play with Check, such as the Mouse game, would otherwise be refused on every page that leaves the
// setting out).
function doesPageShowCheckButton(
    page: HTMLElement,
    needs: WhatGameNeeds,
): boolean {
    const setting = readSettingsObject(page).showCheckButton;
    return typeof setting === "boolean"
        ? setting
        : needs.canPlayWithCheckButton;
}

// Bloom's own check, for a page with Check whose script gives no isPlayersAnswerRight (design §2.7
// item 2): every piece that has a target is on it, except that a target whose answer is a count
// holds that many of its own pieces. A target that the page's language hides asks nothing.
export function isDragAnswerRight(page: HTMLElement): boolean {
    const countTargets = Array.from(
        page.querySelectorAll<HTMLElement>(`[${kTargetCountAttribute}]`),
    );
    const piecesRight = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    ).every((piece) => {
        const target = getTarget(piece);
        if (!target || isHidden(target) || countTargets.includes(target)) {
            return true;
        }
        return findPiecesOn(target).includes(piece);
    });
    const countsRight = countTargets.every((target) => {
        if (isHidden(target)) return true;
        const ownId = target.getAttribute("data-target-of");
        const wanted = parseInt(
            target.getAttribute(kTargetCountAttribute)!,
            10,
        );
        return (
            findPiecesOn(target).filter(
                (piece) => piece.getAttribute("data-draggable-id") === ownId,
            ).length === wanted
        );
    });
    return piecesRight && countsRight;
}

const isHidden = (elt: HTMLElement) =>
    elt.offsetWidth === 0 && elt.offsetHeight === 0;

// What the host of the Play tab gives a scripted page.
export type ScriptedPageOptions = {
    // What Next on the finished page does, and host.goToNextPage and the like: the Play tab turns no
    // pages, so they end play and leave the author on the page.
    endPlay: () => void;
    // The words of the Next and Play again buttons.
    getButtonWords: () => { next: string; playAgain: string };
};

// The state of play of one task (design §4.16).
type PlayState = "playing" | "checking" | "result" | "finished";

// Keeps the player's taps, clicks and drags from reaching anything on the page, such as the
// ordinary game that bloom-player set up there, until the function it returns is called. Its
// listeners capture at the page, so they run before those of the page's buttons and pieces.
export function blockPagePlay(page: HTMLElement): () => void {
    const block = (e: Event) => {
        e.stopImmediatePropagation();
        e.preventDefault();
    };
    const types = ["pointerdown", "mousedown", "touchstart", "click"];
    types.forEach((type) =>
        page.addEventListener(type, block, { capture: true }),
    );
    return () =>
        types.forEach((type) =>
            page.removeEventListener(type, block, { capture: true }),
        );
}

// The play of a scripted page, ready to start, or why Bloom refuses to play the page: it lacks
// what the script needs, or its table of tasks or its settings cannot be read.
export function makeScriptedPagePlay(
    page: HTMLElement,
    module: GameScriptModule,
    needs: WhatGameNeeds,
    restoreAuthoredState: () => void,
    options: ScriptedPageOptions,
): ScriptedPagePlay | ReasonToRefuse {
    try {
        const rows = readTaskRows(page);
        return (
            findReasonToRefuse(page, needs, rows) ??
            new ScriptedPagePlay(
                page,
                module,
                needs,
                rows,
                restoreAuthoredState,
                options,
            )
        );
    } catch (e) {
        return {
            id: "EditTab.Toolbox.DragActivity.RefuseUnreadable",
            english:
                "Bloom cannot read this page's game settings or tasks: {0}",
            detail: (e as Error).message,
        };
    }
}

// Playing one scripted page from its first task to its finish, and again with Play again.
export class ScriptedPagePlay {
    private readonly settings: ReturnType<typeof readGamePageSettings>;
    private readonly rawSettings: Record<string, unknown>;
    private readonly judgesAnswers: boolean;
    private readonly showCheckButton: boolean;
    // The order in which the rows play, after any shuffle.
    private order: number[] = [];
    private taskNumber = 0;
    private triesUsed = 0;
    private task: PlayingTask = {};
    private state: PlayState = "playing";
    private checkEnabled = false;
    // What the script keeps across the page's tasks (host.keepAcrossTasks).
    private readonly kept: Record<string, unknown> = {};
    // The page's score while it is open: tasks right, and points (one per task right, plus
    // addPoints). Nothing shows it yet (design §4.19).
    public tasksRight = 0;
    public points = 0;
    public movesRight = 0;
    public movesWrong = 0;
    // Counts the tasks started (and play ending), so that a report from a task that has ended, or
    // from after play ended, is ignored: each task gets a host of its own.
    private generation = 0;

    // restoreAuthoredState puts the page back as it was recorded before the first task (design
    // §4.1), which the caller did.
    public constructor(
        private readonly page: HTMLElement,
        private readonly module: GameScriptModule,
        private readonly needs: WhatGameNeeds,
        private readonly rows: TaskRow[],
        private readonly restoreAuthoredState: () => void,
        private readonly options: ScriptedPageOptions,
    ) {
        this.settings = readGamePageSettings(page);
        this.rawSettings = readSettingsObject(page);
        this.judgesAnswers = needs.judgesAnswers !== false;
        this.showCheckButton =
            this.judgesAnswers && doesPageShowCheckButton(page, needs);
    }

    public start(): void {
        this.page.addEventListener("click", this.handleButtonClick, {
            capture: true,
        });
        this.orderRows();
        this.startTask(0);
    }

    // Ends play: the script stops, and the page is as the author made it.
    public stop(): void {
        this.generation++;
        this.state = "finished";
        this.page.removeEventListener("click", this.handleButtonClick, {
            capture: true,
        });
        setReportPieceDropped(() => {});
        this.task.stopGame?.();
        this.restoreAuthoredState();
        classSetter(this.page, kGamePageHidesCheckClass, false);
        classSetter(this.page, kGamePageJudgesNothingClass, false);
    }

    private orderRows(): void {
        const order = this.rows.map((_, i) => i);
        this.order =
            this.rawSettings.shuffleTasks === true ? shuffle(order) : order;
    }

    private get row(): TaskRow {
        return this.rows[this.order[this.taskNumber]];
    }

    // Design §4.2.
    private startTask(taskNumber: number): void {
        this.taskNumber = taskNumber;
        this.triesUsed = 0;
        this.startGameOfTask();
    }

    private startGameOfTask(): void {
        this.state = "playing";
        this.setUpButtonsForPlaying();
        this.restartVideos();
        const values = this.row.values ?? {};
        this.generation++;
        const host = this.makeHost(this.generation);
        this.task = this.module.startGame(this.page, host, values) ?? {};
        setReportPieceDropped((piece, target) =>
            this.state === "playing"
                ? this.task.pieceWasDropped?.(piece, target)
                : false,
        );
        const role = this.rawSettings.playRecordingAtTaskStart;
        if (typeof role === "string") {
            const textBox = this.page.querySelector<HTMLElement>(
                `[data-game-role="${role}"]`,
            );
            if (textBox) {
                void host.playRecordingOf(textBox);
            }
        }
    }

    // Each task starts the page's videos from their beginning (design §2.3 and §4.2): the start of
    // the clip that the author trimmed. The videos of the Correct and Wrong screens wait for their
    // answer (showCorrectOrWrongItems plays them). A video that the browser will not play now (no
    // source, or a playback rule) stays at its start.
    private restartVideos(): void {
        this.page.querySelectorAll("video").forEach((video) => {
            video.pause();
            if (video.closest(".drag-item-correct, .drag-item-wrong")) {
                return;
            }
            video.currentTime = readClipStart(video);
            void Promise.resolve()
                .then(() => video.play())
                .catch(() => {});
        });
    }

    private get checkButton(): HTMLButtonElement | null {
        return this.page.querySelector<HTMLButtonElement>(".check-button");
    }

    // Check disabled (if the page has it), and no other button.
    private setUpButtonsForPlaying(): void {
        this.removeResultScreen();
        this.removeAddedButtons();
        // Games.less hides the buttons by these classes.
        classSetter(this.page, kGamePageHidesCheckClass, !this.showCheckButton);
        classSetter(
            this.page,
            kGamePageJudgesNothingClass,
            !this.judgesAnswers,
        );
        classSetter(
            this.page,
            kGamePageHidesShowAnswerClass,
            !this.settings.offerShowAnswer,
        );
        this.setCheckEnabled(false);
    }

    private setCheckEnabled(isEnabled: boolean): void {
        this.checkEnabled = isEnabled;
        const check = this.checkButton;
        if (check) {
            check.disabled = !isEnabled;
            check.style.opacity = isEnabled ? "" : "0.4";
        }
    }

    private removeResultScreen(): void {
        classSetter(this.page, "drag-activity-correct", false);
        classSetter(this.page, "drag-activity-wrong", false);
        classSetter(this.page, "drag-activity-solution", false);
        classSetter(this.page, kGamePageFinishedClass, false);
    }

    private removeAddedButtons(): void {
        this.page
            .querySelectorAll(`.${kGameFinishedButtonsClass}`)
            .forEach((row) => row.remove());
    }

    private handleButtonClick = (e: MouseEvent): void => {
        const button = (e.target as Element).closest(
            ".check-button, .try-again-button, .show-correct-button",
        );
        if (!button) {
            return;
        }
        // The drag games' own listeners on these buttons must not run.
        e.stopImmediatePropagation();
        e.preventDefault();
        if (button.classList.contains("check-button")) {
            this.check();
        } else if (button.classList.contains("try-again-button")) {
            this.tryAgain();
        } else {
            this.showAnswer();
        }
    };

    // Design §4.4.
    private check(): void {
        if (this.state !== "playing" || !this.checkEnabled) {
            return;
        }
        this.state = "checking";
        const cover = this.coverPage();
        const answer = this.task.isPlayersAnswerRight
            ? this.task.isPlayersAnswerRight()
            : isDragAnswerRight(this.page);
        const generation = this.generation;
        Promise.resolve(answer).then((result) => {
            cover.remove();
            // Play may have ended, or moved on, while the script worked out its answer.
            if (generation !== this.generation || this.state !== "checking") {
                return;
            }
            const isRight =
                typeof result === "boolean" ? result : result.isRight;
            if (isRight) {
                this.answeredRight();
            } else {
                this.answeredWrong();
            }
        });
    }

    // A clear layer over the page, so that the player's moves do not reach the page while the
    // script works out its answer.
    private coverPage(): HTMLElement {
        const cover = this.page.ownerDocument.createElement("div");
        cover.classList.add("bloom-ui", "game-check-cover");
        cover.style.cssText = "position:absolute;inset:0;z-index:100000";
        this.page.appendChild(cover);
        return cover;
    }

    // Design §4.5.
    private answeredRight(): void {
        if (!this.judgesAnswers || !this.isAnswerAwaited()) {
            return;
        }
        this.state = "result";
        this.tasksRight++;
        this.points++;
        this.showResultScreen(true);
        this.offerNextOrFinish();
    }

    // Design §4.6 and §4.9.
    private answeredWrong(): void {
        if (!this.judgesAnswers || !this.isAnswerAwaited()) {
            return;
        }
        this.state = "result";
        this.triesUsed++;
        const limit = this.row.allowTries ?? this.settings.allowTriesPerTask;
        this.showResultScreen(false);
        if (limit !== undefined && this.triesUsed >= limit) {
            if (this.rawSettings.showAnswerWhenTriesRunOut === true) {
                this.task.showRightAnswer?.();
            }
            this.offerNextOrFinish();
        } else if (this.rawSettings.showResultScreens === false) {
            // The game shows its own feedback, and no Wrong screen offers Try Again, so play goes on.
            this.state = "playing";
        }
    }

    // A finished answer counts while the task is being played (on a page without Check, the script
    // reports it then) or while Check waits for the script.
    private isAnswerAwaited(): boolean {
        return this.state === "playing" || this.state === "checking";
    }

    private showResultScreen(isRight: boolean): void {
        if (this.rawSettings.showResultScreens === false) {
            return;
        }
        showCorrectOrWrongItems(this.page, isRight);
    }

    // Design §4.7.
    private tryAgain(): void {
        if (this.state !== "result") {
            return;
        }
        classSetter(this.page, "drag-activity-wrong", false);
        // Play goes on from the player's work only when nothing that the check showed is left on
        // the page: Bloom's own check shows nothing there, and a script that judges takes away
        // what it showed with removeWhatCheckShowed. For any other script (one that reports its
        // own answers, like the Mouse game), Try Again is a fresh start, whatever the page's
        // setting.
        const bloomChecked =
            this.showCheckButton && !this.task.isPlayersAnswerRight;
        if (
            this.settings.tryAgainKeepsPlayersWork &&
            (bloomChecked || this.task.removeWhatCheckShowed)
        ) {
            this.task.removeWhatCheckShowed?.();
            // Check stays enabled, as it was when the player pressed it.
            this.state = "playing";
            return;
        }
        this.task.stopGame?.();
        // Every task starts from the page as the author made it (design §4.1).
        this.restoreAuthoredState();
        this.startGameOfTask();
    }

    // Design §4.8.
    private showAnswer(): void {
        if (this.state !== "result") {
            return;
        }
        classSetter(this.page, "drag-activity-wrong", false);
        classSetter(this.page, "drag-activity-solution", true);
        this.task.showRightAnswer?.();
        this.offerNextOrFinish();
    }

    // After a task ends: Next to the next task, or, after the last one, the finished page.
    private offerNextOrFinish(): void {
        if (this.taskNumber + 1 >= this.order.length) {
            this.finishPage();
            return;
        }
        // Try Again and Show Answer no longer apply; Next takes their place.
        classSetter(this.page, kGamePageFinishedClass, true);
        this.addButtons([
            {
                className: kGameNextButtonClass,
                words: this.options.getButtonWords().next,
                action: () => this.nextTask(),
            },
        ]);
    }

    // Design §4.10.
    private nextTask(): void {
        this.task.stopGame?.();
        this.restoreAuthoredState();
        this.removeAddedButtons();
        this.startTask(this.taskNumber + 1);
    }

    // Design §4.11.
    private finishPage(): void {
        this.state = "finished";
        this.removeAddedButtons();
        // A page that judges nothing shows no game button, even when its script finishes it
        // (design §4.17).
        if (!this.judgesAnswers) {
            return;
        }
        classSetter(this.page, kGamePageFinishedClass, true);
        const words = this.options.getButtonWords();
        this.addButtons([
            {
                className: kGamePlayAgainButtonClass,
                words: words.playAgain,
                action: () => this.playAgain(),
            },
            {
                className: kGameNextButtonClass,
                words: words.next,
                action: () => this.options.endPlay(),
            },
        ]);
    }

    private playAgain(): void {
        this.task.stopGame?.();
        this.restoreAuthoredState();
        this.tasksRight = 0;
        this.points = 0;
        this.orderRows();
        this.startTask(0);
    }

    // Next and Play again sit in one row where Check is, as on Bloom's other game pages
    // (gamePagePlay.ts in bloom-player), so Games.less styles them.
    private addButtons(
        buttons: { className: string; words: string; action: () => void }[],
    ): void {
        const doc = this.page.ownerDocument;
        const row = doc.createElement("div");
        row.classList.add(kGameFinishedButtonsClass, "bloom-ui");
        for (const button of buttons) {
            const element = doc.createElement("button");
            element.classList.add("game-button", button.className);
            element.textContent = button.words;
            element.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                button.action();
            });
            row.appendChild(element);
        }
        const check = this.checkButton;
        const style = check?.getAttribute("style");
        if (style) {
            row.setAttribute("style", style);
            row.style.display = "";
            row.style.opacity = "";
        }
        this.page.appendChild(row);
    }

    // The host for one task. Its reports count only while that task is the one being played.
    private makeHost(generation: number): GameHost {
        const page = this.page;
        const live = () => generation === this.generation;
        return {
            enableCheckButton: (isEnabled) => {
                if (live() && this.state === "playing") {
                    this.setCheckEnabled(isEnabled);
                }
            },
            playerAnsweredRight: () => live() && this.answeredRight(),
            playerAnsweredWrong: () => live() && this.answeredWrong(),
            playerMovedRight: () => live() && this.reportMove(true),
            playerMovedWrong: () => live() && this.reportMove(false),
            addPoints: (points) => {
                if (live()) {
                    this.points += points;
                }
            },
            finishPage: () => {
                if (live() && this.state !== "finished") {
                    this.finishPage();
                }
            },
            goToNextPage: () => live() && this.options.endPlay(),
            goToContentsPage: () => live() && this.options.endPlay(),
            goToPage: (_pageId) => live() && this.options.endPlay(),
            prepareDraggables: () => {
                if (live()) {
                    prepareDraggables(page);
                }
            },
            findPiecesOn: (target) => findPiecesOn(target),
            urlOfBookFile: (fileName) =>
                new URL(fileName, page.ownerDocument.baseURI).href,
            playRecordingOf: (textBox) => {
                if (live()) {
                    playAllAudio(
                        getAudioSentencesOfVisibleEditables(textBox),
                        page,
                    );
                }
                return Promise.resolve();
            },
            readTextOf: (textBox) => readTextOf(textBox),
            keepAcrossTasks: () => this.kept,
        };
    }

    // Design §4.3: a short sound, and no try used.
    // A move counts only while the player is playing, not while a result shows or after the page
    // is finished.
    private reportMove(isRight: boolean): void {
        if (this.state !== "playing") {
            return;
        }
        if (isRight) {
            this.movesRight++;
        } else {
            this.movesWrong++;
        }
        if (this.judgesAnswers) {
            playCorrectOrWrongSound(this.page, isRight, () => {});
        }
    }
}

// Where a video's clip starts, in seconds: the start of the media fragment (#t=start,end) that the
// Sign Language tool's Trim writes into the video's source, or 0 for a video that is not trimmed.
export function readClipStart(video: HTMLVideoElement): number {
    const src =
        video.querySelector("source")?.getAttribute("src") ??
        video.getAttribute("src") ??
        "";
    const start = /#t=([\d.]+)/.exec(src)?.[1];
    return start ? parseFloat(start) : 0;
}

// The text of a text box in the language that the page shows, as plain text (design §2.8): the
// text of its editable that is showing, or of the text box itself when it is one.
export function readTextOf(textBox: HTMLElement): string {
    const showing =
        textBox.querySelector<HTMLElement>(
            ".bloom-editable.bloom-visibility-code-on",
        ) ?? textBox;
    return (showing.textContent ?? "").trim();
}

// Record every node under `root`: each element's attributes and children, and each text node's
// text. Returns a function that puts all of them back in place, so that elements the script added
// are removed, elements it removed or moved return, and changed attributes and text revert, while
// every recorded node keeps its identity (CKEditor and the canvas element code hold references to
// them). Uses nodeType, not instanceof, because the page is in another frame.
export function recordDomState(root: HTMLElement): () => void {
    const records: {
        node: Node;
        attributes?: Map<string, string>;
        children?: Node[];
        text?: string;
    }[] = [];
    const walk = (node: Node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
            const element = node as Element;
            records.push({
                node,
                attributes: new Map(
                    Array.from(element.attributes).map((a) => [
                        a.name,
                        a.value,
                    ]),
                ),
                children: Array.from(node.childNodes),
            });
        } else if (
            node.nodeType === Node.TEXT_NODE ||
            node.nodeType === Node.COMMENT_NODE
        ) {
            records.push({ node, text: node.nodeValue ?? "" });
        }
        node.childNodes.forEach(walk);
    };
    walk(root);
    return () => {
        for (const record of records) {
            if (record.attributes) {
                const element = record.node as Element;
                Array.from(element.attributes).forEach((a) => {
                    if (!record.attributes!.has(a.name)) {
                        element.removeAttribute(a.name);
                    }
                });
                record.attributes.forEach((value, name) => {
                    if (element.getAttribute(name) !== value) {
                        element.setAttribute(name, value);
                    }
                });
                const current = element.childNodes;
                const wanted = record.children!;
                const isSame =
                    current.length === wanted.length &&
                    wanted.every((child, i) => current[i] === child);
                if (!isSame) {
                    element.replaceChildren(...wanted);
                }
            } else if (record.node.nodeValue !== record.text) {
                record.node.nodeValue = record.text!;
            }
        }
    };
}
