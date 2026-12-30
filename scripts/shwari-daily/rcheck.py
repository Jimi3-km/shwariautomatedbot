"""rcheck.py: text checks for the going-viral reels from October on"""
import re, reels, reel_batch, collections, pathlib
R = {k: v for k, v in reels.REELS.items() if k > '2027-10'}
ico = {p.stem for p in pathlib.Path('icons').glob('*.svg')}; old = [v['title'] for v in reels.REELS.values()]
print(len(R), collections.Counter(v['goal'] for v in R.values()), 'dup titles', len(old) - len(set(old)))
B = r"revolutionary|seamless|supercharge|effortless|game.?changer|unlock|fully automated|never miss|AI-powered|24/7|—|!!|guarantee"
for k, v in R.items():
    S = v['scenes']; hook = S[0][1][0] == 'h'
    if not hook or S[-1][1] != 'cta' or not 5 <= len(S) <= 7: print('SHAPE', k, [s[1] for s in S])
    if S[-1][2]['goal'] != v['goal']: print('GOAL', k)
    n = sum(len(s[0].split()) for s in S)
    if not 26 <= n <= 62: print('WORDS', k, n)
    for t, kind, p in S:
        for i in ([p['x']] if kind == 'icon' else [r[0] for r in p['m']] if kind in ('steps', 'list') else []):
            if i not in ico: print('ICON', k, i)
        at = p.get('at')
        if at is not None and at >= len(t.split()): print('AT', k, t, at)
        if t.count('*') != 2: print('STAR', k, t)
        if kind == 'quiz' and not (len(p['m']) == 3 and 0 <= p['ok'] < 3): print('QUIZ', k)
    for h in re.findall(B, str(v['scenes']) + v['caption'], re.I): print('CHECK', k, h)
    if v['goal'] == 'lead' and 'SAMPLE' not in S[-1][0]: print('LEAD', k)
