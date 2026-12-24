# Adding pages and content

For comprehension questions, a glossary, a note to teachers, a translation, or any other page that was not there. The markup of a new page, and
what must be changed in a copied one, is in `format/adding-a-page.md`. This page is about doing it well.

## Know the story, and say how well you know it

You cannot write good questions about a story that you half understand, and the person may not notice, because they trust you.

1. **Look for a translation in the book.** Books often hold the text in a second language that does not show. Count the words by `lang` before you
   say that you cannot read it. The source of a translated book is also often on bloomlibrary.org, under another title.
2. **Look at every picture.** They tell much of the story, and what they show may differ from the text.
3. **Then say what you have.** "The book has the French text beside the Soninke, so I am sure of the story." Or: "I know little Soninke. From the pictures and
   some words I think that the hyena is tricked over a melon. Is that right?" Ask for a summary of two sentences before you write, if you are not sure. A wrong
   question in a printed school book costs far more than one asked here.
4. **Base each question on a page**, and give the person the list with page numbers and the answers that you expect. They can check it in a minute.

For questions, think of the readers: age, how long the book is, how much language they have. Three to six short ones are enough for a small book. Mix what
happened, why, and what the reader thinks. Use the names as the book spells them.

## Which kind of page

- **Plain questions to read or talk about**: a page of text. It works in print and on a phone. This is what "a page with questions" normally means.
- **A quiz that children tap**: Bloom has a "Comprehension Quiz" page among its games. It works only on screens and has its own rules, so the person adds the page in
  the Edit tab ("Add Page"), and fills it with your questions. Do not build one by hand.

**Copy the layout of a page in this book** that is nearest to what you need: one of text only, if there is one. It then has the size, the styles and the margins
of the rest. If the book has none, use the "Just Text" page in `format/adding-a-page.md`. Put questions after the last page of the
story and before the back matter. A heading should use the look that the book gives its headings.

Watch the number of pages if the book is printed as a booklet: it is folded from sheets of four pages, so one more page can add blank ones. Mention it.

## A language that the book does not show

This is what most often goes wrong: the French text is in the file and nobody sees it. A page shows only the book's own languages. Choose the way by
what the person has set up; `format/adding-a-page.md` has the details.

| Situation | Way |
| --- | --- |
| French already shows in this book | an ordinary text box with `lang="fr"` |
| French is the collection's second or third language | `data-default-languages="N1"` or `"N2"` on the group |
| French is neither | `data-default-languages="fr"` on the group |
| They want French through the whole book | the person turns it on with the language menu in the Edit tab |

Do not add the classes that make a box visible. Bloom takes them off again. Do not put French text into the box of the local language to make it show, either: it would
be listed, sorted and read aloud as that language.

**Publishing for phones can drop the page.** In the Publish tab the person ticks which languages go into the book. French that is on one page only may not be ticked,
and Bloom leaves out a page with nothing in the chosen languages. Tell the person to check that French is ticked. (From Bloom's source; we have not tried it.)

## Translating what is there

Add a box in the new language beside the others, in every group, and leave the rest alone. Say plainly how good your translation is in that language, and that
somebody who speaks it must read it before it is shared. Do the title in the data div as well. Work page by page with the picture in view: "it" and "they" often depend on it.
Text that you add has no recording, so a talking book is silent there.

## What goes wrong

- The copied page keeps something of the old one: its sound, its picture description, a hidden sentence in another language, or its place in the
  numbering. Look at every language in every box of the new page.
- An `id` is there twice. Then Bloom refuses the whole book. The validator finds this.
- The text does not fit. Look at a picture of the page, and split it into two pages rather than making the type smaller than the book's.

## Before you call it done

- The comparison shows one page added and no other change.
- **You have seen the text on the page in Bloom, or the person has.** A picture of the file made before Bloom has opened the book does not prove which language shows.
- The person, or somebody who knows the language, has read the text. You have said which parts you were unsure of.
