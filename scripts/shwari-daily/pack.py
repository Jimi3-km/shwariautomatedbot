"""pack.py <paths.json|file...> -o out.bin : 4-byte big-endian header length, JSON index, then the raw files."""
import json, os, struct, sys
def pack(paths, out):
    T = {'.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.json': 'application/json'}
    idx = json.dumps([[os.path.basename(p), os.path.getsize(p), T[os.path.splitext(p)[1]]] for p in paths]).encode()
    with open(out, 'wb') as o:
        o.write(struct.pack('>I', len(idx))); o.write(idx)
        for p in paths: o.write(open(p, 'rb').read())
    return os.path.getsize(out)
if __name__ == '__main__':
    for i in range(6): print(pack(json.load(open(f'upload/c0{i}/paths.json')), f'upload/c{i}.bin'))
