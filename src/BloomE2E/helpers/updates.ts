// Bloom's update code, as a test drives it: the fake update server, the toasts that say what Bloom
// found and did, and the "Automatically Update Bloom" setting that decides whether Bloom asks
// before it downloads.
//
// The update server is the fake that BLOOM_E2E_FAKE_UPDATES chooses (FakeUpdateSource in
// src/BloomExe/UpdateSource.cs), and BLOOM_E2E_UPDATES_AS_RELEASE lets the update code run in a
// developer build. Bloom reads both only under --e2e, at startup, so a test restarts Bloom with
// them: bloomApp.restart(undefined, { environment: fakeUpdateServer("updateAvailable") }). After
// that, setFakeUpdateServer changes what the fake server answers while Bloom runs.

import { expect, type Page } from "@playwright/test";
import { apiPost, getUiString } from "./api";
import {
    openCollectionSettings,
    saveCollectionSettings,
    setCollectionSettingsCheckbox,
    showCollectionSettingsPage,
} from "./collectionSettings";
import { readSavedUserSetting } from "./userSettings";

/**
 * Whether Windows still has a process with this id. A test that clicks "Restart Bloom to Update"
 * polls this with bloomApp.bloomPid to see Bloom quit so that the update can be installed.
 */
export function isRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** The version that FakeUpdateSource offers (kVersionOffered). */
export const kFakeVersionOffered = "99.9.9";

/** What the fake update server says, by FakeUpdateScenario's names. */
export type FakeUpdateScenario =
    | "upToDate"
    | "updateAvailable"
    | "cannotConnect"
    | "downloadFails";

/**
 * The environment, for bloomApp.restart's `environment`, that gives Bloom the fake update server
 * answering as `scenario` says, and lets the update code run in a developer build.
 */
export function fakeUpdateServer(
    scenario: FakeUpdateScenario,
): Record<string, string> {
    return {
        BLOOM_E2E_UPDATES_AS_RELEASE: "1",
        BLOOM_E2E_FAKE_UPDATES: scenario,
    };
}

/**
 * Make the running Bloom ask the fake update server that answers as `scenario` says, from its next
 * update check on, as if it had started with BLOOM_E2E_FAKE_UPDATES set to it (the
 * e2e/fakeUpdates hook). This is how a test changes what the network does while Bloom runs, such
 * as going back online after a check that could not connect. The update code still needs
 * BLOOM_E2E_UPDATES_AS_RELEASE from Bloom's start (fakeUpdateServer) to check at all.
 */
export async function setFakeUpdateServer(
    page: Page,
    scenario: FakeUpdateScenario,
): Promise<void> {
    await apiPost(page, "e2e/fakeUpdates", scenario, "text/plain");
}

/**
 * The words of the update toasts and their buttons, in the UI's language: the offer of an update
 * (`available`, with its `updateNow` button) and the update that is downloaded and ready
 * (`ready`, for the fake's version, with its `restart` button).
 */
export async function updateToastStrings(page: Page) {
    return {
        available: await getUiString(
            page,
            "CollectionTab.UpdatesAvailable",
            "A new version of Bloom is available.",
        ),
        updateNow: await getUiString(
            page,
            "CollectionTab.UpdateNow",
            "Update Now",
        ),
        ready: (
            await getUiString(
                page,
                "CollectionTab.UpdateInstalled",
                "Update for {0} is ready",
            )
        ).replace("{0}", kFakeVersionOffered),
        restart: await getUiString(
            page,
            "CollectionTab.RestartToUpdate",
            "Restart Bloom to Update",
        ),
    };
}

/**
 * Wait for the toast that says an update is downloaded and ready, and return the version that it
 * names, such as "6.6.1809". For a test of the real update server, where which version there is
 * to update to is for Bloom to say.
 */
export async function waitForUpdateReady(
    page: Page,
    timeoutMs: number,
): Promise<string> {
    const [beforeVersion] = (
        await getUiString(
            page,
            "CollectionTab.UpdateInstalled",
            "Update for {0} is ready",
        )
    ).split("{0}");
    const ready = page.getByText(beforeVersion).first();
    await expect(
        ready,
        "Bloom should say that the update is ready",
    ).toBeVisible({ timeout: timeoutMs });
    const text = await ready.innerText();
    const version = /\d+\.\d+\.\d+/.exec(text)?.[0];
    if (!version) throw new Error(`"${text}" names no version.`);
    return version;
}

/**
 * Turn "Automatically Update Bloom" on the Advanced page of Collection Settings on or off, as a
 * person does, and wait until Bloom has saved it. It is a user setting, which Bloom reads when it
 * finds an update. The user settings folder outlives a test, so a test that depends on the
 * setting sets it, whatever the test before it left.
 */
export async function setAutomaticUpdates(
    page: Page,
    userSettingsDir: string,
    on: boolean,
): Promise<void> {
    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Advanced");
    await setCollectionSettingsCheckbox(page, "Automatically Update Bloom", on);
    await saveCollectionSettings(page);
    await expect
        .poll(() => readSavedUserSetting(userSettingsDir, "AutoUpdate"), {
            message: `Bloom should have saved AutoUpdate as ${on ? "on" : "off"}`,
        })
        .toBe(on ? "True" : "False");
}
