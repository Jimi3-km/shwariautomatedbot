"""Group carousels into upload batches under 9 MB, each with its own jobs.json."""
import glob, json, os, sys, carousels, pack
# batches.py [prefix] [after-day]: "c" was 25 Dec to 1 Mar, "d" is 2 Mar to 1 Jun
PRE, AFTER, UNTIL = (sys.argv[1:] + ["2099"])[:3]   # batches.py <prefix> <after-day~> [until-day~]
P = carousels.parse('edu.txt', 'fun.txt')
batches, cur, size = [], [], 0
for k in sorted(k for k in P if AFTER < k < UNTIL):
    fs = sorted(glob.glob(f'car/out/{k}-[0-9]*.jpg'), key=lambda f: int(f.rsplit('-', 1)[1][:-4]))
    want = sum(2 if s[0] == 'q' else 1 for s in P[k]['slides'])  # quiz = question + answer
    fs = fs[:want]; assert len(fs) == want and want <= 10, (k, len(fs), want)
    s = sum(map(os.path.getsize, fs))
    if cur and size + s > 9e6: batches.append(cur); cur, size = [], 0
    cur.append((k, fs)); size += s
batches.append(cur)
for i, b in enumerate(batches):
    d = f'upload/{PRE}{i:02d}'; os.makedirs(d, exist_ok=True)
    jobs = [{'key': k, 'at': k[:10] + ('T08:00' if k.endswith('am') else 'T13:00'), 'about': P[k]['about'],
             'files': [os.path.basename(f) for f in fs], 'caption': P[k]['caption']} for k, fs in b]
    json.dump(jobs, open(d + '/jobs.json', 'w', encoding='utf-8'), ensure_ascii=False)
    paths = [os.path.abspath(d + '/jobs.json')] + [os.path.abspath(f) for _, fs in b for f in fs]
    json.dump(paths, open(d + '/paths.json', 'w'))
    print(i, b[0][0], b[-1][0], len(b), len(paths), sum(map(os.path.getsize, paths)))
    assert pack.pack(paths, f'upload/{PRE}{i:02d}.bin') < 10e6
