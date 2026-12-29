import { act } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";
import {
    GamePageAdvancedSettings,
    getPageIdOfLink,
} from "./GamePageAdvancedSettings";
import { setGamePageSetting } from "./gamePageSettingsWriter";

// The Game tool's "Advanced" controls: each writes its setting to the page's data-game-settings,
// and a page whose settings are all at their defaults has no such attribute.

let container: HTMLDivElement | undefined;

afterEach(() => {
    if (container) {
        unmountRoot(container);
        container.remove();
        container = undefined;
    }
});

function makePage(settings?: object): HTMLElement {
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    if (settings) {
        page.setAttribute("data-game-settings", JSON.stringify(settings));
    }
    return page;
}

// Renders the controls for the page, opened, with a page chooser that answers with chosenLink.
function renderOpen(page: HTMLElement, chosenLink = ""): HTMLDivElement {
    container = document.createElement("div");
    document.body.appendChild(container);
    const c = container;
    act(() => {
        renderRoot(
            <GamePageAdvancedSettings
                page={page}
                choosePage={(_current, onChosen) => onChosen(chosenLink)}
            />,
            c,
        );
    });
    // The triangle that opens the Advanced part is its first button.
    click(c.querySelector<HTMLElement>("button")!);
    return c;
}

function byTestId(root: HTMLElement, testId: string): HTMLElement {
    const element = root.querySelector<HTMLElement>(
        `[data-testid="${testId}"]`,
    );
    if (!element) {
        throw new Error(`no element with data-testid ${testId}`);
    }
    return element;
}

function click(element: HTMLElement) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

// Types into a controlled input the way React notices.
function typeInto(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
    )!.set!;
    act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

// The checkbox of this setting.
function checkboxOf(root: HTMLElement, setting: string): HTMLInputElement {
    return byTestId(
        root,
        `game-setting-${setting}`,
    ).querySelector<HTMLInputElement>("input[type=checkbox]")!;
}

const settingsOf = (page: HTMLElement) =>
    page.hasAttribute("data-game-settings")
        ? JSON.parse(page.getAttribute("data-game-settings")!)
        : undefined;

describe("the Advanced controls", () => {
    test("start collapsed", () => {
        const page = makePage();
        container = document.createElement("div");
        document.body.appendChild(container);
        const c = container;
        act(() => {
            renderRoot(
                <GamePageAdvancedSettings page={page} choosePage={() => {}} />,
                c,
            );
        });
        expect(c.querySelector(".MuiCollapse-hidden")).not.toBeNull();
        click(c.querySelector<HTMLElement>("button")!);
        expect(c.querySelector(".MuiCollapse-hidden")).toBeNull();
    });

    test("the number of tries is written, and removed when emptied", () => {
        const page = makePage();
        const c = renderOpen(page);
        const tries = byTestId(
            c,
            "game-setting-allowTriesPerTask",
        ) as HTMLInputElement;

        typeInto(tries, "2");
        expect(settingsOf(page)).toEqual({ allowTriesPerTask: 2 });

        typeInto(tries, "");
        expect(settingsOf(page)).toBeUndefined();
    });

    test("Next gets attention writes the way that is chosen, and None removes it", () => {
        const page = makePage({ allowTriesPerTask: 2 });
        const c = renderOpen(page);
        const choose = (value: string) => {
            const list = byTestId(
                c,
                "game-setting-buttonsAttention",
            ).querySelector<HTMLElement>("[role=combobox]")!;
            act(() => {
                list.dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true }),
                );
            });
            click(
                document.querySelector<HTMLElement>(
                    `[role=option][data-value="${value}"]`,
                )!,
            );
        };
        expect(page.hasAttribute("data-game-buttons-attention")).toBe(false);

        choose("gentle-pulse");
        expect(page.getAttribute("data-game-buttons-attention")).toBe(
            "gentle-pulse",
        );

        choose("none");
        expect(page.hasAttribute("data-game-buttons-attention")).toBe(false);
    });

    test("Next gets attention shows only while the page offers Next", () => {
        const c = renderOpen(makePage());
        const isShown = () =>
            !!c.querySelector('[data-testid="game-setting-buttonsAttention"]');
        expect(isShown()).toBe(false);

        const tries = byTestId(
            c,
            "game-setting-allowTriesPerTask",
        ) as HTMLInputElement;
        typeInto(tries, "2");
        expect(isShown()).toBe(true);
        typeInto(tries, "");
        expect(isShown()).toBe(false);
    });

    test("Shuffle the answers is written when checked, and leaves no setting when unchecked", () => {
        const page = makePage();
        page.setAttribute("data-activity", "multiple-choice");
        const c = renderOpen(page);

        click(checkboxOf(c, "shuffleOptions"));
        expect(settingsOf(page)).toEqual({ shuffleOptions: true });

        // Any setting that is present, even at its default, gives the finished page Next and Play
        // again, so the key must go.
        click(checkboxOf(c, "shuffleOptions"));
        expect(settingsOf(page)).toBeUndefined();
    });

    test.each([
        ["multiple-choice", true],
        ["drag-image-to-target", true],
        ["drag-sort-sentence", false],
    ])(
        "on a %s page, offers Shuffle the answers: %s",
        (activity, isOffered) => {
            const page = makePage();
            page.setAttribute("data-activity", activity);
            const c = renderOpen(page);
            expect(
                !!c.querySelector(
                    '[data-testid="game-setting-shuffleOptions"]',
                ),
            ).toBe(isOffered);
            // The other settings are for every kind of page.
            expect(checkboxOf(c, "offerShowAnswer")).not.toBeNull();
        },
    );

    test("each checkbox writes its setting, and its default removes it", () => {
        const page = makePage();
        const c = renderOpen(page);

        click(checkboxOf(c, "tryAgainKeepsPlayersWork"));
        expect(settingsOf(page)).toEqual({ tryAgainKeepsPlayersWork: true });
        click(checkboxOf(c, "offerShowAnswer"));
        click(checkboxOf(c, "keepPlayerOnPageUntilFinished"));
        expect(settingsOf(page)).toEqual({
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
            keepPlayerOnPageUntilFinished: true,
        });

        click(checkboxOf(c, "tryAgainKeepsPlayersWork"));
        click(checkboxOf(c, "offerShowAnswer"));
        click(checkboxOf(c, "keepPlayerOnPageUntilFinished"));
        expect(settingsOf(page)).toBeUndefined();
    });

    test("the score's name is written, and removed when emptied", () => {
        const page = makePage();
        const c = renderOpen(page);
        const score = byTestId(
            c,
            "game-setting-addScoreTo",
        ) as HTMLInputElement;

        typeInto(score, "vowels ");
        expect(score.value, "the field keeps what was typed").toBe("vowels ");
        typeInto(score, "vowels quiz");
        expect(settingsOf(page)).toEqual({ addScoreTo: "vowels quiz" });

        typeInto(score, " ");
        expect(settingsOf(page)).toBeUndefined();
    });

    test("Next goes to the page that the author chooses, or back to the next page", () => {
        const page = makePage();
        const c = renderOpen(page, "#page-7");
        const shownPageId = () =>
            byTestId(c, "game-setting-goToPageWhenFinished").getAttribute(
                "data-page-id",
            );
        expect(shownPageId()).toBe("");

        click(byTestId(c, "game-setting-choosePage"));
        expect(settingsOf(page)).toEqual({ goToPageWhenFinished: "page-7" });
        expect(shownPageId()).toBe("page-7");

        click(byTestId(c, "game-setting-useNextPage"));
        expect(settingsOf(page)).toBeUndefined();
    });

    test("choosing a page that Next cannot go to keeps the page chosen before", () => {
        const page = makePage({ goToPageWhenFinished: "page-7" });
        const c = renderOpen(page, "/book/another-book#page-3");

        click(byTestId(c, "game-setting-choosePage"));

        expect(settingsOf(page)).toEqual({ goToPageWhenFinished: "page-7" });
    });

    test.each(["multiple-choice", "drag-image-to-target"])(
        "a %s page can do without its Check button, and Order Words cannot",
        (activity) => {
            const page = makePage();
            page.setAttribute("data-activity", activity);
            const c = renderOpen(page);
            expect(checkboxOf(c, "showCheckButton").checked).toBe(true);

            click(checkboxOf(c, "showCheckButton"));
            expect(settingsOf(page)).toEqual({ showCheckButton: false });
            expect(checkboxOf(c, "showCheckButton").checked).toBe(false);

            click(checkboxOf(c, "showCheckButton"));
            expect(settingsOf(page)).toBeUndefined();

            unmountRoot(c);
            const orderWords = makePage();
            orderWords.setAttribute("data-activity", "drag-sort-sentence");
            expect(
                renderOpen(orderWords).querySelector(
                    '[data-testid="game-setting-showCheckButton"]',
                ),
            ).toBeNull();
        },
    );

    test("the number and text boxes have names for a screen reader", () => {
        const c = renderOpen(makePage());
        const tries = byTestId(c, "game-setting-allowTriesPerTask");
        const score = byTestId(c, "game-setting-addScoreTo");

        expect(tries.getAttribute("aria-label")).toBeTruthy();
        expect(score.getAttribute("aria-label")).toBeTruthy();
        expect(tries.getAttribute("aria-label")).not.toBe(
            score.getAttribute("aria-label"),
        );
    });

    test("show the settings that the page has", () => {
        const page = makePage({
            allowTriesPerTask: 3,
            offerShowAnswer: false,
            addScoreTo: "quiz",
        });
        const c = renderOpen(page);

        expect(
            (byTestId(c, "game-setting-allowTriesPerTask") as HTMLInputElement)
                .value,
        ).toBe("3");
        expect(checkboxOf(c, "offerShowAnswer").checked).toBe(false);
        expect(
            (byTestId(c, "game-setting-addScoreTo") as HTMLInputElement).value,
        ).toBe("quiz");
    });
});

describe("setGamePageSetting", () => {
    test("keeps settings that the Game tool does not write", () => {
        const page = makePage({ showCheckButton: false });

        setGamePageSetting(page, "allowTriesPerTask", 2);
        setGamePageSetting(page, "allowTriesPerTask", undefined);

        expect(settingsOf(page)).toEqual({ showCheckButton: false });
    });
});

describe("setGamePageSetting on a page with a value that cannot be read", () => {
    test("drops that value, so the page's other settings take effect", () => {
        const page = makePage({ allowTriesPerTask: 0, showCheckButton: false });

        setGamePageSetting(page, "tryAgainKeepsPlayersWork", true);

        expect(settingsOf(page)).toEqual({
            tryAgainKeepsPlayersWork: true,
            showCheckButton: false,
        });
    });
});

describe("the Advanced controls on a page with a value that cannot be read", () => {
    test("show the page's other settings once a change has dropped that value", () => {
        const page = makePage({ allowTriesPerTask: 0, offerShowAnswer: false });
        const c = renderOpen(page);
        expect(
            checkboxOf(c, "offerShowAnswer").checked,
            "test setup: an unreadable page shows the defaults",
        ).toBe(true);

        typeInto(
            byTestId(c, "game-setting-allowTriesPerTask") as HTMLInputElement,
            "2",
        );

        expect(settingsOf(page)).toEqual({
            allowTriesPerTask: 2,
            offerShowAnswer: false,
        });
        expect(checkboxOf(c, "offerShowAnswer").checked).toBe(false);
    });
});

describe("the Advanced controls before there is a page", () => {
    // As happens when Bloom starts and the toolbox is ready before the page's frame.
    test("show nothing, and show the page's settings once it is there", () => {
        container = document.createElement("div");
        document.body.appendChild(container);
        const c = container;
        const render = (page: HTMLElement | undefined) =>
            act(() => {
                renderRoot(
                    <GamePageAdvancedSettings
                        page={page}
                        choosePage={() => {}}
                    />,
                    c,
                );
            });

        render(undefined);
        expect(c.childElementCount).toBe(0);

        render(makePage({ allowTriesPerTask: 3 }));
        click(c.querySelector<HTMLElement>("button")!);
        expect(
            (byTestId(c, "game-setting-allowTriesPerTask") as HTMLInputElement)
                .value,
        ).toBe("3");
    });
});

describe("getPageIdOfLink", () => {
    test("takes a page of this book, and nothing else", () => {
        expect(getPageIdOfLink("#abc")).toBe("abc");
        expect(getPageIdOfLink("#cover")).toBeUndefined();
        expect(getPageIdOfLink("/book/123#abc")).toBeUndefined();
        expect(getPageIdOfLink("https://example.com")).toBeUndefined();
        expect(getPageIdOfLink("")).toBeUndefined();
    });
});

// A scripted game names the settings that its script uses.
test.each([
    [[], []],
    [["theme"], []],
    [
        ["allowTriesPerTask", "offerShowAnswer"],
        ["game-setting-allowTriesPerTask", "game-setting-offerShowAnswer"],
    ],
])("given only %j, shows only those settings, at once", (only, expected) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    const c = container;
    act(() => {
        renderRoot(
            <GamePageAdvancedSettings
                page={makePage()}
                choosePage={() => {}}
                only={only}
            />,
            c,
        );
    });
    const shown = Array.from(
        c.querySelectorAll('[data-testid^="game-setting-"]'),
    ).map((e) => e.getAttribute("data-testid"));
    expect(shown).toEqual(expected);
});
