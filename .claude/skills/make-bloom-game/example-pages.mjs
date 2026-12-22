// An example of a list for buildPages.mjs: a Spanish book whose collection also has English.
// The places are for Device16x9Landscape, 672 x 378.

// The result of every page: a face and two lines of words at the lower left, where only pieces stood that
// are hidden while a result shows. Say nothing that depends on whether a try is left.
const results = {
    correct: {
        picture: { image: "cara feliz.gif", box: [24, 270, 108, 94] },
        words: {
            text: {
                es: "Correcto\nFelicitaciones.",
                en: "Correct\nWell done.",
            },
            boldFirst: true,
            style: "GameTextSmallCenter-style",
            box: [140, 276, 330, 92],
        },
    },
    wrong: {
        picture: { image: "cara triste.png", box: [24, 270, 108, 94] },
        words: {
            text: { es: "Incorrecto", en: "Not correct" },
            boldFirst: true,
            style: "GameTextSmallCenter-style",
            box: [140, 276, 330, 92],
        },
    },
};
// Five places in a row, drawn as rectangles because the pieces on one target touch each other.
const fivePlaces = [0, 1, 2, 3, 4].map((i) => ({
    box: [270 + i * 68, 104, 68, 54],
}));

export default {
    collectionFile: "<collection folder>\\<collection name>.bloomCollection",
    bookId: "<bookInstanceId>",
    insertAfterPageId: "<page id>",
    media: "<folder with pictures, audio/ and video/>",
    language: "es",
    defaults: {
        theme: "game-theme-white-and-orange-on-blue",
        sounds: ["none", "none"],
        settings: {
            allowTriesPerTask: 2,
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
            shuffleOptions: true,
            addScoreTo: "letras",
        },
        ...results,
    },
    pages: [
        {
            name: "one place, two words",
            template: "Match Word with Image (landscape)",
            title: {
                es: "¿Es la letra mayúscula o minúscula?",
                en: "Capital or lower case?",
            },
            titleRecording: { file: "pregunta-1.mp3", seconds: 2.3 },
            pictures: [{ image: "letra j.png", box: [262, 44, 148, 150] }],
            pieces: [
                {
                    text: { es: "Mayúscula", en: "Capital" },
                    id: "capital",
                    box: [108, 268, 220, 54],
                },
                {
                    text: { es: "Minúscula", en: "Lower case" },
                    id: "lower",
                    box: [344, 268, 220, 54],
                },
            ],
            targets: [{ id: "lower", box: [226, 202, 220, 54] }],
        },
        {
            name: "two places for each kind",
            template: "Drag Images to Targets (landscape)",
            title: { es: "Une las letras", en: "Match the letters" },
            pictures: [28, 193, 358, 523].map((x, i) => ({
                image: i % 2 ? "mano minuscula.jpg" : "mano mayuscula.jpg",
                box: [x + 6, 48, 108, 108],
            })),
            pieces: ["T", "s", "N", "r"].map((letter, i) => ({
                text: { es: letter, en: letter },
                id: i % 2 ? "lower" : "capital",
                box: [28 + i * 165, 256, 120, 54],
            })),
            targets: [28, 193, 358, 523].map((x, i) => ({
                id: i % 2 ? "lower" : "capital",
                box: [x, 186, 120, 54],
            })),
        },
        {
            name: "five of ten",
            template: "Drag Images to Targets (landscape)",
            title: {
                es: "Selecciona las letras mayúsculas",
                en: "Choose the capitals",
            },
            rectangles: fivePlaces,
            pictures: [
                { image: "mano mayuscula.jpg", box: [40, 48, 160, 160] },
            ],
            pieces: [..."ADEBHadebh"].map((letter, i) => ({
                text: { es: letter, en: letter },
                id: i < 5 ? "capital" : "lower",
                box: [40 + (i % 5) * 84, 224 + Math.floor(i / 5) * 62, 68, 54],
            })),
            targets: [
                { id: "capital", box: [270, 104, 340, 54], holds: 5, count: 5 },
            ],
            attributes: { "data-show-targets-during-play": "false" },
        },
        {
            name: "choose one",
            template: "Multiple Choice with Text (landscape)",
            title: { es: "¿Cuál es una vocal?", en: "Which is a vowel?" },
            choices: ["p", "a", "t"].map((letter, i) => ({
                text: { es: letter, en: letter },
                right: letter === "a",
                box: [70, 60 + i * 60, 150, 48],
            })),
        },
        {
            name: "put in order",
            template: "Order Words (landscape)",
            title: {
                es: "Ordena las sílabas",
                en: "Put the syllables in order",
            },
            pictures: [
                { image: "mano mayuscula.jpg", box: [40, 44, 178, 178] },
            ],
            videos: [{ video: "mayuscula.mp4", box: [240, 44, 316, 178] }],
            sentence: {
                text: { es: "Ma yús cu la", en: "Ma yús cu la" },
                box: [40, 236, 440, 58],
            },
            settings: {
                allowTriesPerTask: 3,
                offerShowAnswer: false,
                addScoreTo: "letras",
            },
            correct: {
                picture: { image: "cara feliz.gif", box: [40, 304, 78, 66] },
                words: { ...results.correct.words, box: [128, 302, 350, 70] },
            },
            wrong: {
                picture: { image: "cara triste.png", box: [40, 304, 78, 66] },
                words: { ...results.wrong.words, box: [128, 302, 350, 70] },
            },
        },
    ],
};
