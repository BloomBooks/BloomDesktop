# The canvas suite

This folder holds BloomE2E's canvas suite: tests of working with canvas elements on a Canvas page
and of the Canvas Tool in the toolbox. It runs like every other BloomE2E spec, so the nightly runs
it, and its specs build on `fixtures/canvasTest.ts` and the helpers in `helpers/canvasSuite/`.

## Running

From `src/BloomE2E`, with Bloom built (see `.claude/skills/add-e2e-test/SKILL.md`):

- `pnpm exec playwright test tests/canvas`
- `pnpm exec playwright test tests/canvas/01-toolbox-drag-to-canvas.spec.ts`

`fixtures/canvasTest.ts` extends `fixtures/bloomTest.ts`: each worker launches its own Bloom on
an empty Enterprise collection (below Pro, the Canvas tool's palette sits behind a subscription
notice), and the first test makes a Basic Book with a Canvas page.

Execution mode:

- Default (`shared`): every test works on that one Canvas page, and each test removes the canvas
  elements it added, back to the count the page had before the first test. Page loads are the
  slow part of this suite, so this is much faster.
- `BLOOM_CANVAS_E2E_MODE=isolated`: each test gets a new Canvas page.

`BLOOM_CANVAS_E2E_SHOW_TEST_NAME=true` puts a banner naming the test over Bloom's window, for a
person watching a run.

## Frame model and selectors

Bloom's Edit tab is several iframes. Resolve frames by **name**, never by position:

- Toolbox frame: name `toolbox` (URL usually contains `toolboxContent`).
- Editable page frame: name `page` (URL usually contains `page-memsim-...htm`).
- The `page` fixture is Bloom's shell document, not the editable page.

Selectors the helpers rely on (keep them centralized in `helpers/canvasSuite/`):

- Canvas tool tab header (the toolbox is a MUI accordion; the header's icon carries the tool's
  canonical id): `.MuiAccordionSummary-root:has([data-toolid="canvas"])`. Check whether `#canvasToolControls`
  is already visible first; if it is, do not click the tab again.
- Canvas surface: `.bloom-canvas`. Created elements: `.bloom-canvas-element`.
- Palette items: `[data-testid="palette-<canvas element type>"]` inside `#canvasToolControls`.

Troubleshooting: a canvas wait that times out usually means you selected the shell document
instead of the `page` frame.

## Dragging from the palette

`dragPaletteItemToCanvas` does not press the real mouse on a palette item. A palette item is an
HTML5 draggable, and a real press hands the drag to Windows, which can wedge Bloom's WebView2; so
it raises the drag-and-drop events itself, through `dispatchPaletteDrag` in
`helpers/canvasElements.ts`, which runs every line of Bloom's that a real drop runs. Every other
gesture (moving, resizing, cropping an element) uses the real mouse.

## Native dialogs (safety rule)

Do **not** let a native OS dialog open unprepared: Playwright cannot see or dismiss it and the
run hangs. `Change image` and `Choose image from your computer...` are safe (they open the web
image gallery); the gallery's `Open File...` under `This Computer`, and either command on a GIF,
reach the native file picker. This suite's Bloom runs with `--e2e`, so a test that must get past
the picker names the file first with the `e2e/nextFileToChoose` hook (`helpers/nativeDialogs.ts`).
Do not invoke `Choose Video from your Computer...` or `Record yourself...`; if coverage needs
them, verify presence/enabled state only.

## Stability notes for future agents

- Shared mode teardown is implemented in the fixture using `CanvasElementManager` APIs (not click-based selection), because overlay canvases can intercept pointer events.
- Prefer visible-only locators for context controls and menu lists (`:visible`), because hidden duplicate portal/menu nodes can appear during long runs.
- Prefer close-to-user-behavior setup in specs: create the same element type the test is validating, from the palette.
- Never accept a flaky test; working around one, retries included, needs the developer's permission first (see "Never accept a flaky test" in the root AGENTS.md). Any non-user-like setup shortcuts require explicit human approval, recorded in a code comment. For example, avoid substituting different element types just to reduce flakiness unless explicitly approved and clearly documented in the spec.
- `11-shared-mode-cleanup.spec.ts` is a regression check that shared-mode per-test cleanup restores baseline element count.

## Creating tests

- Keep tests minimal by moving complexity into shared helpers.
- Group coverage by behavior and by underlying canvas modules.
- Prefer semantic assertions over style-only assertions.
- Keep design helper-first and data-driven (avoid repetitive long test bodies).
- You are encouraged to add `data-testid` attributes to elements (by modifying the react or other code) as needed if helpful in selecting them.
- `test-script-experiment.md`, beside this file, holds notes from a manual exploration of the Canvas Tool in a running Bloom.
