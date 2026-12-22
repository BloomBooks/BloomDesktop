"""Writes a readable account of one ActivePresenter widget: variables, JS functions, named
actions, feedback messages and every slide's objects and event handlers.
usage: py -I decode.py <json from tojson.py> <rlprez.js> <out.txt>
Opcode names come from reading player/rlplayer.js (enum Yt, Et, St)."""
import html
import json
import re
import sys

d = json.load(open(sys.argv[1], encoding="utf-8"))
src = open(sys.argv[2], encoding="utf-8-sig").read()
out = open(sys.argv[3], "w", encoding="utf-8")


def w(*a):
    print(*a, file=out)


# JS functions: the `f = [ function(e, prez) {...}, ... ];` block
m = re.search(r"\bf = \[\s*(.*?)\n\];", src, re.S)
funcs = []
if m:
    parts = re.split(r"\n?function\(e, prez\) \{\n", "\n" + m.group(1))
    funcs = [p.rstrip().rstrip(",").rstrip()[:-1].strip() for p in parts[1:]]

OBJS = {}


def collect(o):
    if isinstance(o, dict):
        if "i" in o and "n" in o and isinstance(o.get("i"), int):
            OBJS.setdefault(o["i"], o["n"])
        for v in o.values():
            collect(v)
    elif isinstance(o, list):
        for v in o:
            collect(v)


SLIDES = {s["i"]: s["at"] for s in d["slides"]}
FB = {f.get("fbi"): f for f in d.get("feedbacks", [])}

VAROP = {0: "+=", 1: "-=", 2: "*=", 3: "/=", 4: "=", 5: "toggle", 6: "append"}
CMP = {1: "<", 2: ">", 3: "==", 4: "==(ci)", 5: "!=", 6: "!=(ci)", 7: "<=", 8: ">=", 9: "between"}
OP = {1: "pause", 2: "resume", 3: "end", 5: "goToSlide", 6: "goToSlideIndex", 7: "nextSlides",
      8: "prevSlides", 9: "historyBack", 12: "mailto", 13: "openUrl", 14: "runJS",
      15: "effect", 16: "effect", 27: "effect", 29: "effect", 34: "effect", 36: "effect",
      49: "toggleEffect", 50: "toggleEffect", 19: "submit", 20: "clear", 26: "playAudio", 35: "playAudio",
      28: "setState", 51: "nextState", 52: "prevState", 33: "var", 38: "showFeedback",
      39: "hideFeedback", 40: "review", 41: "sequence", 42: "showAnswers", 43: "startTimer",
      44: "pauseTimer", 45: "stopTimer", 46: "restart", 37: "startTimelineWait", 30: "startTimeline",
      31: "pauseTimeline", 32: "resumeTimeline", 54: "callAdvanced", 47: "clickBack", 48: "clickFwd"}
EV = {3: "click", 16: "load", 30: "drop", 36: "dragstart", 23: "answeredCorrect", 24: "answeredIncorrect", 26: "answeredIncomplete"}


def objname(i):
    return OBJS.get(i, f"#{i}")


def cond(c):
    parts = []
    for k, cc in enumerate(c):
        newgroup, typ, op, data = cc[0], cc[1], cc[2], cc[3]
        sep = " OR " if (newgroup and k) else (" AND " if k else "")
        if typ == 0:
            val = data[0]
            rhs = f"${val}" if len(data) > 2 and data[2] else repr(val)
            parts.append(f"{sep}${data[1]} {CMP.get(op, op)} {rhs}")
        elif typ == 1:
            parts.append(f"{sep}state({objname(data[1])}) {CMP.get(op, op)} {data}")
        else:
            parts.append(f"{sep}cond{typ} {CMP.get(op, op)} {data}")
    return "".join(parts)


def act(a, ind):
    op, args = a[0], a[1] if len(a) > 1 else None
    c = f"  IF {cond(a[2])}" if len(a) > 2 and a[2] else ""
    pre = "  " * ind
    name = OP.get(op, f"op{op}")
    if op == 33:
        rhs = f"${args[2]}" if args[3] else repr(args[2])
        w(f"{pre}${args[1]} {VAROP.get(args[0], args[0])} {rhs}{c}")
    elif op == 41:
        w(f"{pre}sequence{c}:")
        for x in args:
            act(x, ind + 1)
    elif op == 14:
        w(f"{pre}runJS f[{args}]: {short_js(args)}{c}")
    elif op in (5,):
        w(f"{pre}goToSlide {SLIDES.get(args, args)}{c}")
    elif op == 38:
        fb = FB.get(args[0])
        w(f"{pre}showFeedback {fb['at'] if fb else args}{c}")
    elif op in (15, 16, 27, 29, 34, 36, 49, 50):
        kind = ""
        eff = args[2] if len(args) > 2 and isinstance(args[2], list) else None
        if eff:
            kind = {2: "SHOW", 4: "HIDE"}.get(eff[0] // 100, f"fx{eff[0]}")
        w(f"{pre}{kind} {objname(args[0])}{c}")
    elif op == 54:
        w(f"{pre}call {args}{c}")
    elif op in (26, 35):
        w(f"{pre}{name} {json.dumps(args)[:80]}{c}")
    else:
        w(f"{pre}{name} {json.dumps(args, ensure_ascii=False)[:120]}{c}")


def short_js(i):
    if not isinstance(i, int) or i >= len(funcs):
        return "?"
    body = funcs[i]
    lines = [l.strip() for l in body.splitlines() if l.strip() and not l.strip().startswith("//")]
    return " | ".join(lines)[:220]


def events(e, ind):
    if not e or not isinstance(e, dict) or "l" not in e:
        return
    for ev in e["l"]:
        w("  " * ind + f"ON {EV.get(ev[0], 'event' + str(ev[0]))}:")
        for a in ev[1]:
            act(a, ind + 1)


def text_of(o):
    try:
        t = o["s"][0]["t"][0]
    except Exception:
        return ""
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def image_of(o):
    try:
        return o["s"][0].get("im", [None])[0]
    except Exception:
        return None


KIND = {0: "shape", 2: "image", 10: "button", 21: "group"}


def obj(o, ind):
    t = text_of(o)
    if o.get("k") == 0 and not t and not (o.get("e") or {}).get("l") and not o.get("cc") and "dd" not in o:
        return
    if o.get("k") == 21 and o.get("cc") and all(c.get("k") == 0 and not text_of(c) and not (c.get("e") or {}).get("l") and not c.get("cc") for c in o["cc"]) and not (o.get("e") or {}).get("l"):
        w("  " * ind + f"- [decoration group] {o['n']}")
        return
    ev = o.get("e") or {}
    if "v" in ev:
        w("  " * ind + f"  (QUESTION: correct={[OBJS.get(x, x) if not isinstance(x,(dict,list)) else json.dumps(x,ensure_ascii=False) for x in ev["v"]]} attempts={ev.get('a')} m={ev.get('m')})")
    if o.get("k") == 21 and ("a" in ev or "m" in ev):
        w("  " * ind + f"  (QUESTION GROUP: maxAttempts={ev.get('a')} points={ev.get('m')} flags={ev.get('f')} s={ev.get('s')} type_t={o.get('t')})")
    if o.get("k") == 4:
        w("  " * ind + f"  (MEDIA mi={o.get('mi')})")
    im = image_of(o)
    drag = " DRAGGABLE" if "dd" in o and o.get("k") == 2 else (" DROPTARGET" if "dd" in o else "")
    w("  " * ind + f"- [{KIND.get(o.get('k'), o.get('k'))}] {o['n']} (#{o['i']})"
      + (f" text='{t[:150]}'" if t else "") + (f" img=res_{im}" if im else "") + drag)
    events(o.get("e"), ind + 2)
    for c in o.get("cc", []) or []:
        obj(c, ind + 1)


w("# VARIABLES")
for v in d["vars"]:
    w(f"  {v[0]} = {v[1]!r}")
w("\n# JS FUNCTIONS")
for i, f in enumerate(funcs):
    w(f"--- f[{i}]")
    w(f)
w("\n# NAMED ACTIONS")
for name, acts in d.get("adActions", []):
    w(f"## {name}")
    for a in acts:
        act(a, 1)
w("\n# FEEDBACK")
for f in d.get("feedbacks", []):
    OBJS.clear(); collect(f.get("cc", []))
    w(f"## {f['at']} ({f.get('fbi')})")
    for c in f.get("cc", []) or []:
        obj(c, 1)
w("\n# SLIDES")
for s in d["slides"]:
    OBJS.clear(); collect(s.get("cc", []))
    w(f"\n## SLIDE {s['at']} (#{s['i']}) bg={(s.get('b') or {}).get('f')}")
    if s.get("lp"):
        w(f"  (DRAWS {'RANDOM ' if s.get('rd') else ''}SLIDE FROM POOL {s['lp']})")
    events(s.get("e"), 1)
    for c in s.get("cc", []) or []:
        obj(c, 1)
for pool in (d.get("pools") or {}).values():
    for s in pool:
        OBJS.clear(); collect(s.get("cc", []))
        w(f"\n## POOL SLIDE {s['at']} (#{s['i']})")
        events(s.get("e"), 1)
        for c in s.get("cc", []) or []:
            obj(c, 1)
