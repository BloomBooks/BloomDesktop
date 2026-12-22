// A sum written in columns, to finish by dragging number tiles into its empty places.
//
// The page shows the first sum of its tasks. Each place of the sum has data-game-role
// "<row>-<place>": the row is first, second or sum, and the place is 1000, 100, 10 or 1. A place that
// is a text box shows a digit; a place that is a target is one to fill. The number tiles have the role
// "tile". A sum that carries can also have targets "carry-<place>" and small tiles "carry-tile".
//
// Each task gives the two numbers to add and the digits on the tiles, and this script writes them on
// the page. Bloom does the dragging. The script works out the right digits, so to change a sum, change
// only the task.

const places = [1000, 100, 10, 1];
const digitOf = (number, place) => Math.floor(number / place) % 10;

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {
            first: "number",
            second: "number",
            tiles: "numbers",
        },
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}

// Writes a digit in a text box, in every language, in place of the digit that the author typed there.
// A comma beside it stays.
function writeDigit(box, digit) {
    const editables = Array.from(box.querySelectorAll(".bloom-editable"));
    const model = editables
        .map((e) => e.textContent.trim())
        .find((text) => /\d/.test(text));
    editables.forEach((e) => {
        const paragraph = e.querySelector("p") || e;
        paragraph.textContent = (model || "0").replace(/\d/, String(digit));
    });
}

function shuffle(list) {
    const result = list.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

export function startGame(page, host, task) {
    const byRole = (role) =>
        page.querySelector('[data-game-role="' + role + '"]');
    const allByRole = (role) =>
        Array.from(page.querySelectorAll('[data-game-role="' + role + '"]'));
    const numbers = {
        first: task.first,
        second: task.second,
        sum: task.first + task.second,
    };
    // What the player must fill: each target, with the digit that belongs there.
    const wanted = [];

    Object.keys(numbers).forEach((row) =>
        places.forEach((place) => {
            const spot = byRole(row + "-" + place);
            if (!spot) {
                return;
            }
            const digit = digitOf(numbers[row], place);
            if (spot.hasAttribute("data-target-of")) {
                wanted.push({ target: spot, digit });
            } else {
                writeDigit(spot, digit);
            }
        }),
    );

    // The places that get a carried 1. A place that gets none in this sum goes, with one small tile.
    const carryTiles = allByRole("carry-tile");
    places.forEach((place) => {
        const target = byRole("carry-" + place);
        if (!target) {
            return;
        }
        if ((task.first % place) + (task.second % place) >= place) {
            wanted.push({ target, digit: 1 });
        } else {
            target.style.display = "none";
            carryTiles.pop().style.display = "none";
        }
    });

    // One tile for each digit of the task, in a new order each time. The page may hold more tiles than
    // the task needs, or fewer: then copies go on in the same row, and under it when the page ends.
    const tiles = allByRole("tile");
    const step =
        tiles.length > 1 ? tiles[1].offsetLeft - tiles[0].offsetLeft : 0;
    while (tiles.length < task.tiles.length) {
        const last = tiles[tiles.length - 1];
        const copy = last.cloneNode(true);
        copy.setAttribute("data-draggable-id", "tile-" + (tiles.length + 1));
        const next = last.offsetLeft + step;
        if (next + last.offsetWidth < page.offsetWidth - 20) {
            copy.style.left = next + "px";
        } else {
            copy.style.left = tiles[0].offsetLeft + "px";
            copy.style.top = last.offsetTop + last.offsetHeight + 8 + "px";
        }
        last.parentElement.appendChild(copy);
        tiles.push(copy);
    }
    tiles
        .splice(task.tiles.length)
        .forEach((extra) => (extra.style.display = "none"));
    shuffle(task.tiles).forEach((digit, i) => writeDigit(tiles[i], digit));
    host.prepareDraggables();

    const pieceOn = (target) => host.findPiecesOn(target)[0];
    return {
        // Check means something once a tile is in the sum.
        pieceWasDropped: () => {
            host.enableCheckButton(wanted.some((w) => !!pieceOn(w.target)));
        },
        isPlayersAnswerRight: () =>
            wanted.every((w) => {
                const piece = pieceOn(w.target);
                return !!piece && host.readTextOf(piece) === String(w.digit);
            }),
        // Giving this function is what lets Try Again leave the tiles where they are.
        removeWhatCheckShowed: () => {},
    };
}
