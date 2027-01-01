import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// The pages and books come from Bloom. Here a button for each choice stands in for them.
vi.mock("./LinkTargetChooser", () => ({
    LinkTargetChooser: (props: {
        currentURL: string;
        onURLChanged: (url: string, hasError: boolean) => void;
        belowPages: React.ReactNode;
    }) => (
        <div>
            <output data-testid="url">{props.currentURL}</output>
            {["#p1", "#p2", "#story"].map((url) => (
                <button
                    key={url}
                    data-testid={url}
                    onClick={() => props.onURLChanged(url, false)}
                />
            ))}
            {props.belowPages}
        </div>
    ),
}));
vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    postBoolean: () => {},
}));

import { setGamesInThisFrame } from "../../bookEdit/toolbox/games/gamesOfBook";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import { LinkTargetChooserDialog } from "./LinkTargetChooserDialog";

const page = (id: string, isPlayedByScript: boolean) => ({
    id,
    game: "g",
    activity: "",
    isPlayedByScript,
    isGameMedia: false,
    levels: [],
});
const makeGames = (...levelIds: string[]) => ({
    g: {
        name: "Counting Game",
        settings: {},
        levels: levelIds.map((id) => ({ id, rounds: [] })),
    },
});
let container: HTMLElement;
let saved: (string | undefined)[] | undefined;
beforeEach(() => {
    saved = undefined;
    container = document.body.appendChild(document.createElement("div"));
    setGamesInThisFrame(makeGames("easy", "hard"), [
        page("p1", true),
        page("p2", true),
        page("story", false),
    ]);
});
afterEach(() => {
    unmountRoot(container);
    container.remove();
    setGamesInThisFrame({}, []);
});
const find = (id: string) =>
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(() => find(id)!.click());
const pressOk = () =>
    act(() => document.querySelector<HTMLElement>(".initialFocus")!.click());
const open = (currentURL: string, currentLevelId?: string) =>
    act(() =>
        renderRoot(
            <LinkTargetChooserDialog
                currentURL={currentURL}
                currentLevelId={currentLevelId}
                onSetUrl={(...args) => (saved = args)}
            />,
            container,
        ),
    );

test("shows the level that the link starts now, and keeps it", () => {
    open("#p1", "hard");
    expect(find("level-hard")!.getAttribute("aria-checked")).toBe("true");
    click("#p1");
    pressOk();
    expect(saved).toEqual(["#p1", "hard"]);
});

test("another level can be chosen, and stays when another page plays levels too", () => {
    open("#p1", "hard");
    click("level-easy");
    click("#p2");
    pressOk();
    expect(saved).toEqual(["#p2", "easy"]);
});

test("a page that plays no levels offers none", () => {
    open("#p1", "hard");
    click("#story");
    expect(find("level-chooser")).toBeNull();
    pressOk();
    expect(saved).toEqual(["#story", undefined]);
});

test("there is nothing to choose in a game with one level", () => {
    setGamesInThisFrame(makeGames("easy"));
    open("#story", "");
    click("#p1");
    expect(find("level-chooser")).toBeNull();
});

test("a link that cannot start a level only goes to the page", () => {
    open("");
    click("#p1");
    expect(find("level-chooser")).toBeNull();
    pressOk();
    expect(saved).toEqual(["#p1", undefined]);
});
