# No looks in `style` attributes

> How text looks belongs to a named style, with its rules in `userModifiedStyles`. It never goes in a `style` attribute.

So do not write this:

```html
<div class="bloom-editable normal-style" lang="en" style="font-size: 14pt; text-align: center">
```

Write a rule for the style instead (see [fonts-and-styles](../skills/fonts-and-styles/SKILL.md)):

```css
.Question-style { font-size: 14pt !important; text-align: center !important; }
```

```html
<div class="bloom-editable Question-style" lang="en">
```

The reason: the user cannot change a look that is on the element. Bloom's Format dialog changes the style, and the
`style` attribute wins over it. And the look is on one box in one language, so the next page and the translation do not
have it.

## What a `style` attribute is for

Position and size, which are different for every element:

| Where | What |
| --- | --- |
| Panes and dividers | `bottom`, `right`, `height`, `width` in percent. See [page-layout](../skills/page-layout/SKILL.md) |
| Elements on a canvas | `left`, `top`, `width`, `height` in pixels. See [pictures](../skills/pictures/SKILL.md) |
| A cropped `<img>` | `left`, `top`, `width` |
| A page | CSS variables, such as `--page-background-color` |

Bloom also writes some by itself: `min-height` on a text box, `font-size` in pixels on a translation group (a
measurement, which Bloom makes again when it opens the page), and `color` on text over a picture. Leave what is there,
and do not add more.

## In the text

When a user colors a few words, Bloom writes `<span style="color: #rrggbb">`. Keep these. For bold and italic it uses
`<strong>` and `<em>`. Do not use a `<span>` with a style to give a whole paragraph a look.

## Activity pages

Pages with the class `bloom-interactive-page` have their own markup, with more styles on elements. The validator does
not apply this rule to them.

## See also

[fonts-and-styles](../skills/fonts-and-styles/SKILL.md), [validation.md](validation.md).
