# render a list of reels in one lane; already finished ones are skipped. usage: bash chain.sh <lane> <key...>
L=$1; shift; for p in 1 2 3; do python -u reel_local.py reels.py build "$@" >> out/lane$L.log 2>&1 < /dev/null; done; tail -n 1 out/lane$L.log
