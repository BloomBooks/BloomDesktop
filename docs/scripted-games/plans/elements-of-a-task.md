# Which elements belong to which task: the ways to model it

**Superseded on 19 December 2026:** John decided after the mockups that a task with its own pictures or text is a page of its own, so a row names no elements and none of the ways below is needed (`design.md` §1.2, §2.2, §4.19).

John, on whether a row of the task table can name elements of the page: "I suppose it's yes, but
it's not clear to me how this would work. Put some thinking into considering alternative ways to
model the same thing. For example, instead of saying that a row somehow registers elements on the
page, think about if it's simpler for the thing on the page to have a tag. Make sure you think
through all the modeling alternatives."

The thing to model: on a page that plays several tasks, some elements show only while one task
plays (task 2's question, its picture, its options), some show in several tasks but not all, and
the rest show always. `design.md` §2.3 models this today by having each row list element ids.
`later-rows-mockups.html`, beside this file, shows how each way looks to an author in the editor.

## 1. How Bloom marks elements today

A model that matches what Bloom already does costs less to build and less to learn.

- **The Start, Correct, Wrong and Play tabs.** Each element that belongs to the Correct or Wrong
  tab carries a class on itself: `drag-item-correct` or `drag-item-wrong`. The tab being shown is a
  class on the element that wraps the page: `drag-activity-start`, `drag-activity-correct`,
  `drag-activity-wrong` or `drag-activity-play` (`GameTool.tsx` line 712). `Games2027.less` hides
  `.drag-item-correct` and `.drag-item-wrong` everywhere and shows them only under the matching page
  class (lines 37 to 48). An element with neither class belongs to Start and Play.
- **How an element gets that class.** While the author has the Correct tab chosen, the Game tool
  offers text, picture and video items to drag onto the page, and each new item gets
  `drag-item-correct` (`classToAddToItems` in `GameTool.tsx`, lines 1494, 1509 and 1713 to 1745).
  The author never sees or types the class.
- **Drag targets.** The pairing of a tile and its target is also an attribute on each element: the
  tile carries `data-draggable-id="<id>"` and its target `data-target-of="<id>"`. The canvas element
  menu's "Part of the right answer" adds or removes the target (`canvasControlRegistry.ts`, line
  382).
- **Text that shows on several pages.** An element with `data-book="<key>"` holds text that Bloom
  keeps the same on every page that has the key, such as the title on the cover and the title page.
  `BookData.cs` gathers every element that has `data-book`, whatever its key (line 1489). Whether
  that works for a key that a game page invents is to check.
- **Duplicate.** The canvas element menu's Duplicate builds a new element and copies only listed
  classes and attributes (`CanvasElementDuplication.ts`, lines 181 to 207: `bloom-noAutoHeight`,
  `bloom-gif`, the button class, the fit mode, `data-sound`). Any new marker must be added there,
  or a duplicated element loses it.
- **Nesting.** Canvas elements are flat children of the `bloom-canvas`. Bloom has no element that
  groups other canvas elements.

So Bloom's habit is: **the element carries a mark of where it belongs, and the page carries a mark
of what is being shown.** Nothing on the page lists elements.

## 2. The two examples

**Cat and Dog and the Hats, page 16c** (`cat-and-dog-hats.md` §3.2): three choice questions, each
its own task with its own picture, question text and options. Nothing is shared between tasks
except the background. The rows play in a random order (`shuffleTasks`).

| Task | Elements |
|---|---|
| help | picture of story page 9; "How does Elephant help Cat and Dog get their hats from the water?"; four options |
| wind | picture of story page 7; "The wind blows Cat and Dog's hats into the water."; True, False |
| unwell | picture of story page 13; "Look at the picture. What was wrong with Elephant?"; four options |

**"Las vocales", vowel page 13b** (`match-audio-and-word.md` §3.1), built from Click & Learn
template 4's project: five tasks and 23 elements that belong to tasks, four or five showing at a
time. The question text "¿Cuál es la seña correcta de la imagen?" belongs to tasks 1, 3 and 5 and
not to 2 and 4: an element shared by some tasks but not all.

| Task | Elements |
|---|---|
| 1 | the question text; sign video 1; pictures iglesia, abeja, estrella |
| 2 | handshape A; letters u, a, e |
| 3 | the question text; sign video 3; pictures agua, isla, imán |
| 4 | letter a; handshapes E, I, A |
| 5 | the question text; sign video 5; pictures oso, uña, aguacate |

## 3. The ways

Six ways follow. A and B differ only in where the link between a task and its elements is written.
C and D change what holds a task. E is B seen from the editor. F removes per-task elements.

### A. The row lists its elements (what `design.md` §2.3 has now)

Each element that belongs to a task carries `data-game-element-id`; each row lists the ids in
`showElements`. An element that no row lists always shows.

```html
<div class="bloom-page" data-game-script="chooseOneOption.js"
     data-game-tasks='[
       {"values": {"rightOption": "help-drinks"},
        "showElements": ["help-picture", "help-question",
                         "help-boat", "help-swims", "help-net", "help-drinks"]},
       {"values": {"rightOption": "wind-true"},
        "showElements": ["wind-picture", "wind-statement", "wind-true", "wind-false"]},
       ...]'>
  <div class="bloom-canvas-element" data-game-element-id="help-picture">...</div>
  <div class="bloom-canvas-element" data-game-element-id="help-question">...</div>
  <div class="bloom-canvas-element" data-game-role="option"
       data-game-element-id="help-drinks">...He drinks all the water....</div>
```

On 13b the question text has one id, `q-sign`, and rows 1, 3 and 5 each list it.

- **An author adds a task** by adding a row to the table and, for each new element, giving it an
  id and adding the id to the row. Without a Game tool control, that is editing JSON in a page
  attribute, which only the AI that set the game up would do.
- **A translator sees** whatever the editor shows. The design today shows the first row's elements
  on every tab other than Play (§1.3), so the translator does not see tasks 2 and 3 at all unless
  Bloom builds a way to choose a task.
- **Shuffling:** no effect. A row and its list move together.
- **Shared by some tasks:** each of those rows lists the element, as `q-sign` on 13b.
- **Copying the page into another book:** everything is in the page, so it copies as any page does.
  Duplicating an element gives a new element with no id, or the same id if Duplicate copies it;
  either way the row's list does not follow, and the author must fix it.
- **Bloom must build:** a way to choose which task the editor shows; a way to put an element in a
  task (a list of checkboxes per row, or "add to the task being shown" when an element is made);
  keeping the lists right when an element is deleted or duplicated; ids that the author never
  types. The list and the elements are two places that must agree, and every editing command
  must keep them agreeing.

### B. Each element names its task or tasks

Each row gets an `id`. An element that belongs to tasks carries `data-game-task` with the ids of
those tasks, separated by spaces, as classes are. An element with no `data-game-task` always shows.
The rows hold only values.

```html
<div class="bloom-page" data-game-script="chooseOneOption.js"
     data-game-tasks='[
       {"id": "help", "values": {"rightOption": "help-drinks"}},
       {"id": "wind", "values": {"rightOption": "wind-true"}},
       {"id": "unwell", "values": {"rightOption": "unwell-toilet"}}]'>
  <div class="bloom-canvas-element" data-game-task="help">...picture...</div>
  <div class="bloom-canvas-element" data-game-task="help">...How does Elephant help...</div>
  <div class="bloom-canvas-element" data-game-task="help" data-game-role="option"
       data-game-element-id="help-drinks">...He drinks all the water....</div>
  <div class="bloom-canvas-element" data-game-task="wind">...picture...</div>
```

On 13b, the question text carries `data-game-task="t1 t3 t5"`. `data-game-element-id` stays only on
elements that a value names (the right option); it no longer decides what shows.

- **An author adds a task** by adding a row (a "New task" button in the Game tool, which gives the
  row an id), choosing it, and adding elements while it is chosen: each new element gets that task,
  as each element added on the Correct tab gets `drag-item-correct`. To put an existing element in
  more tasks, a command on the element's menu ("Show in tasks: 1, 3, 5").
- **A translator sees** the tasks one at a time by choosing each, as they already choose the
  Correct and Wrong tabs to translate those. The same need for a task chooser as in A.
- **Shuffling:** no effect. The element names the row's id, not its place.
- **Shared by some tasks:** a list of ids on the element, as above. CSS can test one id in the list
  (`[data-game-task~="t3"]`).
- **Copying the page into another book:** copies as any page does. Duplicate keeps the task once
  `data-game-task` is added to the attributes it copies, so a duplicated option lands in the same
  task, which is what the author wants. Deleting an element needs nothing else changed.
- **Bloom must build:** row ids; the task chooser; tagging new elements with the chosen task; a menu
  command to change an element's tasks; `data-game-task` in Duplicate's list; hiding by
  `data-game-task` in play (§2.3's `display: none`) and in the editor (a class on the page's wrapper,
  as for the tabs). The script still receives `elementsOfTask` (§3.1), worked out by Bloom from the
  tags.

A variant names the task by its place (`data-game-task="2"`) and needs no ids. It breaks when the
author reorders or deletes a row, because every element after it then names the wrong task, so
Bloom would have to rewrite the elements. Ids avoid that.

### C. A container per task

Each task's elements sit inside one box that belongs to the task; the box shows only while its task
plays.

```html
<div class="bloom-canvas">
  <div class="bloom-canvas-element bloom-game-task-box" data-game-task="help">
     <div class="bloom-canvas-element">...picture...</div>
     <div class="bloom-canvas-element">...How does Elephant help...</div>
     ...the four options...
  </div>
  <div class="bloom-canvas-element bloom-game-task-box" data-game-task="wind">...</div>
</div>
```

- **An author adds a task** by adding a box and putting elements in it. Moving an element from one
  task to another is moving it between boxes.
- **A translator sees** the boxes stacked at the same place, so still needs a chooser, or the boxes
  laid side by side in the editor (which changes the layout the author sees).
- **Shuffling:** no effect.
- **Shared by some tasks:** not possible. An element is in one box. 13b's question text becomes
  three copies, one per box, and each is translated separately; or it goes outside the boxes and
  then also shows on tasks 2 and 4.
- **Copying the page into another book:** copies as any page does.
- **Bloom must build:** canvas elements inside canvas elements, which Bloom does not have: selection,
  dragging into and out of a box, positions relative to the box, the order of elements in front and
  behind across boxes (`CanvasElementZOrder.ts` works on one flat list), and comic bubbles. Then the
  chooser as in A and B. This is the most to build for the least gain over B.

### D. One page per task

Each task is its own game page, with one row or none, and the pages add to one score
(`addScoreTo`, decided for a quiz of several kinds of question). Cat and Dog's page 16c becomes
three pages, 16c1 to 16c3; 13b becomes five pages.

```html
<div class="bloom-page" data-game-script="chooseOneOption.js"
     data-game-settings='{"addScoreTo": "cat-and-dog-hats", "allowTriesPerTask": 3}'
     data-game-tasks='[{"values": {"rightOption": "help-drinks"}}]'>
  <div class="bloom-canvas-element">...picture...</div>
  <div class="bloom-canvas-element">...How does Elephant help...</div>
  <div class="bloom-canvas-element" data-game-role="option"
       data-game-element-id="help-drinks">...He drinks all the water....</div>
</div>
```

Shared elements are either copied onto each page, or kept once:

- *Copied:* 13b's question text is on pages 1, 3 and 5, and translated three times; the Correct and
  Wrong tabs are on all five pages, and translated five times. A change to one copy does not reach
  the others.
- *Kept once with `data-book`:* the question text on each page carries
  `data-book="vowel-sign-question"`, and Bloom keeps the copies the same, as it does for the title.
  The translator translates it once. Whether that works on a game page is to check (section 1).
- *Kept once on a page of shared data (§2.5):* the script would place the shared element itself,
  so the author would no longer lay it out on each page. This does not fit elements whose place on
  the page the author chooses.

- **An author adds a task** by adding a page: Duplicate Page on a task page, then change its
  contents. This is already in Bloom and needs no new idea.
- **A translator sees** every task, because every task is a page with its own thumbnail. Nothing is
  hidden on any page. This is the one way in which nothing new is needed for the translator.
- **Shuffling:** lost. `shuffleTasks` shuffles the rows of one page. Cat and Dog's original draws
  its three questions in a random order (`cat-and-dog-hats.md` §6.6). Keeping that needs a new
  setting by which bloom-player visits the pages of one score in a random order.
- **Shared by some tasks:** copies, or `data-book`, as above.
- **Copying into another book:** the author copies several pages and must keep them together and
  in order; with `data-book`, the key may clash with a key that the other book already uses.
- **Bloom must build:** possibly nothing for the editor. For play: Play again and a page of a score
  starting the whole score again (decided: "Pages that add to one score start again together");
  shuffling pages of a score, if wanted; a page count that does not grow too long for a reader to
  page through (13b's five vowels become 25 pages).

### E. Tasks as layers of the page, as the Start, Correct and Wrong tabs are

The page has layers that Bloom already knows how to show one at a time. Tasks become more of them.
In the HTML this is B: each element carries its task, and the page's wrapper carries the task being
shown. It differs from B only in where the editor puts the control: the tab bar above the page
would read **Task 1, Task 2, Task 3, Correct, Wrong, Play** (Start becoming the first task),
instead of a separate chooser in the Game tool.

- Everything that B says holds, because the HTML is the same.
- **It also gives a place for something B alone leaves open:** feedback for one task. An element
  that carries `drag-item-correct` and `data-game-task="wind"` shows on the Correct screen of the
  wind task only. Bloom's present CSS already hides it outside Correct, and B's hiding hides it
  outside its task. No new attribute is needed.
- **The cost:** a tab bar of variable length. A page of twelve tasks has fifteen tabs, which the
  bar above the page, already narrow, cannot hold; it would need a drop-down for the tasks.

### F. Tasks as data, with the script laying them out

No element belongs to a task. The tasks' text and pictures are things on a page of shared data
(§2.5), one thing per question, each row names its thing by value, and the script copies the
thing's elements into places on the game page. This is what the design already offers for data
that several pages share, and what the Kreung lessons need (15 books, one game, different words).

```html
<!-- a page of data -->
<div class="bloom-canvas-element" data-game-kind="question" data-game-value="1">...picture...</div>
<div class="bloom-canvas-element" data-game-kind="question" data-game-value="1">...How does Elephant help...</div>
<!-- the game page -->
<div class="bloom-page" data-game-script="chooseOneOption.js"
     data-game-tasks='[{"values": {"question": 1}}, {"values": {"question": 2}}, ...]'>
  <div class="bloom-canvas-element" data-game-role="question-place"></div>
```

- **An author adds a task** by adding a block of things to the data page, and a row.
- **A translator sees** the data page as an ordinary page, every question on it at once.
- **Shuffling:** no effect.
- **Shared by some tasks:** the element stays on the game page and the script shows it when the
  task's thing says so, which needs a value for it.
- **Copying into another book:** the data page must come too.
- **Bloom must build:** the hidden data page (§2.5, open), and nothing in the editor. But the author
  no longer lays out a task: the script decides where the picture and options go. That suits
  games whose tasks all have the same shape (flash cards, the Kreung word lists) and loses what
  Cat and Dog's and FUDIPES's authors did, which is lay out each question by hand.

## 4. Side by side

| | A. Row lists | B. Element names its tasks | C. Box per task | D. Page per task | E. Tasks as tabs | F. Tasks as data |
|---|---|---|---|---|---|---|
| Where the link is written | the row | the element | the box | the page | the element | the row's value |
| Matches Bloom today | no | yes, as `drag-item-correct` | no | yes, ordinary pages | yes, the tab bar | partly, §2.5 is designed only |
| Author adds a task | row, then list ids | "New task", then add elements | box, then fill | Duplicate Page | new tab, then add elements | data block, then row |
| Translator sees later tasks | needs a chooser | needs a chooser | needs a chooser | yes, as pages | yes, as tabs | yes, on the data page |
| Shuffling | kept | kept | kept | needs a new setting | kept | kept |
| Shared by some tasks | list in several rows | list on the element | copies | copies or `data-book` | list on the element | needs a value |
| Duplicate and delete | lists go stale | follow, once Duplicate copies the attribute | follow | as any page | follow | n/a |
| Copy to another book | as any page | as any page | as any page | several pages together | as any page | the data page too |
| Bloom must build | chooser, list upkeep | chooser, tagging, a menu command | nested canvas elements | page shuffling, if wanted | tabs for tasks | hidden data page |

## 5. Recommendation

**B, an attribute on each element naming its tasks, shown in the editor the way Bloom shows the
Correct and Wrong tabs.** It is the pattern Bloom already uses for those tabs, so the marking, the
hiding and the tagging of new elements reuse code and habits that exist, and an element's tasks
travel with it through Duplicate, delete and copying, with no list on the row to fall out of date.
Whether the control that chooses a task is a chooser in the Game tool or more tabs in the bar above
the page (E) is a question of the editor only, and the mockups put the two side by side.

What would change it:

- **If translators testing the mockup do not find the later tasks** even with a chooser, then D
  (one page per task) is the safer way, because pages are what translators already go through one
  by one. D would then need shuffling of the pages of a score, and `data-book` checked for shared
  text on game pages.
- **If most games turn out to have tasks of one shape**, as the Kreung lessons do, then F serves
  them without any per-task elements, and B is needed only for hand-laid-out quizzes. Both can live
  together: B for elements laid out by the author, F for data.
- **If a script must know the list of a task's elements before Bloom shows them** (to lay them out
  in an order the author chose), A's ordered list says that and B's tags do not. The design today
  does not rely on that order either: `elementsOfTask` (§3.1) is a record by id, not a list.
- C is not worth building in any case found: it costs nested canvas elements and loses elements
  shared by some tasks.
