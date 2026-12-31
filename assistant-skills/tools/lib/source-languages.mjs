// The languages from which others translate books: those of a country or a region, which people learn at school or trade in. A
// game in one of these should not depend on what is true only of that language.

const kLanguages = new Set(
    "en es fr pt ar id ms hi ur bn ne ta si my th lo km vi zh ja ko ru uk uz kk ky tg fa ps ku tr sw am om so ha yo ig ff wo ln kg rn rw mg ny sn zu af de nl it pl ro ht qu ay gn tpi bi pis hif fil tl ceb".split(
        " ",
    ),
);

/** Whether others are likely to translate from the language with this tag, such as "en" or "es-SV". */
export const isTranslatedFrom = (tag) =>
    kLanguages.has((tag ?? "").toLowerCase().split("-")[0]);
