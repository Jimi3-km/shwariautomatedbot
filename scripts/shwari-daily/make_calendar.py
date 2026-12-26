"""Write calendar.json: every planned slot, in Nairobi time, with its library name, caption and files."""
import glob, json, os, reels, reel_batch
rows = json.load(open('upload/today/jobs.json', encoding='utf-8')); d0 = 'upload/today/'
rows = [{**r, 'files': [d0 + f for f in r['files']]} for r in rows]
for p in sorted(glob.glob('upload/[c-z][0-9][0-9]/jobs.json')):
    rows += [{**r, 'files': ['car/out/' + f for f in r['files']]} for r in json.load(open(p, encoding='utf-8'))]
rows += [{**j, 'files': ['out/' + j['files'][0]]} for j in (reel_batch.job(k[:10]) for k in sorted(reels.REELS))]
rows.sort(key=lambda r: r['at'])
json.dump(rows, open('calendar.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
from collections import Counter
c = Counter(r['at'][:10] for r in rows); print(len(rows), len(c), min(c), max(c), set(c.values()), len({r['about'] for r in rows}), len({r['caption'] for r in rows}))
print('missing files:', sum(not os.path.exists(f) for r in rows for f in r['files']))
