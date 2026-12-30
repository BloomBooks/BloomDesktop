// What an ActivePresenter slide with rules of its own does: in words, for an AI that writes a script for it, and as a plan when it is a
// game that we know: a word shows, the reader taps its picture in a row, and the thing appears in the scene.

const kEvents = {
    3: "tapped",
    16: "the slide opens",
    21: "chosen",
    23: "answered right",
    24: "answered wrong",
    26: "answered nothing",
    29: "something is dropped on it",
    30: "dropped",
    36: "picked up",
    49: "something is taken off it",
};
const kCompare = {
    1: "<",
    2: ">",
    3: "is",
    4: "is",
    5: "is not",
    6: "is not",
    7: "<=",
    8: ">=",
};
const kChange = {
    0: "add",
    1: "subtract",
    2: "multiply by",
    3: "divide by",
    4: "set to",
    5: "switch",
    6: "append",
};

/** The members of a list by what `keyOf` says of each: a Map. (Node 20 has no Map.groupBy.) */
export function groupBy(list, keyOf) {
    const groups = new Map();
    for (const one of list) {
        const key = keyOf(one);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(one);
    }
    return groups;
}

/** Whether an action shows (true) or hides (false) an object, or undefined: { id, isShown }. */
export function showsOrHides([op, args]) {
    if (![15, 16, 27, 29, 34, 36, 49, 50].includes(op)) return undefined;
    const effect = Array.isArray(args?.[2]) ? args[2][0] : undefined;
    const kind = Math.floor(effect / 100);
    if (kind === 2) return { id: args[0], isShown: true };
    if (kind === 4) return { id: args[0], isShown: false };
    return undefined;
}

/** One action in words. */
function tell(action, nameOf) {
    const [op, args, conditions] = action;
    const shown = showsOrHides(action);
    let text;
    if (shown)
        text = `${shown.isShown ? "show" : "hide"} "${nameOf(shown.id)}"`;
    else if (op === 26 || op === 35) text = `play res_${args?.[0]}`;
    else if (op === 33)
        text = `${kChange[args[0]] ?? args[0]} ${args[3] ? `variable ${args[2]}` : `"${args[2]}"`}: variable ${args[1]}`;
    else if (op === 5) text = `go to slide ${args}`;
    else if (op === 7) text = "next slide";
    else if (op === 8) text = "slide before";
    else if (op === 46) text = "start again";
    else if (op === 28) text = `change the look of "${nameOf(args[0])}"`;
    else if (op === 38) text = `show the pop-up ${args[0]}`;
    else if ([15, 16, 27, 29, 34, 36, 49, 50].includes(op))
        text = `move or light up "${nameOf(args?.[0])}"`;
    else if (op === 14)
        text = "run a script of the author (rlprez.js, f[" + args + "])";
    else text = `action ${op} ${JSON.stringify(args)?.slice(0, 60)}`;
    const when = (conditions ?? []).map(([isOr, kind, compare, data], i) => {
        const joint = i ? (isOr ? " or " : " and ") : "";
        return kind === 0
            ? `${joint}${data[1]} ${kCompare[compare] ?? compare} ${data[2] ? `variable ${data[0]}` : `"${data[0]}"`}`
            : `${joint}condition ${kind} ${compare} ${JSON.stringify(data)}`;
    });
    return when.length ? `${text}, if ${when.join("")}` : text;
}

/** Everything on a slide and what it does, as text. `all` is [{ o, role, box, words, shows }] and `fileOf` finds the file of a number. */
export function tellSlide(slide, all, fileOf) {
    const nameOf = (id) => all.find((x) => x.o.i === id)?.o.n ?? `#${id}`;
    const lines = [
        `${slide.name} (${slide.id}). Places are left, top, width, height on a slide of 1280 x 720.`,
    ];
    const events = (o) =>
        (o.e?.l ?? []).flatMap(([event, actions]) => {
            const told = actions
                .filter(([op]) => op !== 42)
                .map((a) => `        ${tell(a, nameOf)}`);
            return told.length
                ? [`    when ${kEvents[event] ?? `event ${event}`}:`, ...told]
                : [];
        });
    lines.push(...events(slide.slide));
    for (const { o, role, box, words, shows } of all) {
        const picture =
            o.k === 2
                ? o.s?.[0]?.im?.[0]
                : o.s?.[0]?.f?.[0] === 3
                  ? [o.s[0].f[1]].flat()[0]
                  : undefined;
        const file = picture && fileOf(picture);
        const what = [
            `- "${o.n}"`,
            role,
            words && `words "${words.words.replace(/\n/g, " / ")}"`,
            file && `picture ${file.split(/[\\/]/).pop()}`,
            `at ${box.map(Math.round).join(", ")}`,
            shows ? "" : "hidden at first",
        ];
        const own = events(o);
        if (role === "group" && !own.length) continue;
        lines.push(what.filter(Boolean).join(", "), ...own);
    }
    return lines.join("\n");
}

/** What a slide does without its literal values, and those values: { shape, values: [{ where, value }], places }. */
function takeOutValues(text) {
    const lines = text.split("\n").slice(1);
    // An object counts by its position, because a copy of a slide can give it another name.
    const objects = new Map();
    for (const line of lines) {
        const name = /^- "([^"]*)"/.exec(line)?.[1];
        if (name !== undefined && !objects.has(name))
            objects.set(name, objects.size);
    }
    const values = [];
    const places = [];
    let where = "the slide";
    const shape = lines.map((line) => {
        const name = /^- "([^"]*)"/.exec(line)?.[1];
        if (name !== undefined) where = `"${name}"`;
        return (
            line
                .replace(
                    / at (-?\d+), (-?\d+), (-?\d+), (-?\d+)/,
                    (_, ...at) => {
                        places.push({ where, at: at.slice(0, 4).map(Number) });
                        return "";
                    },
                )
                // Numbers of slides and of the author's scripts are other ones in every copy.
                .replace(/f\[\d+\]|go to slide \d+/g, "#")
                .replace(
                    /"([^"]*)"|\bvariable [^\s,:]+|\bres_[\w.]+/g,
                    (found, quoted) => {
                        if (
                            objects.has(quoted) &&
                            !/^ +(set to|add|append|subtract|multiply by|divide by) "/.test(
                                line,
                            )
                        )
                            return `object ${objects.get(quoted)}`;
                        values.push({
                            where,
                            value: found.replace(/^variable /, ""),
                        });
                        return "*";
                    },
                )
        );
    });
    return { shape: shape.join("\n"), values, places };
}

/**
 * Slides that play by the same rules, and what differs between them. `slides` is [{ name, rules }], with the text of tellSlide. Returns
 * [{ slides, differences: [{ where, values }], moved }], a group for each kind of slide, where `values` has one for each slide and `moved`
 * names the objects that do not stand in one place.
 */
export function findSameRules(slides) {
    const taken = slides.map((slide) => ({
        slide,
        ...takeOutValues(slide.rules),
    }));
    return [...groupBy(taken, (t) => t.shape).values()].map((group) => {
        const [first] = group;
        const differences = first.values
            .map(({ where }, i) => ({
                where,
                values: group.map((t) => t.values[i].value),
            }))
            .filter(({ values }) => new Set(values).size > 1);
        const seen = groupBy(differences, (d) => JSON.stringify(d.values));
        const moved = first.places
            .filter(({ at }, i) =>
                group.some((t) =>
                    t.places[i].at.some((n, j) => Math.abs(n - at[j]) > 8),
                ),
            )
            .map(({ where }) => where);
        return {
            slides: group.map((t) => t.slide),
            differences: [...seen.values()].map(([one]) => one),
            moved: [...new Set(moved)],
        };
    });
}

/** What differs between the slides of a group, as a table with tabs. */
export function tellDifferences({ slides, differences, moved }) {
    return [
        "These slides play by the same rules. Each line is one slide, and each column something that differs.",
        "Scripts of the author, f[...] in the rules, are not compared.",
        ...(moved.length ? [`Not in one place: ${moved.join(", ")}`] : []),
        "",
        ["slide", ...differences.map((d) => d.where)].join("\t"),
        ...slides.map((slide, i) =>
            [slide.name, ...differences.map((d) => d.values[i])].join("\t"),
        ),
    ].join("\n");
}

/**
 * Whether a slide is the game in which a word shows, and the reader taps its picture: { variable, words: [{ name, sound, sceneId }], play, choices,
 * right, wrong }, where `words` are in the order of play. The author made it with a variable that holds the word.
 */
export function findTapGame(all) {
    const taps = (x) =>
        (x.o.e?.l ?? [])
            .filter(([event]) => event === 3)
            .flatMap(([, list]) => list);
    const valueOf = (action, compare) => {
        const c = action[2]?.[0];
        return c?.[1] === 0 && c[2] === compare
            ? { value: c[3][0], variable: c[3][1] }
            : undefined;
    };
    const play = all.find(
        (x) =>
            new Set(
                taps(x)
                    .filter(
                        (a) => a[0] === 33 && a[1][0] === 4 && valueOf(a, 3),
                    )
                    .map((a) => a[1][2]),
            ).size > 1,
    );
    if (!play) return undefined;
    const sets = taps(play).filter(
        (a) => a[0] === 33 && a[1][0] === 4 && valueOf(a, 3),
    );
    const variable = sets[0][1][1];
    const order = sets
        .filter((a) => a[1][1] === variable)
        .sort(
            (a, b) => Number(valueOf(a, 3).value) - Number(valueOf(b, 3).value),
        );
    const isSound = ([op]) => op === 26 || op === 35;
    const boxes = all.filter(
        (x) =>
            x !== play &&
            taps(x).length &&
            taps(x).some((a) => valueOf(a, 3)?.variable === variable),
    );
    if (!boxes.length) return undefined;
    // Pictures that are never right stand among them.
    const { parent } = boxes[0];
    const choices = parent
        ? all.filter((x) => x.parent === parent && taps(x).length)
        : boxes;
    const words = order.map((a) => {
        const name = String(a[1][2]);
        const box = boxes.find((x) =>
            taps(x).some((b) => valueOf(b, 3)?.value === name),
        );
        const own = box
            ? taps(box).filter((b) => valueOf(b, 3)?.value === name)
            : [];
        const sounds = own.filter(isSound).map((b) => b[1][0]);
        return {
            name,
            box,
            sceneIds: own
                .map(showsOrHides)
                .filter((s) => s?.isShown)
                .map((s) => s.id),
            sounds,
        };
    });
    if (words.some((w) => !w.box)) return undefined;
    // The first sound of each is the same: it says "right".
    const common = words[0].sounds[0];
    const isCommon =
        words.length > 1 && words.every((w) => w.sounds[0] === common);
    const wrong = boxes
        .flatMap((x) => taps(x).filter((a) => isSound(a) && valueOf(a, 5)))
        .map((a) => a[1][0])[0];
    return {
        variable,
        play,
        choices,
        right: isCommon ? common : undefined,
        wrong,
        chime: taps(play).find(isSound)?.[1][0],
        words: words.map((w) => ({ ...w, sound: w.sounds[isCommon ? 1 : 0] })),
    };
}
