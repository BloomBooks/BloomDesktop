"""Dump every slide's objects with rect, text, picture, fill picture, events and question data.

usage: py -I -X utf8 dump.py <json from tojson.py> <out.txt>
"""
import html
import json
import re
import sys

d = json.load(open(sys.argv[1], encoding="utf-8"))
out = open(sys.argv[2], "w", encoding="utf-8")


def w(*a):
    print(*a, file=out)


def text(t):
    t = re.sub(r"<br ?/?>", " / ", t)
    t = re.sub(r"<[^>]+>", "", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def obj(o, ind):
    pre = "  " * ind
    s0 = (o.get("s") or [{}])[0]
    rect = None
    try:
        rect = s0["w"][0]["r"]
    except Exception:
        pass
    t = ""
    try:
        t = text(s0["t"][0])
        style = s0["t"][1] if len(s0["t"]) > 1 else ""
    except Exception:
        style = ""
    im = s0.get("im")
    fill = s0.get("f")
    fillim = fill[1] if isinstance(fill, list) and len(fill) > 1 and fill[0] == 3 else None
    states = [st.get("n") for st in (o.get("s") or [])]
    extra = []
    if "dd" in o:
        extra.append("dd=" + json.dumps(o["dd"]))
    if o.get("fh") or s0.get("fh"):
        extra.append("fh=1")
    if s0.get("r"):
        extra.append(f"rotated={s0['r']}")
    opacity = (s0.get("cla") or {}).get("op", s0.get("o"))
    if opacity is not None:
        extra.append(f"opacity={opacity}/255")
    font = re.search(r"font-size:(\d+)px", style or "")
    w(f"{pre}- k={o.get('k')} t={o.get('t')} {o.get('n')!r} #{o.get('i')} rect={rect}"
      + (f" text={t!r}" if t else "") + (f" im={im}" if im else "") + (f" fillim={fillim}" if fillim else "")
      + (f" font={font.group(1)}" if font and t else "")
      + (f" states={states}" if len(states) > 1 else "") + (" " + " ".join(extra) if extra else ""))
    e = o.get("e") or {}
    rest = {k: v for k, v in e.items() if k != "l"}
    if rest and rest != {"s": -1}:
        w(f"{pre}    e={json.dumps(rest, ensure_ascii=False)}")
    for ev in e.get("l", []):
        w(f"{pre}    ON {ev[0]}: {json.dumps(ev[1], ensure_ascii=False)[:300]}")
    for c in o.get("cc") or []:
        obj(c, ind + 1)


def slide(s, label):
    b = s.get("b") or {}
    w(f"\n## {label} {s.get('at')!r} #{s.get('i')} bgim={b.get('im')} lp={s.get('lp')} rd={s.get('rd')}")
    e = s.get("e") or {}
    for ev in e.get("l", []):
        w(f"    SLIDE ON {ev[0]}: {json.dumps(ev[1], ensure_ascii=False)[:300]}")
    for c in s.get("cc") or []:
        obj(c, 1)


for s in d["slides"]:
    slide(s, "SLIDE")
for k, pool in (d.get("pools") or {}).items():
    for s in pool:
        slide(s, f"POOL{k}")
for f in d.get("feedbacks", []):
    slide(f, "FEEDBACK")
w("\nvars", d.get("vars"))
w("options", json.dumps(d.get("options"), ensure_ascii=False)[:1500])
w("params", json.dumps(d.get("params"), ensure_ascii=False)[:1500])
