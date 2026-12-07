// Sign a test's Bloom in to dev.bloomlibrary.org for real, as one of the dedicated test accounts:
// an ordinary user, a moderator, a collection editor, or a second ordinary user (see ACCOUNTS).
//
// Why this is possible now: every Bloom a test launches keeps its user settings, the Bloom Library
// login included, in a folder of its own (bloomApp.userSettingsDir; see fixtures/launchBloom.ts).
// So a test can sign a real account in without touching the developer's own Bloom, and Bloom's
// bulk-upload child process, which reads the login back from that folder, uploads as the test
// account rather than as the developer. (Before that, the login lived in settings shared with the
// developer's Bloom, so no test could sign in for real, and the upload cases stayed manual.)
//
// The sign-in goes straight to the endpoint the website posts a browser login back to, not through
// Bloom's Sign in button: that button opens the system browser, which no test can drive. See
// AUTOMATION-DEBT.md, "The Sign in button's trip through the system browser cannot be driven".
//
// The accounts and their passwords: each email is a constant here, because it is not secret and a
// reader should see which account a test signs in as (an assertion can check it too — the Sign out
// button carries it). Only the passwords are kept out of the source, each in an environment variable
// of its own, such as BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD (User scope on a developer's machine, an
// organization secret in CI). A run without one skips the tests that need it locally, and fails in
// CI, so a missing secret is noticed.
//
// What this file does NOT do: reach the server to read or delete books. That is bloomLibraryServer.ts,
// which owns the sandbox back ends. This file borrows that module's login type and its parse-server
// address, so there is one description of the sandbox, not two.

import { test, type Page } from "@playwright/test";
import { apiPost } from "./api";
import {
    DEV_PARSE_APPLICATION_ID,
    DEV_PARSE_SERVER_URL,
    type IBloomLibraryLogin,
} from "./bloomLibraryServer";

/**
 * The test accounts a real-login test can sign in as, each of which has a different role on
 * dev.bloomlibrary.org. Most tests use "tester", an ordinary user; a test of what a role may do
 * names the role it needs.
 */
export type LibraryTestAccount =
    | "tester"
    | "moderator"
    | "collectionEditor"
    | "otherUser";

/** One test account: its email, which is not secret, and where its password comes from. */
interface ILibraryTestAccountInfo {
    email: string;
    /** The environment variable that carries the account's dev.bloomlibrary.org password. */
    passwordEnvVar: string;
}

/**
 * The test accounts. They exist only for these tests, on dev.bloomlibrary.org, and each one's
 * email is verified in Firebase, which the parse server requires before it lets an account sign in.
 * - tester: an ordinary user, with no role. Every test that just needs to upload uses it.
 * - moderator: in the parse server's "moderator" role, which Bloom Library also calls "staff".
 * - collectionEditor: an editor of the Contentful collection e2e-test-bookshelf, so it may change
 *   any book tagged "bookshelf:e2e-test-bookshelf" (kCollectionEditorBookshelf).
 * - otherUser: an ordinary user like tester, for a test that needs a book that none of the others
 *   uploaded.
 */
const ACCOUNTS: Record<LibraryTestAccount, ILibraryTestAccountInfo> = {
    tester: {
        email: "e2e-tester@example.org",
        passwordEnvVar: "BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD",
    },
    moderator: {
        email: "e2e-moderator@example.org",
        passwordEnvVar: "BLOOM_E2E_MODERATOR_BLORG_PASSWORD",
    },
    collectionEditor: {
        email: "e2e-collection-editor@example.org",
        passwordEnvVar: "BLOOM_E2E_COLLECTION_EDITOR_BLORG_PASSWORD",
    },
    otherUser: {
        email: "e2e-other-user@example.org",
        passwordEnvVar: "BLOOM_E2E_OTHER_USER_BLORG_PASSWORD",
    },
};

/**
 * The bookshelf, by url key, whose books the collectionEditor account may change. Its Contentful
 * collection's filter is the tag "bookshelf:e2e-test-bookshelf", which no book on bloomlibrary.org
 * itself carries, so the account has no rights over any book there. The Test subscription
 * (kEnterpriseSubscriptionCode) owns the bookshelf in Contentful, so a collection under that code
 * can upload its books to it.
 */
export const kCollectionEditorBookshelf = "e2e-test-bookshelf";

/** The email of one test account, so a test can check which account Bloom shows. */
export function libraryAccountEmail(account: LibraryTestAccount): string {
    return ACCOUNTS[account].email;
}

/**
 * The test account every real-login test signs in as, unless it names another. Not secret: it is
 * here so a reader can see which account a test uses, and an assertion can check it. Only the
 * password is kept out of the source (see PASSWORD_ENV_VAR).
 */
export const TEST_ACCOUNT_EMAIL = ACCOUNTS.tester.email;

/** The environment variable that carries the tester account's dev.bloomlibrary.org password. */
export const PASSWORD_ENV_VAR = ACCOUNTS.tester.passwordEnvVar;

// dev.bloomlibrary.org's Firebase auth, which the website uses to sign a user in before exchanging
// the result for a parse-server session. The key ships in the website's JS bundle, so it is not a
// secret. The Firebase project is shared with production; it is the parse server (dev, from
// bloomLibraryServer.ts) that makes this a sandbox login.
const FIREBASE_API_KEY = "AIzaSyACJ7fi7_Rg_bFgTIacZef6OQckr6QKoTY";

/**
 * Whether a test account's password is available. When it is not, a real-login test that signs in
 * as that account cannot run. See skipIfNoLibraryPassword, which is how a test acts on this.
 */
export function isLibraryPasswordConfigured(
    account: LibraryTestAccount = "tester",
): boolean {
    return !!process.env[ACCOUNTS[account].passwordEnvVar];
}

/**
 * Skip the current test when the password of any of these accounts (by default just the tester) is
 * not set — but only off CI. On CI a missing password is a broken secret, not a developer who has
 * not set one up, so there the test is left to fail rather than quietly skipped. Call at the top of
 * a test that signs in for real, naming every account it signs in as.
 */
export function skipIfNoLibraryPassword(
    ...accounts: LibraryTestAccount[]
): void {
    const missing = (accounts.length ? accounts : ["tester" as const]).filter(
        (account) => !isLibraryPasswordConfigured(account),
    );
    if (missing.length === 0) return;
    const variables = missing
        .map((account) => ACCOUNTS[account].passwordEnvVar)
        .join(", ");
    const emails = missing.map((account) => ACCOUNTS[account].email).join(", ");
    if (process.env.CI)
        throw new Error(
            `${variables} not set, so this run cannot sign in to dev.bloomlibrary.org as ` +
                `${emails}. On CI this is a missing organization secret; add it.`,
        );
    test.skip(
        true,
        `${variables} not set. Set them (User environment scope) from the team password ` +
            `manager to run the tests that sign in to dev.bloomlibrary.org as ${emails}.`,
    );
}

/**
 * Sign a test account in to dev.bloomlibrary.org and return the login, doing exactly what the
 * website's login-for-editor page does: authenticate to Firebase with the email and password, then
 * exchange the Firebase token for a parse-server session (the bloomLink cloud function links or
 * creates the parse user, then a users POST logs in). Throws with a diagnostic naming the step that
 * failed. The account's email must be verified, or the parse server refuses it.
 */
export async function getDevBloomLibraryLogin(
    account: LibraryTestAccount = "tester",
): Promise<IBloomLibraryLogin> {
    const { email, passwordEnvVar } = ACCOUNTS[account];
    const password = process.env[passwordEnvVar];
    if (!password)
        throw new Error(
            `${passwordEnvVar} is not set; call skipIfNoLibraryPassword first.`,
        );

    const firebase = await postJson(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`,
        { email, password, returnSecureToken: true },
        `Firebase sign-in of ${email}`,
    );

    // bloomLink links the Firebase user to a parse user (creating one if needed) before the users
    // POST logs in; the website calls it first for the same reason.
    await postJson(
        `${DEV_PARSE_SERVER_URL}/functions/bloomLink`,
        { token: firebase.idToken, id: email },
        `parse-server bloomLink of ${email}`,
        { "X-Parse-Application-Id": DEV_PARSE_APPLICATION_ID },
    );
    const user = await postJson(
        `${DEV_PARSE_SERVER_URL}/users`,
        {
            authData: {
                bloom: { token: firebase.idToken, id: email },
            },
            username: email,
            email,
        },
        `parse-server login of ${email}`,
        { "X-Parse-Application-Id": DEV_PARSE_APPLICATION_ID },
    );
    if (!user.sessionToken || !user.objectId)
        throw new Error(
            `parse-server login for ${email} returned no session token or user id: ` +
                JSON.stringify(user),
        );
    return {
        email,
        userId: user.objectId,
        sessionToken: user.sessionToken,
    };
}

/**
 * Sign the running Bloom in to Bloom Library as a test account (by default the tester), for real,
 * by posting the login to external/login — the same endpoint the website posts to after a browser
 * login. Bloom saves it in its own user-settings folder, so its bulk-upload child process signs in
 * as this account too, and the top bar shows the account signed in. Returns the login, which the
 * caller keeps so it can delete afterwards what it uploads (see bloomLibraryServer.ts). Uploads go
 * only to the sandbox.
 *
 * Signing in as another account replaces the login Bloom has, as signing out and in again on the
 * website does, so a test switches accounts by calling this again. Bloom reads the login afresh
 * each time Upload Book is clicked, so the next upload is the new account's.
 */
export async function signBloomIntoLibraryForReal(
    page: Page,
    account: LibraryTestAccount = "tester",
): Promise<IBloomLibraryLogin> {
    const login = await getDevBloomLibraryLogin(account);
    await apiPost(
        page,
        "external/login",
        JSON.stringify({
            sessionToken: login.sessionToken,
            email: login.email,
            userId: login.userId,
        }),
        "application/json",
    );
    return login;
}

/** POST JSON and parse the JSON reply, throwing a diagnostic that names the step on any failure. */
async function postJson(
    url: string,
    body: unknown,
    what: string,
    extraHeaders: Record<string, string> = {},
): Promise<any> {
    let response: Response;
    try {
        response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...extraHeaders },
            body: JSON.stringify(body),
        });
    } catch (error) {
        throw new Error(`${what} could not reach ${url}: ${error}`);
    }
    const text = await response.text();
    if (!response.ok)
        throw new Error(`${what} failed (${response.status}): ${text}`);
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(`${what} did not return JSON: ${text}`);
    }
}
