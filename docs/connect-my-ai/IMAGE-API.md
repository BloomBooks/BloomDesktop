# Running the AI Image Editor without its window

How a person's own AI changes the pictures of a book with Bloom's AI Image Editor, and why it is built this way. John asked for
it on 24 December 2026, after a practice session in which an AI drove the editor's window: "We would rather be able to have
the agent drive an API off of that editor to make image changes, without showing the UI."

Statements here are true of the branches `BL-17639-image-api` (Bloom) and `headless-tool-runs` (bloom-ai-image-tools), unless they
say otherwise.

## What it does

Four actions, for one book at a time. The first job that it must do well is the style "Black & White for Printing" on every picture
of a book.

| Action | `bloom.mjs` | Spends money | Changes the book |
| --- | --- | --- | --- |
| `tools` | `picture-tools` | no | no |
| `estimate` | `estimate-pictures` | no | no |
| `run` | `make-pictures` | yes | only adds to `.ai-image-editor/history` |
| `apply` | `use-pictures` | no | yes |

It offers each tool of the editor that makes one picture from one picture and needs no other picture to go by: Change Style, Improve
Quality, Change Text, Coloring Book, Add Stylized Title, Change Ethnicity, Custom Edit, Remove Object and Remove Background. The
editor decides that by the same property that lets a tool run on many pictures in the window (`allowBatch`), so a tool that is added
there appears here.

## The editor does the work, in an off-screen browser

**Bloom loads the same app that the window shows, with `?mode=bloom-headless`, in an off-screen WebView2.** The app then shows no
interface and puts `window.bloomAiImageToolsHeadless` on the page, with `start(request)` and `statusJson()`. Bloom gives it a request
and reads the status until it is done. `BookProcessor` works with an off-screen page in the same way.

The request holds the same `init` payload that the window gets, so the editor knows nothing new about Bloom. The run goes through the
same `runToolOnImage`, the same pool of four at a time with waiting when a service is busy, the same history records and the same
analytics events. Where the window's component had that code inside it, the code moved to `lib/` and both use it (`toolRunRecords.ts`,
`trackedToolRun.ts`, `persistedToolSettings.ts`).

What we considered instead:

- **A module that Node runs.** The tools need a browser: they read pixels and crop with a canvas, detect line drawings, and remove
  backgrounds with a model that runs in WebGPU or WebAssembly. We would have to replace all that for Node, and test it twice. Node would
  also have to be given the person's OpenRouter key.
- **Driving the window's own interface.** This is what the AI did in the practice session. It took 3 minutes 20 seconds and 18 calls for
  one picture, needs the developer's tools, and breaks when the interface changes.
- **A second implementation in C# or in the guide.** The prompts, models and prices would drift from the editor's.

## Making and applying are two steps

A picture takes a minute or so, and a book ten minutes or more. Holding a book for that long would lock the person out of it. So:

- **Making** happens in a Bloom with no window, on a temporary copy of the book, whether or not a Bloom is open. The editor saves each
  picture in the real book's `.ai-image-editor/history` as soon as it has it. Bloom does not hold that folder in memory, so the person can
  go on working, and a crash loses nothing that was paid for.
- **Applying** takes a few seconds. It is the commit of the editor's window (`AiImageEditorApi.ApplyReplacements`, which came out of
  `HandleCommit`): it brings the file into the book, writes the credits into it, takes the crop off and saves. It happens in the Bloom that
  has the collection open, if one has, under the same rule as `external/process-book`: not while the book is open in the Publish tab, and
  in the Edit tab only when the AI has locked it. The dialog that shows during `process-book` keeps the person out meanwhile.

**`apply` never replaces somebody's later work without a word.** A result remembers what its place showed when it was made: the
content of the file, credits included, and the crop. `apply` refuses when the place shows anything else, unless it shows another result
made from the same picture, just as `apply` left it. After the person has said so, `replaceChanged` overrides this.

The same picture on the cover and on a page is made once, and `apply` puts it in both places. We compare the content of the files,
because after an `apply` each place has a file of its own.

A run is refused while the book still needs its page layout update. That update can give pages other ids, and the temporary copy would
then name places that the real book does not have. `estimate` and `tools` do the update on their copy.

## The two doors

- **`Bloom.exe aiImages <request.json>`** does everything with no window. It refuses to `apply` when a running Bloom has the collection
  open.
- **`external/ai-images`** (POST the same request) and **`external/ai-images-status?jobId=`** in a running Bloom. The first answers with
  a job id, and the second gives the progress and then the reply. `apply` runs in that Bloom. For the other actions it starts
  `Bloom.exe aiImages`, as `external/check-book` starts `checkBook`.
- **`bloom.mjs`** picks between them as it does for `check`.

The request and the reply are in `src/BloomExe/AiImages/AiImagesContract.cs`:

```json
{ "action": "run", "bookFolder": "C:\\…\\The Moon", "tool": "change_style",
  "params": { "styleId": "print-black-and-white" }, "pictures": ["moon.png"], "maxCostUsd": 2.5 }
```

## Who pays, and what the AI can spend

Nothing about paying changed. Each picture is paid from the person's own OpenRouter account, with the key that Bloom keeps for the editor.
Bloom has no credits of its own for this. The feature needs the same subscription (Pro), and a Playground book makes no pictures.

- **The person's AI never gets the key.** Bloom gives it to the editor's page, as it does for the window. It is in no reply and no file. A
  program that runs as the person can still decrypt it, as `ServiceKeyStore` explains; this changes nothing there.
- **John's rule** of 24 December 2026: a job of 1 US dollar or less needs no question, and a job that costs more waits for the person's
  yes. `estimate` gives the total and says whether `run` would refuse it.
- **Bloom enforces the amount, and not the yes.** `run` refuses a job whose estimate is above 1 dollar unless the request names a higher
  `maxCostUsd`. While it runs, it checks the limit before every request to OpenRouter, also when one picture asks again after an answer
  without a picture, and it counts what each answer cost. A price is known only from the answer. So the four requests that are under way
  together can still cost more than was expected of them, and after that each request is expected to go over its estimate as far as the worst one did. An AI that names an amount without asking, or that splits a job into
  small ones, is not stopped by this. The spending limit that a person can set for the key at OpenRouter always holds.

## Trying it for nothing

Set the environment variable `BLOOM_AI_IMAGES_FREE_TEST_MODEL` to anything, for `Bloom.exe` and for the Bloom that answers the API.
Estimates and limits then work with the real prices, and the pictures come from the editor's "Local Dummy" model, which stamps the picture
with the page that it is for. Bloom then does not hand over the OpenRouter key at all, so nothing can be spent. This needs a developer or
alpha build. **Without that variable, a developer's trial spends the developer's own money**, because the key belongs to the Windows user
and not to the settings folder that `--user-settings-folder` names.

## What the window does that this does not

- Create an Image, and the tools that need references or make several pictures: Apply Localized Characters, Extract Cast of
  Characters, Break into Pieces, Make GIF, Generate Palette.
- The analytics event "AI Image Editor Accept". The window sends it when a result is committed, and here the editor is not running
  at that time. Bloom's own event, "Change Picture" from "ai-editor", is sent for each place. The other events carry `withoutWindow`.
- Remembering what a run cost, to show as the price next time.

## Before it can ship

The editor's part must be released first. Then Bloom's `package.json` must name that version. With an older editor, every action answers that
the editor works only in its window.
