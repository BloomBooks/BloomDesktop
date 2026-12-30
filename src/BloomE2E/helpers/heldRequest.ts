// Hold one request from Bloom's front end to Bloom until the test lets it go, to decide the order
// in which two things a person did reach Bloom, or to keep Bloom in the moment between two steps.
//
// Bloom's front end talks to Bloom over HTTP, and a person's two quick actions are two requests
// that race. Holding the first one until the second has gone puts them in the order the test wants,
// against the real Bloom, with nothing in Bloom changed. holdCkEditorStartup (ckeditorStartup.ts)
// is the same idea for one file. failPageFrameRequests goes one step further and makes a request
// fail, as the network or the browser's cache sometimes does.

import type { Page, Request, Route } from "@playwright/test";

/** What holdNextRequest() returns. */
export interface IHeldRequest {
    /** Resolves with the request once it has been made and is being held. */
    requested: Promise<Request>;
    /** Let the held request go on to Bloom. Call it once, after `requested` has resolved. */
    release: () => Promise<void>;
    /** Stop holding, letting go of a request that is held, if any. Safe to call more than once. */
    stop: () => Promise<void>;
}

/**
 * From now on, hold back the next request whose URL matches `urlPattern` (a Playwright glob, e.g.
 * "**\/bloom/api/progress/ready*"), from any frame of Bloom's window. Later matching requests go
 * through. Call it before the action that makes the request.
 *
 * `markAnswer`, when given, changes Bloom's JSON answer to the held request before the page gets
 * it, so that the test can see on the page when the page has handled that answer, e.g. by a marker
 * in a field that the page shows. Leave the fields that the test is about as Bloom gave them.
 */
export async function holdNextRequest(
    page: Page,
    urlPattern: string,
    markAnswer?: MarkAnswer,
): Promise<IHeldRequest> {
    let heldRoute: Route | undefined;
    let stopped = false;
    let sawRequest: (request: Request) => void = () => {};
    const requested = new Promise<Request>((resolve) => {
        sawRequest = resolve;
    });
    const handler = (route: Route) => {
        if (heldRoute || stopped) return route.continue();
        heldRoute = route;
        sawRequest(route.request());
    };
    await page.context().route(urlPattern, handler);
    const stop = async () => {
        if (stopped) return;
        stopped = true;
        // Answer the held request before unrouting: unrouting sends a request that its handler
        // left unanswered on to Bloom as it was, and then it can no longer be marked.
        // The frame that made it may be gone by now (a page change replaces the page frame),
        // and then there is nothing left to answer.
        if (heldRoute)
            await (
                markAnswer
                    ? fulfillMarked(heldRoute, markAnswer)
                    : heldRoute.continue()
            ).catch(() => {});
        await page.context().unroute(urlPattern, handler);
    };
    return {
        requested,
        release: async () => {
            if (!heldRoute)
                throw new Error(
                    `No request to ${urlPattern} has been made, so there is nothing to release.`,
                );
            await stop();
        },
        stop,
    };
}

/** Changes Bloom's JSON answer to a held request (see holdNextRequest). */
type MarkAnswer = (answer: Record<string, unknown>) => Record<string, unknown>;

/** Send `route`'s request on to Bloom, and give the page Bloom's JSON answer as `markAnswer` changes it. */
async function fulfillMarked(
    route: Route,
    markAnswer: MarkAnswer,
): Promise<void> {
    const response = await route.fetch();
    await route.fulfill({
        response,
        json: markAnswer(await response.json()),
    });
}

/** What holdNextResponse() returns. */
export interface IHeldResponse {
    /** Resolves once Bloom has answered the request, while its answer is being held. */
    answered: Promise<void>;
    /** Let the held answer go on to the page. Safe to call more than once. */
    release: () => Promise<void>;
}

/**
 * From now on, let the next request whose URL matches `urlPattern` reach Bloom, but hold Bloom's
 * answer back from the page until the test lets it go. Bloom has then done what the request asked
 * while the page still waits for the answer, which is the moment a person's next action can race
 * the answer. Later matching requests go through. Call it before the action that makes the request.
 */
export async function holdNextResponse(
    page: Page,
    urlPattern: string,
): Promise<IHeldResponse> {
    let taken = false;
    let sawAnswer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
        sawAnswer = resolve;
    });
    let letGo: () => void = () => {};
    const released = new Promise<void>((resolve) => {
        letGo = resolve;
    });
    const handler = async (route: Route) => {
        if (taken) return route.continue();
        taken = true;
        await page.context().unroute(urlPattern, handler);
        const response = await route.fetch();
        sawAnswer();
        await released;
        // The frame that made it may be gone by now, and then there is nothing left to answer.
        await route.fulfill({ response }).catch(() => {});
    };
    await page.context().route(urlPattern, handler);
    return {
        answered,
        release: async () => {
            letGo();
            await page.context().unroute(urlPattern, handler);
        },
    };
}

/** What failPageFrameRequests() returns. */
export interface IFailedRequests {
    /** How many requests have been made to fail so far. */
    count: () => number;
    /** Stop failing requests. Safe to call more than once. */
    stop: () => Promise<void>;
}

/**
 * From now on, make the next `times` requests that the Edit tab's page frame makes to a URL that
 * matches `urlPattern` fail, as a network error, before they reach Bloom or the browser's cache.
 * Other frames' requests, and the page frame's later ones, go through. Call it before the action
 * that loads the page.
 *
 * While a route is in place, Playwright turns the browser's cache off, so each load of the page
 * asks for the file again, even one that an earlier page loaded.
 */
export async function failPageFrameRequests(
    page: Page,
    urlPattern: string,
    times: number,
): Promise<IFailedRequests> {
    let failed = 0;
    let stopped = false;
    const handler = (route: Route) => {
        if (
            stopped ||
            failed === times ||
            route.request().frame().name() !== "page"
        )
            return route.continue();
        failed++;
        return route.abort("failed");
    };
    await page.context().route(urlPattern, handler);
    return {
        count: () => failed,
        stop: async () => {
            if (stopped) return;
            stopped = true;
            await page.context().unroute(urlPattern, handler);
        },
    };
}

/**
 * From now on, let every request whose URL matches `urlPattern` reach Bloom, but hold each of
 * Bloom's answers back from the page until the test lets them all go. `answered` resolves once
 * Bloom has answered the first. Unlike holdNextResponse, the route stays in place while it holds:
 * with the route removed while its handler held the Collection Settings dialog's fonts/metadata
 * request, the page got its answer at once.
 */
export async function holdResponses(
    page: Page,
    urlPattern: string,
): Promise<IHeldResponse> {
    let sawAnswer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
        sawAnswer = resolve;
    });
    let letGo: () => void = () => {};
    const released = new Promise<void>((resolve) => {
        letGo = resolve;
    });
    const handler = async (route: Route) => {
        const response = await route.fetch();
        sawAnswer();
        await released;
        // The frame that made it may be gone by now, and then there is nothing left to answer.
        await route.fulfill({ response }).catch(() => {});
    };
    await page.context().route(urlPattern, handler);
    return {
        answered,
        release: async () => {
            letGo();
            await page.context().unroute(urlPattern, handler);
        },
    };
}
