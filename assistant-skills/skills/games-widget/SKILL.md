---
name: games-widget
description: "Put an activity that was made in another program, such as Active Presenter or H5P, into a page of a Bloom book: a widget, a .wdgt or .zip file with HTML inside. Not for converting one into Bloom's games (games-from-widget)."
---

# A widget: an activity from another program

1. Add Bloom's page for it: `node <package>/tools/pages/add-page.mjs "<book>" "Widget Page" --write`.
2. Unpack the `.wdgt` or `.zip` file into `activities/<name>/` in the book's folder. It must have an `index.html`.
3. On the page, take `bloom-noWidgetSelected` off the `.bloom-widgetContainer`, put `<iframe src="activities/<name>/index.html"></iframe>` in it, and
   set `data-activity="iframe"` on the page.
4. Run the validator. Ask the person to try the activity in the BloomPUB preview in the Publish tab.

You can change the page around a widget, but not the activity inside it: that takes the program that made it. To change or translate the activity, turn it into Bloom's own games: the skill [games-from-widget](../games-from-widget/SKILL.md). A widget needs a Pro subscription, like Bloom's own games.
