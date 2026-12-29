// The buttons of a game page (Check, Try Again, Show Answer, Next and Play again) as one object that the author can select and move, in the Start, Correct and
// Wrong tabs. It shows copies of the buttons that a reader gets in the state of the tab. The page's own three buttons stay in its HTML, out of sight in these tabs, and
// are placed along with it. bloom-player's gameButtonsPlace.ts has the rules, and docs/scripted-games/game-buttons.md describes what is saved.
//
// It is not a canvas element: it can't be deleted, resized or put behind something, and it stands in front of the canvas, as the buttons do in play.

import {
    ButtonsPlace,
    ButtonsState,
    canButtonsMove,
    choosePlace,
    findGameButton,
    formatButtonsPlace,
    GameButton,
    getButtonsOf,
    getButtonsPlace,
    getDirectionOfPage,
    getPageOfButtons,
    kButtonGap,
    kButtonsPlaceAttributes,
    kButtonWidth,
    makePictureOfFinishedButtons,
    placeGameButtons,
    putRowAt,
    setGameButtonWords,
} from "bloom-player";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import { theOneUndoStack } from "../../undo/UndoStack";
import {
    PutBack,
    removeGameButtonsMenu,
    showGameButtonsMenu,
} from "./GameButtonsMenu";

export const kGameButtonsObjectClass = "game-buttons-object";

// How much wider the words may be in another language.
const kLongerWords = 1.5;
// What a drag, or an arrow key, moves it by, in the pixels of the page: as for a canvas element. With Ctrl, 1.
const kStep = 10;
// How far the caption stays from the sides of the page.
const kCaptionMargin = 6;
// The pointer has to go so far, in the pixels of the screen, before it moves anything.
const kSlop = 3;

// Where the template puts Try Again and Show Answer.
const kTemplateStyles = {
    tryAgain: "right: 130px; bottom: 10px",
    showAnswer: "right: 70px; bottom: 10px",
};
const kButtons = ["check", "tryAgain", "showAnswer"] as const;

// All that moving the buttons changes on the page, to put back with Undo.
type SavedPlaces = {
    attributes: (string | null)[];
    styles: (string | null | undefined)[];
};

// The words on the buttons, or the name of the picture on them, and what names the whole row.
const words: Record<GameButton | "all", string> = {
    all: "Game buttons: {0}",
    check: "Check",
    tryAgain: "Try Again",
    showAnswer: "Show Answer",
    playAgain: "Play again",
    next: "Next",
};
const kWordIds: Record<GameButton | "all", string> = {
    all: "GameButtons.Label",
    check: "GameButtons.Check",
    tryAgain: "GameButtons.TryAgain",
    showAnswer: "GameButtons.ShowAnswer",
    playAgain: "PlayAgainButton",
    next: "NextButton",
};
let areWordsAsked = false;

export class GameButtonsObject {
    private page: HTMLElement | undefined;
    private object: HTMLElement | undefined;
    private observer: MutationObserver | undefined;
    private isSelected = false;
    private drag:
        | { x: number; y: number; left: number; top: number; hasMoved: boolean }
        | undefined;

    // deselectOthers: only one thing on the page is selected.
    public constructor(private deselectOthers: () => void) {}

    // Starts showing the buttons for editing. Does nothing on a page that has none of this kind.
    public start(page: HTMLElement | null): void {
        this.stop();
        if (!page || !canButtonsMove(page)) return;
        this.page = page;
        this.askForWords();
        // The class around the page says which tab shows, and the settings say which buttons there are.
        this.observer = new MutationObserver(() => {
            // A drag shows the object itself where it goes.
            if (!this.drag) this.refresh();
        });
        this.observer.observe(page.parentElement!, {
            attributes: true,
            attributeFilter: ["class"],
        });
        this.observer.observe(page, {
            attributes: true,
            attributeFilter: [
                "data-game-settings",
                "data-game-script-uses",
                ...Object.values(kButtonsPlaceAttributes),
            ],
        });
        document.addEventListener("pointerdown", this.handlePointerDown, true);
        document.addEventListener("keydown", this.handleKeyDown, true);
        this.refresh();
    }

    // Leaves nothing of it on the page.
    public stop(): void {
        this.observer?.disconnect();
        this.observer = undefined;
        document.removeEventListener(
            "pointerdown",
            this.handlePointerDown,
            true,
        );
        document.removeEventListener("keydown", this.handleKeyDown, true);
        this.endDrag();
        this.select(false);
        this.object?.remove();
        this.object = undefined;
        this.page = undefined;
    }

    // Undefined in Play, which has the real buttons.
    private getState(): ButtonsState | undefined {
        const around = this.page?.parentElement?.classList;
        if (!around || around.contains("drag-activity-play")) return undefined;
        if (around.contains("drag-activity-correct")) return "correct";
        return around.contains("drag-activity-wrong") ? "wrong" : "start";
    }

    private refresh(): void {
        const page = this.page!;
        const state = this.getState();
        const buttons = state ? getButtonsOf(page, state) : [];
        const old = this.object;
        this.object = undefined;
        if (state && buttons.length > 0) {
            // What the page's buttons have to show to older players can depend on the settings.
            placeGameButtons(page, false);
            this.object = this.makeObject(page, buttons);
            getPageOfButtons(page)!.appendChild(this.object);
            this.putAtItsPlace(state, buttons);
        }
        old?.remove();
        this.select(this.isSelected && !!this.object);
    }

    // Names the row and all the buttons that the page can show in it.
    private getLabel(page: HTMLElement): string {
        const all = new Set(
            (["start", "wrong", "correct"] as const).flatMap((state) =>
                getButtonsOf(page, state),
            ),
        );
        return words.all.replace(
            "{0}",
            Array.from(all, (button) => words[button]).join(", "),
        );
    }

    private makeObject(page: HTMLElement, buttons: GameButton[]): HTMLElement {
        const object = document.createElement("div");
        // bloom-ui keeps it out of what Bloom saves.
        object.className = `bloom-ui ${kGameButtonsObjectClass}`;
        object.tabIndex = -1;
        if (buttons.includes("next")) {
            object.appendChild(makePictureOfFinishedButtons(page));
        } else {
            const inOrder =
                getDirectionOfPage(page) === "rtl"
                    ? [...buttons].reverse()
                    : buttons;
            inOrder.forEach((name) => {
                const button = findGameButton(
                    page,
                    name as (typeof kButtons)[number],
                )!.cloneNode(true) as HTMLElement;
                button.removeAttribute("style");
                button.removeAttribute("id");
                button.tabIndex = -1;
                object.appendChild(button);
            });
        }
        const caption = document.createElement("div");
        caption.className = "game-buttons-caption";
        const label = document.createElement("span");
        label.textContent = this.getLabel(page);
        caption.appendChild(label);
        object.appendChild(caption);
        object.setAttribute("role", "group");
        object.setAttribute("aria-label", label.textContent);
        object.addEventListener("pointerenter", () => this.placeCaption());
        object.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.deselectOthers();
            this.select(true, true);
        });
        // Nothing in it does anything.
        object.querySelectorAll("button").forEach((button) => {
            button.tabIndex = -1;
        });
        return object;
    }

    private putAtItsPlace(state: ButtonsState, buttons: GameButton[]): void {
        const page = this.page!;
        const object = this.object!;
        const place = getButtonsPlace(page, state);
        this.setCaptionSide(!place || place.edge === "bottom");
        if (place) {
            putRowAt(object, place);
            return;
        }
        // Nobody has moved it: where the page's own buttons are, and the reader sees them.
        const around = getPageOfButtons(page)!;
        const ends = (["check", "tryAgain", "showAnswer"] as const).map(
            (name) => {
                const button = findGameButton(page, name);
                if (!button) return { right: 10, bottom: 10 };
                return {
                    right:
                        around.clientWidth -
                        button.offsetLeft -
                        button.offsetWidth,
                    bottom:
                        around.clientHeight -
                        button.offsetTop -
                        button.offsetHeight,
                };
            },
        );
        const [check, tryAgain, showAnswer] = ends;
        let end = check;
        if (buttons.includes("tryAgain")) {
            end =
                buttons.includes("showAnswer") ||
                getDirectionOfPage(page) === "rtl"
                    ? showAnswer
                    : tryAgain;
        }
        object.style.right = `${end.right}px`;
        object.style.bottom = `${end.bottom}px`;
    }

    // The caption, with the menu button of a selected row, is above a row in the lower half of the page.
    private setCaptionSide(isAbove: boolean): void {
        this.object!.classList.toggle("game-buttons-caption-above", isAbove);
    }

    // Puts the caption over or under the middle of the row, or as near to that as it can be without leaving the page.
    private placeCaption(): void {
        const caption = this.object?.querySelector<HTMLElement>(
            ".game-buttons-caption",
        );
        if (!caption) return;
        const pageWidth = getPageOfButtons(this.page!)!.clientWidth;
        caption.style.maxWidth = `${pageWidth - 2 * kCaptionMargin}px`;
        const { left } = this.getCorner();
        const middle = left + this.object!.offsetWidth / 2;
        const width = caption.offsetWidth;
        const wanted = Math.max(
            kCaptionMargin,
            Math.min(middle - width / 2, pageWidth - kCaptionMargin - width),
        );
        caption.style.left = `${wanted - left}px`;
    }

    // ---------- selecting ----------

    private select(isSelected: boolean, opensMenu = false): void {
        this.isSelected = isSelected;
        this.object?.classList.toggle("game-buttons-selected", isSelected);
        this.object
            ?.querySelectorAll(".game-buttons-room")
            .forEach((room) => room.remove());
        if (!isSelected || !this.object) {
            removeGameButtonsMenu();
            return;
        }
        const state = this.getState()!;
        showGameButtonsMenu(
            this.object.querySelector<HTMLElement>(".game-buttons-caption")!,
            this.getPutBack(state),
            () => this.putBackWithOthers(state),
            () => this.placeCaption(),
            opensMenu,
        );
        this.placeCaption();
    }

    // Whether the command that puts the row where it is on the other tabs can be used ("enabled"), or has nothing to do there because the row has no place of its own
    // ("disabled"). "none" where no other tab shows a row in the place that all share, such as a page that shows buttons on Correct alone.
    private getPutBack(state: ButtonsState): PutBack {
        const page = this.page!;
        const hasOwnPlace = (s: ButtonsState) =>
            s !== "start" && page.hasAttribute(kButtonsPlaceAttributes[s]);
        const isPlaceShared = (["start", "wrong", "correct"] as const).some(
            (other) =>
                other !== state &&
                !hasOwnPlace(other) &&
                getButtonsOf(page, other).length > 0,
        );
        if (!isPlaceShared) return "none";
        return hasOwnPlace(state) ? "enabled" : "disabled";
    }

    // The room that the widest words may take in another language, on the side to which the row grows. It shows only while the row is dragged,
    // when it says why the row can't go further. At rest it would be an empty box that nothing explains.
    private showRoom(place: ButtonsPlace): void {
        let room =
            this.object!.querySelector<HTMLElement>(".game-buttons-room");
        if (!room) {
            room = document.createElement("div");
            room.className = "game-buttons-room";
            this.object!.prepend(room);
        }
        room.style.width = `${this.getRoom()}px`;
        room.style.left = "";
        room.style.right = "";
        room.style.transform = "";
        if (place.side === "center") {
            room.style.left = "50%";
            room.style.transform = "translateX(-50%)";
        } else {
            room.style[place.side] = "0";
        }
    }

    private getRoom(): number {
        const page = this.page!;
        const states: ButtonsState[] = ["start", "wrong", "correct"];
        const all = states.map((state) => getButtonsOf(page, state));
        let widest = this.object!.offsetWidth;
        if (all.some((buttons) => buttons.includes("showAnswer"))) {
            widest = Math.max(widest, 2 * kButtonWidth + kButtonGap);
        }
        if (all.some((buttons) => buttons.includes("next"))) {
            const picture = makePictureOfFinishedButtons(page);
            picture.style.position = "absolute";
            this.object!.appendChild(picture);
            widest = Math.max(widest, picture.offsetWidth * kLongerWords);
            picture.remove();
        }
        return Math.min(widest, getPageOfButtons(page)!.clientWidth);
    }

    // ---------- moving ----------

    private choosePlaceAt(
        left: number,
        top: number,
        step: number,
    ): ButtonsPlace {
        const around = getPageOfButtons(this.page!)!;
        return choosePlace(
            {
                left,
                top,
                width: this.object!.offsetWidth,
                height: this.object!.offsetHeight,
            },
            { width: around.clientWidth, height: around.clientHeight },
            this.getRoom(),
            step,
        );
    }

    // The left and top of the object in the pixels of the page. (offsetLeft doesn't know the transform of a row that stands in the middle.)
    private getCorner(): { left: number; top: number } {
        const around = getPageOfButtons(this.page!)!;
        const outer = around.getBoundingClientRect();
        const box = this.object!.getBoundingClientRect();
        const zoom = this.getZoom();
        return {
            left: (box.left - outer.left) / zoom,
            top: (box.top - outer.top) / zoom,
        };
    }

    private getZoom(): number {
        const around = getPageOfButtons(this.page!)!;
        return around.getBoundingClientRect().width / around.offsetWidth || 1;
    }

    private handlePointerDown = (e: PointerEvent): void => {
        const target = e.target as Element;
        if (target.closest?.(".game-buttons-caption, .MuiPopover-root")) return;
        if (!this.object?.contains(target)) {
            if (this.isSelected) this.select(false);
            return;
        }
        // The canvas behind it must not hear of this.
        e.stopPropagation();
        e.preventDefault();
        if (e.button !== 0) return;
        this.deselectOthers();
        (document.activeElement as HTMLElement | null)?.blur?.();
        this.select(true);
        this.drag = {
            x: e.clientX,
            y: e.clientY,
            ...this.getCorner(),
            hasMoved: false,
        };
        document.addEventListener("pointermove", this.handlePointerMove, true);
        document.addEventListener("pointerup", this.handlePointerUp, true);
        document.addEventListener("pointercancel", this.handlePointerUp, true);
    };

    private handlePointerMove = (e: PointerEvent): void => {
        const { drag } = this;
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.hasMoved && Math.hypot(dx, dy) < kSlop) return;
        drag.hasMoved = true;
        e.stopPropagation();
        e.preventDefault();
        const zoom = this.getZoom();
        const place = this.choosePlaceAt(
            drag.left + dx / zoom,
            drag.top + dy / zoom,
            e.ctrlKey ? 1 : kStep,
        );
        removeGameButtonsMenu();
        putRowAt(this.object!, place);
        this.setCaptionSide(place.edge === "bottom");
        this.showRoom(place);
        this.placeCaption();
        this.placeOfDrag = place;
    };
    private placeOfDrag: ButtonsPlace | undefined;

    private handlePointerUp = (e: PointerEvent): void => {
        const place = this.placeOfDrag;
        this.endDrag();
        if (!place) return;
        e.stopPropagation();
        this.moveTo(place);
    };

    private endDrag(): void {
        this.drag = undefined;
        this.placeOfDrag = undefined;
        document.removeEventListener(
            "pointermove",
            this.handlePointerMove,
            true,
        );
        document.removeEventListener("pointerup", this.handlePointerUp, true);
        document.removeEventListener(
            "pointercancel",
            this.handlePointerUp,
            true,
        );
    }

    private handleKeyDown = (e: KeyboardEvent): void => {
        if (!this.isSelected || !this.object) return;
        const moves: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
        };
        const move = moves[e.key];
        // It can't be deleted, and nothing else is selected that could be.
        const isDelete = e.key === "Delete" || e.key === "Backspace";
        if (e.key === "Escape") this.select(false);
        if (!move && !isDelete) return;
        if ((e.target as Element).closest?.(".MuiPopover-root")) return;
        e.preventDefault();
        e.stopPropagation();
        if (!move) return;
        const step = e.ctrlKey ? 1 : kStep;
        const { left, top } = this.getCorner();
        this.moveTo(
            this.choosePlaceAt(left + move[0] * step, top + move[1] * step, 0),
        );
    };

    // Moving it on Start moves it in every state that has no place of its own. On the other tabs, only that state gets another place.
    private moveTo(place: ButtonsPlace): void {
        const state = this.getState()!;
        this.change(() =>
            this.page!.setAttribute(
                kButtonsPlaceAttributes[state],
                formatButtonsPlace(place),
            ),
        );
    }

    private putBackWithOthers(state: ButtonsState): void {
        this.change(() => {
            const page = this.page!;
            page.removeAttribute(kButtonsPlaceAttributes[state]);
            if (state === "wrong" && !getButtonsPlace(page, "start")) {
                for (const name of ["tryAgain", "showAnswer"] as const) {
                    findGameButton(page, name)?.setAttribute(
                        "style",
                        kTemplateStyles[name],
                    );
                }
            }
        });
    }

    private change(doIt: () => void): void {
        const page = this.page!;
        const before = readPlaces(page);
        doIt();
        placeGameButtons(page, false);
        const after = readPlaces(page);
        this.refresh();
        if (JSON.stringify(before) === JSON.stringify(after)) return;
        theOneUndoStack.push({
            label: "Move the game buttons",
            kind: "custom",
            undo: () => this.writePlaces(page, before),
            redo: () => this.writePlaces(page, after),
        });
    }

    private writePlaces(page: HTMLElement, places: SavedPlaces): void {
        Object.values(kButtonsPlaceAttributes).forEach((name, i) =>
            setOrRemove(page, name, places.attributes[i]),
        );
        kButtons.forEach((name, i) => {
            const button = findGameButton(page, name);
            if (button) setOrRemove(button, "style", places.styles[i] ?? null);
        });
        if (page === this.page) this.refresh();
    }

    // All the words, in the language of Bloom's interface, as the Play tab has them.
    private askForWords(): void {
        setGameButtonWords(() => words);
        if (areWordsAsked) return;
        areWordsAsked = true;
        const names = Object.keys(kWordIds) as (keyof typeof kWordIds)[];
        Promise.all(
            names.map((name) =>
                theOneLocalizationManager.asyncGetText(
                    `EditTab.Toolbox.DragActivity.${kWordIds[name]}`,
                    words[name],
                    "",
                ),
            ),
        ).then((translations) => {
            names.forEach((name, i) => (words[name] = translations[i]));
            if (this.page && !this.drag) this.refresh();
        });
    }
}

const readPlaces = (page: HTMLElement): SavedPlaces => ({
    attributes: Object.values(kButtonsPlaceAttributes).map((name) =>
        page.getAttribute(name),
    ),
    styles: kButtons.map((name) =>
        findGameButton(page, name)?.getAttribute("style"),
    ),
});

const setOrRemove = (elt: Element, name: string, value: string | null) =>
    value === null ? elt.removeAttribute(name) : elt.setAttribute(name, value);
