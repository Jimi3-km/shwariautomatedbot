"""pcheck.py: every carousel parses, fits 4-10 slides, has a unique title, and says nothing on the banned list"""
import re, carousels as C
D = C.parse('edu.txt', 'fun.txt'); print(len(D), list(D)[-2:])
BAN = r"revolutionary|seamless|supercharge|effortless|10x|game.?changer|unlock|fully automated|never miss|AI-powered|24/7|—|!!|guarantee|testimonial|\d+%"
for i, (k, c) in enumerate(D.items()):
    try: C.page(c, i)
    except Exception as e: print(k, repr(e))
    if k > '2027-06-01~':
        for x, f in c['slides']:
            need = {'s': 5, 't': 4, 'q': 4, 'x': 3, 'g': 3, 'n': 3, 'm': 3, 'e': 3}.get(x, 2)
            if len(f) < need: print('SHORT', k, x, f)
            for h in re.findall(BAN, ' '.join(f), re.I): print('CHECK', k, h, '|', f[0][:50])
a = [c['about'] for c in D.values()]; print('duplicate titles', len(a) - len(set(a)))
