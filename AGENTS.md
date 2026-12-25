This project has a web front-end at src/BloomBrowserUI.
The front-end uses pnpm 11.5.2. Never ever use npm or yarn.

# Architecture

- C# backend
- web front-end in React/Typescript
- WebView2 for hosting the web front-end in the desktop app
- We strictly control both ends of the API.
    - Don't worry about legacy API support. If you need to change the API, just change it on both sides.
    - Don't be overly defensive about error handling. If the API is used incorrectly, it's fine for it to throw an error. We want to know about it so we can fix it.

# Code Style

- React components are arrow function components (see the example below); `src/BloomBrowserUI/AGENTS.md` covers other functions
- do not destructure props
- do not define a props data type unless it is huge
- example: export const SomeComponent: React.FunctionComponent<{initiallySelectedGroupIndex: number;}> = (props) => {...}

- Avoid removing existing comments unless your changes make them inaccurate/obsolete
- Avoid adding a comment like "// add this line".

- Style elements using the css macro from @emotion/react directly on the element being styled, using the css prop. E.g. `<div css={css`color:red`}>`

- Where possible style things using @emotion/react rather than using sx objects.

- Avoid stacking/nesting ternary (`? :`) operators (e.g. `a ? x : b ? y : z`). They're too hard for humans to read. Use an if/else-if chain (or a switch) instead. A single, non-nested ternary is fine.

- For Typescript coding style, see ./src/BloomBrowserUI/AGENTS.md

# Testing

- Fail Fast. Don't write code that silently works around failed dependencies. If a dependency is missing we should fail. Javascript itself will fail if we try to use a missing dependency, and that's fine. E.g. if you expect a foo to be defined, don't write "if(foo){}". Just use foo and if it's null, fine, we'll get an error, which is good.
- Try to make it so that test failures indicate what went wrong. For example, `fail("An error occurred in setup; we should not have gotten here")` would be better than `expect(false).toBeTruthy();` and `expect(foo).toBe(3);` would be better than `expect(foo === 3).toBe(true);`.
- Add sanity checks to guard against falsely passing tests. For example, when unit testing a method, sanity check that the test data values are as expected before you call the method, and then after you call the method you can verify that those values have changed as expected.
- **No fixed delays in tests**, wherever they run: unit tests, the component tests under `react_components`, and the e2e tests in `src/BloomE2E`. A delay (`page.waitForTimeout`, a sleep) makes every run wait whether or not it needs to, and fails when the machine is slower than the delay assumed. Wait for the condition itself instead. A deadline on such a wait, after which the test gives up and fails, is fine. If a delay is justified, get the developer's approval and add a comment that says why.
- **Never accept a flaky test.** A test that fails without a code change to explain it is flaky from its first failure; it is reporting a real race, in Bloom or in the test: find out which and fix the cause. Waiting to see whether it fails again is accepting it. Any way of working around the flakiness instead (retries, re-running until it passes, waiting to see if it recurs, a longer timeout, a fixed delay, looser assertions, skipping the test, a test hook added to Bloom) needs the developer's permission first.
- **Keep a failure's evidence when you run a test again.** Each Playwright run empties
  `test-results/`, so give every run of a test you are investigating its own `--output` folder,
  or a passing rerun deletes the only trace of the failure ("Running" in `src/BloomE2E/README.md`).
- **Nightly CI failures:** each one has a YouTrack card tagged "Nightly Failure", which records what is already known about it. To look at recent nightlies, follow `.claude/skills/nightly-triage/SKILL.md`, which keeps those cards up to date.

## Don't assume the machine is running in English

Many users' machines use a comma decimal separator, Turkish casing (where `"IMG".ToLower()` is
`"ımg"`) or Thai collation (where `"en-US".IndexOf("-")` is 0). So **Bloom runs in the invariant
culture**: `Program.Main` calls `UserCulture.UseInvariantCulture()` first, and machine data — CSS
measurements, version numbers, tool arguments and output, anything going into a file or a log — is
parsed and formatted the same everywhere without naming a culture. (Being explicit with
`CultureInfo.InvariantCulture` or `ToUpperInvariant` is still fine.) **For numbers and dates shown
to or read from the user, and for sorting lists the user reads, use `UserCulture.Current`**, the
user's regional format. Reading or setting `CultureInfo.CurrentCulture`, or using
`StringComparison.CurrentCulture`, is a build error in BloomExe (`src/BloomExe/BannedSymbols.txt`).
`CurrentUICulture`, which picks translations, is not affected. String searches still need
`StringComparison.Ordinal` (CA1310): even the invariant culture ignores characters such as the soft
hyphen and zero-width space. Tests must not assume English either; see `src/BloomTests/AGENTS.md`.

## Building and testing while a Bloom is running

- **C#:** build and test through `build/agent-dotnet.sh` (PowerShell: `.ps1`), never bare
  `dotnet`, because the developer's running Bloom locks the shared output. The wrapper, the
  per-run temp isolation, and the opt-in Reading App Builder real-build test are described in
  `src/BloomTests/AGENTS.md`.
- **Front-end:** editing `.ts`/`.tsx`/`.less` needs no build; the dev server pushes it into the
  running Bloom. `pnpm test`, `pnpm lint`, `pnpm typecheck` are always safe. **Never run the full
  `pnpm build` yourself**; to confirm the production bundle compiles use `build/agent-vite.sh`.
  Details, including what to do if the vitest suite seems to hang, are in
  `src/BloomBrowserUI/AGENTS.md`.

# Preflight checks

Checks the `preflight` skill runs on this repo, in addition to its own.

- **E2E specs at the nightly's window size.**
  - **Applies when** the diff against the base adds or changes any `src/BloomE2E/tests/*.spec.ts`.
  - **Run** each of those spec files once, headless, at the nightly CI runner's window size:
    `BLOOM_E2E_VIEWPORT=nightly BLOOM_AUTOMATION_MONITOR=headless pnpm exec playwright test <spec files>`
    from `src/BloomE2E`. The run needs a current build (see "Testing a front-end change" in
    `src/BloomE2E/README.md`).
  - **Passes when** every test in those files passes. A failure here that does not show at your
    own window size is still a failure: the nightly will hit it.
- **The guide for a person's own AI is still true.** `connect-my-ai/` tells the AI of a Bloom user how books are stored and
  what Bloom can do, and that AI cannot see our source.
  - **Applies when** the diff touches `src/`, `DistFiles/localization/en/` or `connect-my-ai/`.
  - **Run** `node build/guide-pages-to-review.mjs <base>`, which takes a second. For each page that it lists, read the
    change that it names and the page. Correct the page, or the rule in `connect-my-ai/tools/validate`, when the
    change makes it untrue. A change that only moves code, or fixes something the guide does not mention, needs nothing.
    Then run `node --test build/connect-my-ai-guide.test.mjs "connect-my-ai/tools/features/*.test.mjs" "connect-my-ai/tools/validate/*.test.mjs"`
    (a few seconds). When the diff touches `connect-my-ai/`, run all of its tests instead of those two folders:
    `"connect-my-ai/**/*.test.mjs"` (two minutes).
  - **Passes when** the tests pass, and the preflight report says for each listed page, in a few words, what you corrected
    or why it is still true.

# Terminal
The vscode terminal often loses the first character sent from copilot agents. So if you send "cd" it might just say "bash: d: command not found". Try prefixing commands with a space.

# Running Bloom
- Do not run an already-built `Bloom.exe` directly, because it may be stale and miss local code changes. The exception is Bloom's command-line verbs, such as `upload` and `login`: build first (`dotnet build src/BloomExe/BloomExe.csproj`), then run `output/Debug/AnyCPU/Bloom.exe <verb>`.
- Use a source-aware launcher that picks up the current repo state. Right now the default launcher is `./go.sh` at the repo root. An agent starts it through the `run-bloom` skill (`launcherControl.mjs --ensure-running`), which passes `--dont-disturb` so Bloom never takes the developer's foreground or keyboard; an agent that runs `./go.sh` itself passes `--dont-disturb` too. A plain `./go.sh` is for a person testing by hand, and that Bloom behaves normally. If a build fails with errors like missing `PodcastUtilities`, `IDevice`, or other types/namespaces
  that "could not be found" (CS0246) in files such as `src/BloomExe/Publish/BloomPub/usb/AndroidDeviceUsbConnection.cs`, the problem is probably that this worktree has not got its dependencies yet. Fix that with `./init.sh`.

- Do not launch Bloom with `dotnet run` or `node scripts/watchBloomExe.mjs` unless you are specifically working on the launcher scripts themselves or a better repo-supported source-aware launcher has been documented.

- To put a book on Bloom Library, use `Bloom.exe upload`, not the Publish tab. The team skill `upload-bloom-book` has the steps; `src/BloomExe/CLI/UploadCommand.cs` has the options.

If you create new files for temporary purposes (e.g. output or artifact or log files), be sure to clean them up when you're done and be careful not to accidentally commit them.

# Localization
Whenever you add, modify, or review localizable strings (XLF entries), follow `.claude/skills/xlf-strings/SKILL.md`. For how Crowdin works and why those rules exist — including why a no-longer-used string is marked obsolete rather than deleted — see `DistFiles/localization/README.md`.

Two rules apply at all times, even outside that skill:
- **Only ever edit files under `DistFiles/localization/en/`** — never touch the other language subdirectories.
- **Never delete a `<trans-unit>` on your own initiative**, even an obsolete one, and even when you are confident nothing uses it. Mark it obsolete and leave it.

# Commenting
All public methods should have a comment. So should most private ones!

# Git Committing
Always include a good description when creating a git commit.

# Issue tracker
This project tracks work in **YouTrack**, at https://issues.bloomlibrary.org/youtrack (Kanban
boards). Ticket ids look like **`BL-16572`** (`BL-` plus a number). The skill that talks to it is
**`youtrack-api`** — use it for any tracker operation (read an issue, find the id for the current
work, list/post comments, set an issue's State); the higher-level `youtrack-*` skills build on it.

To find the ticket id for the branch you are on, look for a `BL-XXXXX` token in the branch name,
then the PR title, then recent commit messages. Not every branch has a card — some work (small
cleanups, branding tweaks, tooling) is done without one, so finding no id is a normal outcome, not
a reason to go hunting.

**A `[6.X]` prefix on a card's summary names the target branch.** If a card's summary starts
with something like `[6.4]` or `[6.5]`, the fix belongs on that `VersionX.Y` branch. Before
starting, check the branch you are about to branch from and the PR base you plan to use; if
they don't match the prefix, stop and confirm the target with the user rather than guessing.
A card with no prefix has no branch requirement from this rule.

# Plans for multi-step or future work
In-progress plans, refactoring proposals, and other short-lived repo-level guidance live under
`docs/<slug>/`, one folder per effort.

# Nested AGENTS.md files
Guidance that only matters in one part of the tree lives in an `AGENTS.md` in that folder
(`src/BloomBrowserUI`, `src/BloomTests`, `src/content/branding`, …).

# Skills
Reusable, task-specific procedures for this repo live in `.claude/skills/<name>/SKILL.md`, a
folder both Claude Code and GitHub Copilot discover on their own. When a request matches one,
follow its `SKILL.md` as the authoritative procedure (it may have more files alongside it); an
agent that does not discover skills automatically should open the file itself.

Team-wide workflow skills that are not specific to this repo (the preflight → self-review →
peer-review pipeline, Devin and Reviewable review handling, YouTrack operations) live in
https://github.com/BloomBooks/bloom-team-skills — install per its README (clone + symlink
into `~/.claude/skills`).
