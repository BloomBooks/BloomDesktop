# The feature index

For whoever maintains the index; the person's AI does not need this page, because it looks everything up with
[tools/features/find-feature.mjs](../tools/features/README.md).

The index has one short entry for each thing that a person can do in Bloom. It answers three questions of an AI: what
Bloom calls the thing that the person means, where it is in the window, and whether the AI can do it by itself. Details
belong in the pages that `see` points to.

**A wrong entry is worse than a missing one.** The AI repeats it to somebody who cannot check it. Write only what you read
in Bloom's source. The documentation site and the manual test cases tell you what to look for, and both are often behind the
source.

## How it is laid out

One JSON file for each area. JSON, because a program must search it, a field that is missing or misspelled is easy to
test, and a changed entry shows in a pull request as a few changed lines. `index.json` holds the version of Bloom that the
index was last checked against, and the subscription features that have no entry, with the reason.

Each area has an `id`, a `title`, the `sources` that its entries were read from (files and folders of the repo), and
`entries`:

| Field | What it says |
| --- | --- |
| `id` | short name, unique in the whole index. Tests and people refer to it, so keep it |
| `name` | what it is, with Bloom's own word for it where there is one |
| `says` | what people say when they mean it, in their words: the wish, the complaint, the wrong name |
| `where` | the path to click, or where the thing shows |
| `stores` | what changes in the book or the collection: file, element, attribute, setting |
| `see` | the page of this package that says more, with its heading: `format/styles.md#changing-the-size-of-text` |
| `agent` | `files`: an AI can do it by changing files. `command`: with `bloom.mjs` or a `Bloom.exe` command. `person`: only in Bloom's window |
| `how` | the tool or command for that |
| `feature`, `tier` | the subscription feature in `FeatureRegistry.cs`, and its tier there |
| `experimental` | the token in `ExperimentalFeatures.cs`, when it must be turned on first |
| `since` | the Bloom version that brought it, from 6.0 on, when the source or the release notes say so |
| `note` | the one thing that would surprise the person: a condition under which the control is missing, a limit |
| `verb` | for a `Bloom.exe` command, its name |
| `bloomCannot` | true for something that people ask for and Bloom does not do. `where` then says what to do instead |
| `unchecked` | the fields that nobody could check in the source. The tool prints this |

**A label of Bloom's window** is written `[Change Layout](EditTab.CustomPage.ChangeLayout)`: its English text and its
string id in the XLF files. The tool puts the person's language in its place. Only `name`, `where` and `note` can hold
labels. Words that Bloom does not localize stand there plainly.

The index is in English only. The AI translates what the person said before it searches.

## Adding or correcting an entry

1. Find the component that shows the control: search `src/BloomBrowserUI` and `src/BloomExe` for its string id. Read under
   which conditions it shows, is disabled, or needs a subscription.
2. Write the entry. For `agent`, look at what [core/tools.md](../core/tools.md), `tools/bloom/README.md` and `format/` offer.
3. Ask for it as a person would, without the words that you put in `says`:
   `node connect-my-ai/tools/features/find-feature.mjs "<words>"`. If it does not come up, add what was missing to `says`.
4. Run the tests: `node --test "connect-my-ai/tools/features/*.test.mjs"`. They compare the index with the English strings,
   `FeatureRegistry.cs`, the commands of `Bloom.exe`, the pages and the tools. They cannot tell whether a path is right.
5. For more than a few entries, have an agent that did not write them check each against the source. In the first 298 entries,
   that found some 20 false statements, and as many conditions that were left out.

## At each release

1. See what changed since the last version, with its branch or tag:

   ```
   node connect-my-ai/tools/features/changed-strings.mjs origin/Version6.5
   ```

   It lists the string ids that were added, removed, made obsolete or reworded, the entries that name them, and the areas
   whose `sources` changed.
2. For each new string, decide whether a feature without an entry is behind it. For each area that changed, read
   `git diff <version> -- <its sources>`, and look for controls that moved, disappeared or got a new condition. Check the
   entries of that area again.
3. Do the same for the pages: `node build/guide-pages-to-review.mjs origin/Version6.5` lists those whose source has changed since
   that version. Read each change, and correct the page.
4. Run the tests, and correct what they report.
5. Set `bloomVersion` in `index.json`. A test fails until it is the version in `build/Bloom.proj`.
