// Stands in for "@playwright/test" when importE2e (openBloomSessions.mjs) loads the e2e helpers
// outside the test runner. There, expect() gives up after 5 seconds, while the helpers count on the
// 30 that playwright.config.ts gives them.
import { createRequire } from "node:module";
import path from "node:path";
import { e2eRoot } from "./openBloomSessions.mjs";

// By its path, so that the hook that brings imports here does not bring this one too.
const require = createRequire(path.join(e2eRoot, "package.json"));
const playwright = require(
    path.join(e2eRoot, "node_modules", "@playwright", "test"),
);

export const { chromium, test } = playwright;
export const expect = playwright.expect.configure({ timeout: 30000 });
