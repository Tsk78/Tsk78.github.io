# pretty-print a manifest with short lists kept on one line: python compact_json.py in.json out.json
import json, re, sys
d = json.load(open(sys.argv[1]))
s = json.dumps(d, indent=2)
s = re.sub(r'\[\s+([^\[\]{}]*?)\s+\]', lambda m: '[' + re.sub(r'\s*\n\s*', ' ', m.group(1)) + ']', s)
s = re.sub(r'\{\s+("min": \[[^\]]*\]),\s+("max": \[[^\]]*\])\s+\}', r'{\1, \2}', s)
open(sys.argv[2], 'w').write(s + '\n')
