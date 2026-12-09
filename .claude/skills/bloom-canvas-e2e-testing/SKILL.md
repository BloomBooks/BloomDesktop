---
name: bloom-canvas-e2e-testing
description: Build and run BloomE2E's canvas suite, the Playwright end-to-end tests of Canvas Tool behavior (drag from the toolbox onto a Canvas page, canvas element interactions), which launches its own Bloom. Use when asked for canvas e2e tests, to reproduce a canvas drag/drop regression with a test, or to run the canvas suite.
---

# Canvas e2e tests

The suite, its fixture, its helpers, the frame model, the selectors, the run commands and the
stability rules all live with the tests: read and follow `src/BloomE2E/tests/canvas/AGENTS.md`.
The suite is part of BloomE2E, so the `add-e2e-test` skill's procedure (building Bloom, keeping
each run's evidence, the gate) holds for it too. This skill only says when to reach for it and
repeats the one rule that can hang a run.

**Use it for** automated tests of Canvas Tool behavior on a Canvas page. **Not for**
component-harness tests under `react_components/*/*.uitest.ts` (`component-test` skill).

**Never let a native OS dialog open unprepared** (file picker, video capture, "Record
yourself..."): Playwright cannot see it and the run hangs. The AGENTS.md above lists which
commands are safe and how a test gets past a picker.
