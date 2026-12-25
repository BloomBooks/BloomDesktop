// The page on which a speaker of the language answers: numbered, to be ticked on the screen or on paper.

import { escapeHtml } from "../../tools/lib/command.mjs";

/** The words on the page, which can be translated in the JSON before the page is made. */
export const kLabels = {
    title: "Words worth a look",
    intro: "I do not know this language, so these are not corrections. Each one is written differently from something very similar in your books. Many will be right as they are. Nothing in your books has been changed.",
    howTo: "Tick what is true, or tell me by number, such as “1 change, 2 right as it is”.",
    first: "Look at these first",
    lessSure: "Less sure",
    word: "Word",
    where: "Where it is",
    compare: "Compare with",
    why: "Why I noticed it",
    answer: "Your answer",
    right: "right as it is",
    wrong: "should be:",
    choices: "One word, two spellings?",
    choicesIntro:
        "Each of these is written in two ways, both of them often. If it is one word, which spelling do you want everywhere?",
    eitherIsRight: "both are right: different words",
    endings: "One more question",
    endingsIntro:
        "I took these for endings, and left out words that differ only in them. Is that right?",
    pictureDescription: "picture description",
    copy: "Copy my answers",
    copied: "Copied. Now paste them in the chat.",
};

/** Makes the page from the result of find-suspects.mjs. */
export function makePage({ lang, labels: given, suspects, choices, endings }) {
    const label = Object.fromEntries(
        Object.entries({ ...kLabels, ...given }).map(([k, v]) => [
            k,
            escapeHtml(v),
        ]),
    );
    const e = escapeHtml;
    const inLanguage = `lang="${e(lang)}"`;
    const text = (s) => e(s).replaceAll("\n", "<br>");
    const place = (u) =>
        e(`${u.book}, ${u.page}`).replace(
            "picture description",
            label.pictureDescription,
        );
    const sentence = (u) =>
        `<p><span ${inLanguage}>${text(u.before)}<b>${text(u.word)}</b>${text(u.after)}</span><br><i>${place(u)}</i></p>`;
    const tick = (id, words, extra = "") =>
        `<label><input type="checkbox" data-for="${id}" data-says="${words}"> ${words}${extra}</label>`;
    const write = (id) => `<input type="text" data-for="${id}" ${inLanguage}>`;

    const row = (
        s,
    ) => `<tr><td>${s.id}</td><td class="word" ${inLanguage}>${e(s.word)}</td>
<td>${s.here.map(sentence).join("")}</td><td>${s.there.map(sentence).join("")}</td><td class="why">${e(s.why)}</td>
<td class="answer">${tick(s.id, label.right)}${tick(s.id, label.wrong, write(s.id))}</td></tr>`;
    const heads = [
        "",
        label.word,
        label.where,
        label.compare,
        label.why,
        label.answer,
    ];
    const section = (title, list) =>
        list.length
            ? `<h2>${title}</h2><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>
${list.map(row).join("\n")}</tbody></table>`
            : "";

    const places = (side) =>
        Object.entries(side.places)
            .map(
                ([book, pages]) =>
                    `${book}: ${pages.slice(0, 8).join(", ")}${pages.length > 8 ? ", …" : ""}`,
            )
            .map((p) => `<i>${e(p)}</i>`)
            .join("<br>");
    const side = (s) =>
        `<td><b ${inLanguage}>${e(s.forms.join(", "))}</b> (${s.times}×)${sentence(s.example)}${places(s)}</td>`;
    const choiceRow = (c) =>
        `<tr><td>${c.id}</td>${side(c.one)}${side(c.other)}<td class="answer">${[c.one, c.other].map((s) => tick(c.id, e(s.forms[0]))).join("")}${tick(c.id, label.eitherIsRight)}</td></tr>`;
    const choicePart = choices.length
        ? `<h2>${label.choices}</h2><p>${label.choicesIntro}</p><table><tbody>${choices.map(choiceRow).join("\n")}</tbody></table>`
        : "";
    const ending = (x) =>
        `<li>${e(x.change)}: <span ${inLanguage}>${e(x.examples.join("; "))}</span></li>`;
    const endingPart = endings.length
        ? `<h2>${label.endings}</h2><p>${label.endingsIntro}</p><ul>${endings.map(ending).join("")}</ul>`
        : "";

    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>${label.title}</title><style>
body { font: 16px/1.4 Andika, "Segoe UI", sans-serif; margin: 2em; color: #111; }
table { border-collapse: collapse; width: 100%; margin-bottom: 2em; }
th, td { border: 1px solid #999; padding: 6px 8px; vertical-align: top; text-align: left; }
th { background: #eee; }
p { margin: 0 0 .5em; }
i { color: #444; font-size: .85em; }
.word, td b { color: #a30000; font-weight: bold; }
.why { font-size: .9em; }
.answer { width: 11em; }
.answer label { display: block; margin-bottom: .4em; }
.answer input[type=text] { width: 9em; font: inherit; border: 0; border-bottom: 1px solid #555; }
button { font: inherit; padding: .5em 1em; }
tr { break-inside: avoid; }
@page { size: landscape; margin: 1cm; }
@media print { body { margin: 0; font-size: 11px; } button, output { display: none; } }
</style></head><body>
<h1>${label.title}</h1><p>${label.intro}</p><p>${label.howTo}</p>
${section(
    label.first,
    suspects.filter((s) => s.group === "first"),
)}
${section(
    label.lessSure,
    suspects.filter((s) => s.group !== "first"),
)}
${choicePart}
${endingPart}
<p hidden><button>${label.copy}</button> <output></output></p>
<script>
// Where no script runs, as in the panel inside Bloom, the button could do nothing, so it stays away.
document.querySelector("button").parentElement.hidden = false;
document.querySelector("button").onclick = () => {
    const answers = new Map();
    for (const input of document.querySelectorAll("[data-for]")) {
        const says = input.type === "checkbox" ? input.checked && input.dataset.says : input.value.trim();
        if (says) answers.set(input.dataset.for, [...(answers.get(input.dataset.for) ?? []), says]);
    }
    const box = document.createElement("textarea");
    box.value = [...answers].map(([id, says]) => id + ": " + says.join(" ")).join("\\n");
    document.body.append(box);
    box.select();
    document.execCommand("copy"); // Works in a page that was opened from a file, where the newer way may not.
    box.remove();
    document.querySelector("output").textContent = ${JSON.stringify({ ...kLabels, ...given }.copied).replace(/</g, "\\u003c")};
};
</script></body></html>
`;
}
