---
name: games-drag
description: "Make or change a game in a Bloom book in which the reader drags pictures, words, letters or sounds to a place, sorts or counts things, or puts the words of a sentence in order."
---

# Games with things to drag

Read [`games`](../games/SKILL.md) first, if you have not already.

| Page to add | `data-activity` |
| --- | --- |
| Match Word with Image, Drag Images to Targets, Words or Shadows, Drag Sound to Word, Drag Sounds to Words, Custom Game | `drag-image-to-target` |
| Order Words | `drag-sort-sentence`. Write the words of the sentence in the `.drag-item-order-sentence`, in the right order. Bloom mixes them |

## Things to drag

- **A thing to drag** is a `.bloom-canvas-element` with a `data-draggable-id`, a short word for the kind of piece. Its place is where it starts.
- **Its target** is `<div data-target-of="<that id>" tabindex="0" style="left: 40px; top: 300px; width: 120px; height: 50px"></div>` in
  the same `.bloom-canvas`. Each ordinary target needs a piece with its id.
- **A thing without a target** is a wrong answer. So "drag the right one of three pictures here" is three things and one target.
- **Interchangeable pieces** share an id. To let a child put two apples in either of two spots, give both pictures
  `data-draggable-id="apple"` and both spots `data-target-of="apple"`. Spare pieces can stay unused. Try the page twice, swapping the apples.
- **The template's targets have an empty `data-target-of`. Join each one to a thing yourself, and take the class
  `draggables-need-shuffling` off the page**, or Bloom joins them at random when the person opens the Game Tool there. Join them in
  another order than the things stand in, so that the places do not give the answer away. Empty the inside of the targets: Bloom fills it.
- **To add one**, copy a thing and its target, put the copies after the others, and give them another place and the next `level`. Use a new id for
  another answer. To take one out, take both.
- **A sound to drag**: `data-sound="dog.mp3"` on the thing, with the file in `audio/`.
- A picture with a white background makes a black box as a shadow, so "Drag Images to Shadows" needs pictures with a transparent
  one. "Drag Images to Targets" needs a main picture on the canvas to put the targets on.
- **On the page** can stand `data-show-targets-during-play="false"` (no dashed boxes) and `data-show-answers-in-targets="true"` (a pale
  copy of the answer in each target).

## Counting and sorting

- **A place that holds several pieces**: `data-target-holds="3"` on the target, or `any`.
- **"Put three beans in the bowl"**: `data-target-of="bean" data-target-holds="any" data-target-count="3"`, and more than three pieces with the id `bean`. The count
  may be 0.
- **Only some kinds may land there**: `data-target-accepts` with their ids, and spaces between.
- **A tool that the reader moves freely**, such as a ruler: a thing with `data-drop-anywhere`. It needs no target.
