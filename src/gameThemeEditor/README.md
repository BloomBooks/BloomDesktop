# bloom-game-theme-editor

A **self-contained** editor for Bloom *game themes* — named sets of CSS custom
properties (`--game-primary-color`, `--game-button-bg-color`, …) that style
drag-activity game pages.

This is its own project directory on purpose. It depends on **nothing** in
`BloomBrowserUI`; the only coupling to a host application is the small contract in
[`src/host/IGameThemeEditorHost.ts`](src/host/IGameThemeEditorHost.ts) plus the
`mount()` / `unmount()` functions exported from [`src/index.tsx`](src/index.tsx).

Its one import from outside is the list of contrast checks, `assistant-skills/tools/lib/theme-contrast.mjs`, which
Bloom's Assistant uses too. That file is plain JavaScript that imports nothing.

## How it is consumed

A host (in Bloom: the toolbox's frame, which mounts the panel in the top window — see
`BloomBrowserUI/bookEdit/toolbox/games/gameThemeEditorHost.ts`) does:

```ts
import { mount, unmount } from "gameThemeEditor"; // vite alias → this project's src
mount(containerDiv, host /* : IGameThemeEditorHost */);
```

The host object owns everything application-specific:

- **Live preview** — `setLiveVariable(name, value)` sets the CSS custom property on the
  live page. The browser's native cascade (see `gamesThemes.less`'s `.apply-game-theme()`)
  derives every dependent variable, so the real game recolors instantly. There is
  deliberately **no preview component** in this project.
- **Choosing a color** — `chooseColor` opens the host's color picker with the theme's own colors as swatches. Bloom
  opens the picker that the rest of Bloom uses, in the workspace's window
  (`BloomBrowserUI/react_components/color-picking/colorPickerDialog.tsx`).
- **Persistence** — `saveToBook` / `deleteFromBook` / `saveToFactorySource` (developer-only) /
  `canSaveToFactorySource`. The editor never writes in the collection's `customCollectionStyles.css`. When somebody wrote
  a theme there by hand, the editor opens it, cannot rename it, and saves the book's own copy, which wins over it.
- **Seeding** — `readAppliedVariables` (computed colors) and `getThemeDefinition`
  (which variables a theme sets explicitly).

## Build

For now the project has no independent build step in Bloom; the BloomBrowserUI Vite build
consumes its TypeScript source directly via a `resolve.alias` (`gameThemeEditor`). Its
`package.json` records its identity and dependencies so it can later be promoted to a real
workspace if install-level isolation is wanted.
