import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, expect, vi } from "vitest";

// Tell React 18 that this environment supports act(), suppressing the
// "not configured to support act(...)" warning in every React component test.
(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT =
    true;

// Some legacy specs use the Jasmine/Jest-style fail() helper, which vitest does
// not provide. Define it globally (throwing an Error) so those assertions both
// work at runtime and type-check. Test-only: this file is loaded only by vitest.
declare global {
    function fail(message?: string): never;
}
(globalThis as unknown as { fail: (message?: string) => never }).fail = (
    message?: string,
): never => {
    throw new Error(message ?? "fail() was called");
};

// Reduce test-runner stderr spam from intentional assertions in legacy code.
const originalConsoleAssert = console.assert.bind(console);
console.assert = (condition?: boolean, ...data: unknown[]) => {
    if (condition) {
        return;
    }
    if (process.env.VITEST_VERBOSE_ASSERTS === "1") {
        originalConsoleAssert(condition, ...data);
    }
};

const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
    const serialized = args
        .map((arg) => {
            if (arg instanceof Error) {
                return `${arg.name}: ${arg.message}\n${arg.stack || ""}`;
            }
            return String(arg);
        })
        .join("\n");

    // React 18 emits two families of act() warnings in jsdom test environments:
    //   • "not configured to support act()" – the environment flag is absent
    //   • "not wrapped in act(...)" – an async state update escaped an act() boundary
    // Both arise from React 18's concurrent scheduler and from third-party libraries
    // (e.g. MUI Accordion/Tooltip transitions) whose timer-based state updates fire
    // outside of synchronous act() blocks. All tests still pass; the warnings are
    // noise. @testing-library/react suppresses the same patterns for the same reason.
    const isReactActWarning =
        serialized.includes("not wrapped in act(...)") ||
        serialized.includes("not configured to support act(...)");

    if (isReactActWarning) {
        return;
    }

    originalConsoleError(...args);
};

// =============================================================================
// VITEST SETUP FILE
// This file runs before each test file to configure the test environment.
// It provides mocks, polyfills, and global utilities needed by the test suite.
// =============================================================================

// -----------------------------------------------------------------------------
// THIRD-PARTY MODULE MOCKS
// -----------------------------------------------------------------------------

// Mock comicaljs to avoid webpack bundle loading issues
vi.mock("comicaljs", () => ({
    Bubble: vi.fn(),
    Node: vi.fn(),
    Parser: vi.fn(),
    BubbleSpec: {},
    TailSpec: {},
}));

// -----------------------------------------------------------------------------
// LOCALIZATION MANAGER MOCK
// -----------------------------------------------------------------------------

// Mock localizationManager to provide language names for tests
vi.mock("./lib/localizationManager/localizationManager", () => {
    // Language name lookup table
    const languageNames: { [key: string]: string } = {
        en: "English",
        es: "español",
        fr: "français",
        tpi: "Tok Pisin",
    };

    // Dictionary for localized strings
    const dictionary: { [key: string]: string } = {};

    // Helper: Simple string formatting (replaces {0}, {1}, %0, %1 with args)
    const simpleFormat = (format: string, args: (string | undefined)[]) => {
        let result = format;
        args.forEach((arg, index) => {
            result = result.replace(
                new RegExp(`\\{${index}\\}`, "g"),
                arg || "",
            );
            result = result.replace(new RegExp(`%${index}`, "g"), arg || "");
        });
        return result;
    };

    return {
        default: {
            getLanguageName: (langTag: string) =>
                languageNames[langTag] || langTag,
            // As the real one does: the browser's language, which Bloom sets to its UI language.
            getCurrentUILocale: () => navigator.language,
            getText: (
                key: string,
                defaultText?: string,
                ...args: (string | undefined)[]
            ) => {
                const text = dictionary[key] || defaultText || key;
                if (args && args.length > 0) {
                    return simpleFormat(text, args);
                }
                return text;
            },
            asyncGetText: (
                key: string,
                defaultText?: string,
                _comment?: string,
                ...args: (string | undefined)[]
            ) => {
                const text = dictionary[key] || defaultText || key;
                const formattedText =
                    args && args.length > 0 ? simpleFormat(text, args) : text;
                // Return a proper Promise that also has done/fail methods for jQuery Deferred compatibility
                const promise = Promise.resolve(formattedText);
                return Object.assign(promise, {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    done: (callback: (result: any) => void) => {
                        promise.then(callback);
                        return promise;
                    },
                    fail: () => promise,
                });
            },
            isBypassEnabled: () => true, // Bypass localization in tests to avoid server calls
            getVernacularLang: () => "en", // Default vernacular language for tests
            getLanguage2Code: () => "tpi", // Matches GetSettings currentCollectionLanguage2
            getLanguage3Code: () => "fr", // Matches GetSettings currentCollectionLanguage3
            asyncGetTextAndSuccessInfo: (key: string) => {
                // Return a jQuery Deferred-like object
                const result = { success: true, text: key };
                return {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    done: (callback: (result: any) => void) => {
                        callback(result);
                        return { fail: () => ({}) };
                    },
                    fail: () => ({ done: () => ({}) }),
                };
            },
            simpleFormat,
            // The real one turns a little markdown into html. Tests that render
            // localized components (e.g. the Div in l10nComponents) go through
            // it, and none of them care about the markdown, so pass text along.
            processSimpleMarkdown: (text: string) => text,
            loadStringsPromise: (_keys: string[], _lang: string | null) => {
                // Return a Promise that resolves immediately
                return Promise.resolve();
            },
            dictionary,
            // Add other methods as needed
        },
    };
});

// -----------------------------------------------------------------------------
// JSDOM POLYFILLS AND FIXES
// -----------------------------------------------------------------------------

// Helper: Apply innerText polyfill to a prototype (jsdom doesn't implement it properly)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyInnerTextPolyfill(proto: any) {
    if (!Object.getOwnPropertyDescriptor(proto, "innerText")) {
        Object.defineProperty(proto, "innerText", {
            get() {
                // Always return a string, never undefined
                const text = this.textContent;
                return text !== null && text !== undefined ? text : "";
            },
            set(value) {
                this.textContent = value;
            },
            configurable: true,
        });
    }
}

// Helper: Apply scrollIntoView mock (jsdom doesn't implement it)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyScrollIntoViewMock(proto: any) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!(proto as any).scrollIntoView) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (proto as any).scrollIntoView = vi.fn();
    }
}

// Manually mock HTMLCanvasElement.getContext for jsdom
// This is needed for libraries like comicaljs/paper that use canvas at module load time
HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    fillStyle: "",
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    getImageData: vi.fn(() => ({ data: [] })),
    putImageData: vi.fn(),
    createImageData: vi.fn(() => []),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    measureText: vi.fn(() => ({ width: 0 })),
    fillText: vi.fn(),
    transform: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
})) as any;

// Apply polyfills to main window DOM prototypes
// Polyfill innerText for jsdom - it doesn't properly implement this property
// Use textContent as a fallback which jsdom does support
[HTMLElement.prototype, Element.prototype, Node.prototype].forEach((proto) => {
    applyInnerTextPolyfill(proto);

    // Mock scrollIntoView which jsdom doesn't implement (only on Element types)
    if (proto === HTMLElement.prototype || proto === Element.prototype) {
        applyScrollIntoViewMock(proto);
    }
});

// jsdom does not implement media playback; mock to prevent repetitive stderr noise.
Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    writable: true,
    value: vi.fn(async () => undefined),
});
Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    writable: true,
    value: vi.fn(),
});
Object.defineProperty(HTMLMediaElement.prototype, "load", {
    configurable: true,
    writable: true,
    value: vi.fn(),
});

// jsdom has no ResizeObserver, and jsdom does no layout, so nothing it renders ever
// resizes: a do-nothing stand-in is enough for code that watches sizes (e.g.
// ShrinkTextToFit, and the table editing that keeps cell pictures fitted). Tests that need real resizing belong in *.browser.spec.ts, where
// the real one exists and this is skipped.
if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
        public observe(): void {
            // nothing ever resizes in jsdom
        }
        public unobserve(): void {
            // nothing to stop
        }
        public disconnect(): void {
            // nothing to stop
        }
    };
}

// -----------------------------------------------------------------------------
// CSSSTYLESHEET FIXES FOR JSDOM
// -----------------------------------------------------------------------------

// Fix for CSSStyleSheet ownerNode in jsdom
// jsdom doesn't properly link styleSheets to their <style> element owners
// We need to handle both: appending <style> elements AND setting their title property

// First, intercept when title is set on a <style> element to also update the CSSStyleSheet
const originalTitleDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "title",
);
Object.defineProperty(HTMLStyleElement.prototype, "title", {
    get: function () {
        return originalTitleDescriptor?.get?.call(this);
    },
    set: function (value: string) {
        // Set the title on the element
        originalTitleDescriptor?.set?.call(this, value);

        // Find the corresponding stylesheet and update its title too
        const doc = this.ownerDocument || document;
        for (let i = 0; i < doc.styleSheets.length; i++) {
            const sheet = doc.styleSheets[i] as CSSStyleSheet;
            if (sheet.ownerNode === this) {
                Object.defineProperty(sheet, "title", {
                    value: value,
                    writable: true,
                    configurable: true,
                });
                break;
            }
        }
    },
    configurable: true,
});

// Override appendChild to link stylesheets when <style> elements are added
const originalHeadAppendChild = HTMLHeadElement.prototype.appendChild;
HTMLHeadElement.prototype.appendChild = function <T extends Node>(node: T): T {
    // Remember the count before we append
    const doc = node.ownerDocument || document;
    const beforeCount = doc.styleSheets.length;

    const result = originalHeadAppendChild.call(this, node);

    // When a <style> element is added, link it to its corresponding stylesheet immediately
    if (node instanceof HTMLStyleElement) {
        // The stylesheet should now be in document.styleSheets
        // Find the newly added one - it should be at the end
        const afterCount = doc.styleSheets.length;

        // If a new stylesheet was added, it's the last one
        if (afterCount > beforeCount) {
            const sheet = doc.styleSheets[afterCount - 1] as CSSStyleSheet;

            // Link it to this element
            Object.defineProperty(sheet, "ownerNode", {
                value: node,
                writable: true,
                configurable: true,
            });

            // Copy the title if it's already set
            if (node.title && !sheet.title) {
                Object.defineProperty(sheet, "title", {
                    value: node.title,
                    writable: true,
                    configurable: true,
                });
            }

            // Ensure cssRules is accessible - jsdom provides an empty array but we may need to enhance it
            try {
                // Check if cssRules exists and is accessible
                if (
                    !sheet.cssRules ||
                    sheet.cssRules === null ||
                    sheet.cssRules === undefined
                ) {
                    throw new Error("cssRules not accessible");
                }

                // jsdom should provide cssRules - just make sure they exist
                // Don't modify anything, let jsdom handle it natively
            } catch {
                // cssRules is not accessible, provide an empty array and insertRule/deleteRule
                const rules: CSSRule[] = [];
                Object.defineProperty(sheet, "cssRules", {
                    get() {
                        return rules;
                    },
                    configurable: true,
                });
                // Add insertRule if missing
                if (!sheet.insertRule) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    (sheet as any).insertRule = function (
                        rule: string,
                        index: number,
                    ) {
                        // Simple mock - just track that a rule was added
                        const mockRule = { cssText: rule } as CSSRule;
                        rules.splice(index, 0, mockRule);
                        return index;
                    };
                }
                // Add deleteRule if missing
                if (!sheet.deleteRule) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    (sheet as any).deleteRule = function (index: number) {
                        rules.splice(index, 1);
                    };
                }
            }
        }
    }

    return result;
};

// Remove duplicate innerText polyfill definition (already applied above)
// The code below was redundant and has been removed

// -----------------------------------------------------------------------------
// IFRAME POLYFILLS AND EVENT FIXES
// -----------------------------------------------------------------------------

// Fix iframe onload events in jsdom - they don't fire automatically in certain scenarios
// Override appendChild to trigger onload for iframes
const originalAppendChild = HTMLElement.prototype.appendChild;
HTMLElement.prototype.appendChild = function <T extends Node>(node: T): T {
    const result = originalAppendChild.call(this, node);
    if (node instanceof HTMLIFrameElement) {
        // Trigger onload asynchronously
        setTimeout(() => {
            if (node.onload) {
                node.onload(new Event("load"));
            }
            node.dispatchEvent(new Event("load"));

            // Apply polyfills to iframe's content document prototypes
            if (node.contentWindow) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const win = node.contentWindow as any;
                const iframePrototypes = [
                    win.HTMLElement.prototype,
                    win.Element.prototype,
                    win.Node.prototype,
                ];

                // Apply the same polyfills to iframe window
                iframePrototypes.forEach((proto) => {
                    applyInnerTextPolyfill(proto);

                    // scrollIntoView for Elements only
                    if (
                        proto === win.HTMLElement.prototype ||
                        proto === win.Element.prototype
                    ) {
                        applyScrollIntoViewMock(proto);
                    }
                });
            }
        }, 0);
    }
    return result;
};

// -----------------------------------------------------------------------------
// GLOBAL JQUERY SETUP
// -----------------------------------------------------------------------------

// Setup parent.window for tests that use iframes
if (!window.parent) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).parent = window;
}

import jQuery from "jquery";
// Make jQuery available globally for legacy code
globalThis.$ = jQuery;
globalThis.jQuery = jQuery;

// -----------------------------------------------------------------------------
// JQUERY PLUGIN MOCKS
// -----------------------------------------------------------------------------

// Mock jQuery localize plugin - used by many modules at load time
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(jQuery.fn as any).localize = vi.fn(function (callback?: () => void) {
    if (callback) {
        callback();
    }
    return this;
});

// Mock jQuery UI sortable plugin
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(jQuery.fn as any).sortable = vi.fn(function () {
    return this;
});

// Mock jQuery UI dialog plugin
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(jQuery.fn as any).dialog = vi.fn(function () {
    return this;
});

// -----------------------------------------------------------------------------
// WEBSOCKET SUPPRESSION
// -----------------------------------------------------------------------------

// Prevent WebSocketManager from creating real WebSocket connections in tests.
// Without this, code that calls WebSocketManager.addListener (e.g. the Talking
// Book tool's setupForRecordingAsync) will open a WebSocket to ws://127.0.0.1:3001
// (Bloom's backend port + 1). On Windows the TCP handshake for a closed port can
// hang for many seconds rather than failing immediately. More critically,
// WebSocketManager.continuouslyCheckForClosedSockets starts an infinite
// setTimeout(looper, 2000) loop after a 10s initial delay. Both effects keep
// worker-thread event loops alive after a test file finishes, preventing vitest
// from assigning those workers to the remaining test files.
// WebSocketManager already honours this flag for Storybook and Playwright tests.
(window as any)._SKIP_WEBSOCKET_CREATION_ = true;

// -----------------------------------------------------------------------------
// NO NETWORK
// -----------------------------------------------------------------------------

// Unit tests must not reach the network: there is no Bloom server here, so a real
// request only fails a moment later. When that failure is logged after vitest has
// torn the test file down, vitest fails the whole run although every test passed
// (it did so in the 2026-10-22 nightly, BL-17040). So every request is refused at
// once, and the test that made it fails, naming the request. Mock the call instead,
// with vi.mock of utils/bloomApi replacing just the function the code under test calls
// (not bloomApi's mockReplies, which is global and fragile). Code under test usually
// catches a failed request itself, which is why the failure is raised from afterEach
// rather than left to the request.
const requestsMadeByThisTest: string[] = [];
function refuseRequest(request: string): Error {
    let where = "outside any test";
    try {
        where = `in "${expect.getState().currentTestName ?? "?"}"`;
    } catch {
        // no test is running, e.g. a module making a request as it loads
    }
    requestsMadeByThisTest.push(`${request} (${where})`);
    return new Error(
        `Unit tests must not reach the network; mock this call: ${request}`,
    );
}
function failIfAnyRequestsWereMade(): void {
    if (requestsMadeByThisTest.length === 0) {
        return;
    }
    const requests = requestsMadeByThisTest.splice(0);
    throw new Error(
        "Unit tests must not reach the network. Mock these calls with vi.mock of utils/bloomApi:\n" +
            requests.join("\n"),
    );
}
const originalXhrOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest & { requestForUnitTests?: string },
    method: string,
    url: string | URL,
    ...rest: unknown[]
) {
    this.requestForUnitTests = `${method} ${url}`;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (originalXhrOpen as any).call(this, method, url, ...rest);
} as typeof XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest & { requestForUnitTests?: string },
) {
    throw refuseRequest(this.requestForUnitTests ?? "XMLHttpRequest");
};
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.reject(
        refuseRequest(
            `${init?.method ?? "GET"} ${input instanceof Request ? input.url : String(input)}`,
        ),
    )) as typeof fetch;
afterEach(failIfAnyRequestsWereMade);
afterAll(failIfAnyRequestsWereMade);

// -----------------------------------------------------------------------------
// C# INTEROP MOCKS
// -----------------------------------------------------------------------------

// Mock GetSettings function - injected by C# in production, needed by tests
// Based on GetSettingsMock.js from bookEdit/test
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).GetSettings = () => ({
    defaultSourceLanguage: "en",
    currentCollectionLanguage2: "tpi",
    currentCollectionLanguage3: "fr",
    languageForNewTextBoxes: "en",
    browserRoot: "",
    topics: [
        "Agriculture",
        "Animal Stories",
        "Business",
        "Culture",
        "Community Living",
        "Dictionary",
        "Environment",
        "Fiction",
        "Health",
        "How To",
        "Math",
        "Non Fiction",
        "Spiritual",
        "Personal Development",
        "Primer",
        "Science",
        "Tradition",
    ],
});
