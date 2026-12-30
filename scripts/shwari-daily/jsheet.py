"""jsheet.py <YYYY-MM> <name>: contact pages of a month's carousels, 10 a page"""
import glob, subprocess, sys
F = sorted(f for f in glob.glob(f'car/sheets/{sys.argv[1]}-*.jpg'))
for i in range(0, len(F), 10):
    g = F[i:i+10]; a = sum((['-i', f] for f in g), []); n = len(g)
    fc = ''.join(f'[{k}]scale=-1:230,pad=1900:234[v{k}];' for k in range(n)) + ''.join(f'[v{k}]' for k in range(n)) + f'vstack={n}'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *a, '-filter_complex', fc, '-q:v', '3', f'review/{sys.argv[2]}{i//10}.jpg'], check=True)
print(len(F))
