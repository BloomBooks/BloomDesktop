# Wall Calendar fixture

`Wall Calendar/` is a calendar that Bloom 6.6 made from its Wall Calendar template, for
`tests/wall-calendar-landscape-pdf.spec.ts` (Test Case ID 62). A test cannot make one itself: the
template opens its Setup box, which an `--e2e` Bloom cannot open (AUTOMATION-DEBT.md, "An `--e2e`
Bloom crashes when it opens a legacy-DPI dialog that hosts a browser").

It was made in a collection with Traditional front matter, by a Bloom started without `--e2e`,
with the Setup box's defaults (the year 2027, English month and day names) and its OK pressed over
UI Automation. Only the files that Bloom does not make again when it opens a book are kept:
`Wall Calendar.htm`, `meta.json`, `appearance.json` and the template's `wallCalendar.css`.
`appearance.json` matters: without it Bloom opens the book under the legacy theme, whose page
margins are wider than the calendar's, and the six-week months then run past the margins.

One change was made by hand: the Flyleaf page that Bloom added after the front matter was taken
out of `Wall Calendar.htm`, so that the test sees Bloom add it again.

To make it again, after a change to the template: make a Wall Calendar as above (or in Bloom by
hand, in a collection with Traditional front matter), copy those four files here, and take the
`<div class="bloom-flyleaf ...">` page out of the `.htm`.
