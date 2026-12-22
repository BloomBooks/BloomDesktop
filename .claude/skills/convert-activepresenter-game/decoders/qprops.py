"""Prints whole every object whose name contains a text, then the widget's other top-level data.
usage: py -I qprops.py <json from tojson.py> <part of a name> [<slide name>] [<most characters for each>]"""
import sys, json
sys.stdout.reconfigure(encoding="utf-8")
d=json.load(open(sys.argv[1],encoding='utf-8'))
want=sys.argv[2]  # object name substring
slide=sys.argv[3] if len(sys.argv)>3 else None
def walk(o,path):
    if isinstance(o,dict):
        if want in str(o.get('n','')):
            s=json.dumps({k:v for k,v in o.items() if k not in('cc',)},ensure_ascii=False)
            print(path,s[:int(sys.argv[4]) if len(sys.argv)>4 else 1500]); print()
        for k,v in o.items(): walk(v,path+'/'+str(k))
    elif isinstance(o,list):
        for i,v in enumerate(o): walk(v,path+f'[{i}]')
for s in d['slides']:
    if slide and s['at']!=slide: continue
    walk(s,s['at'])
print('TOP KEYS',list(d.keys()))
for k in d:
    if k not in('slides','feedbacks'): print(k, json.dumps(d[k],ensure_ascii=False)[:600])
