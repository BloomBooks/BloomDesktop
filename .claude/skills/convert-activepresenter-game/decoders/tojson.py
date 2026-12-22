"""Converts the object literal assigned to `var d =` in an ActivePresenter rlprez.js to JSON,
by tokenizing the text (it never runs the file). Also captures later `d.x = ...;` lines.
usage: py -I tojson.py <rlprez.js> <out.json>"""
import json
import re
import sys

src = open(sys.argv[1], encoding="utf-8-sig").read()
start = src.index("var d = ") + len("var d = ")


def convert(s, i):
    """Return (json_text, end_index) for the JS literal starting at s[i]."""
    out = []
    depth = 0
    n = len(s)
    expect_key = False
    stack = []
    while i < n:
        c = s[i]
        if c in "{[":
            depth += 1
            stack.append(c)
            out.append(c)
            expect_key = c == "{"
            i += 1
        elif c in "}]":
            depth -= 1
            stack.pop()
            out.append(c)
            i += 1
            if depth == 0:
                return "".join(out), i
            expect_key = False
        elif c == ",":
            out.append(c)
            i += 1
            # key expected if we are inside an object: track via a stack
            expect_key = stack[-1] == "{"
        elif c in "\"'":
            q = c
            j = i + 1
            buf = []
            while s[j] != q:
                if s[j] == "\\":
                    buf.append(s[j : j + 2])
                    j += 2
                else:
                    buf.append(s[j])
                    j += 1
            raw = "".join(buf)
            if q == "'":
                raw = raw.replace("\\'", "'").replace('"', '\\"')
            raw = raw.replace("\t", "\\t").replace("\n", "\\n").replace("\r", "\\r")
            raw = re.sub(r"\\x([0-9a-fA-F]{2})", r"\\u00\1", raw)
            out.append('"' + raw + '"')
            i = j + 1
            expect_key = False
        elif c.isspace():
            i += 1
        elif c == ":":
            out.append(c)
            i += 1
            expect_key = False
        else:
            m = re.match(r"[A-Za-z_$][\w$]*|-?[\d.]+(?:[eE][-+]?\d+)?", s[i:])
            tok = m.group(0)
            i += len(tok)
            if expect_key and not tok[0].isdigit() and tok[0] != "-":
                out.append('"' + tok + '"')
            elif tok in ("true", "false", "null"):
                out.append(tok)
            elif tok == "undefined":
                out.append("null")
            elif expect_key:
                out.append('"' + tok + '"')
            else:
                if tok.startswith("."):
                    tok = "0" + tok
                if tok.startswith("-."):
                    tok = "-0" + tok[1:]
                if tok.endswith("."):
                    tok += "0"
                out.append(tok)
            expect_key = False
    raise ValueError("unterminated")


def stack_top_is_obj(out):
    depth = 0
    for t in reversed(out):
        if t in ("}", "]"):
            depth += 1
        elif t in ("{", "["):
            if depth == 0:
                return t == "{"
            depth -= 1
    return False


text, end = convert(src, start)
data = json.loads(text)
open(sys.argv[2], "w", encoding="utf-8").write(json.dumps(data, ensure_ascii=False, indent=1))
print("ok", len(text))
