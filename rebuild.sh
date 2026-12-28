#!/usr/bin/env bash
# Run only in a fresh copy: this rebuilds models, caches, and reports.
set -euo pipefail
export PYTHONPATH="$PWD/src${PYTHONPATH:+:$PYTHONPATH}"
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=7 OMP_NUM_THREADS=7 OMP_WAIT_POLICY=passive
mkdir -p models data results cache
noto=${1:-/usr/share/fonts/opentype/noto}
python src/dataset.py
python src/samples.py --noto "$noto/NotoSansCJK-Regular.ttc"
python src/calibration.py "$noto"
python src/fonts.py render KleeOne BIZUDGothic ZenKurenaido HinaMincho
python src/prepare_print.py cache
python - <<'PY'
from cache_net import cache, make_session
from power import load_model
cache(make_session(load_model('models/power_ascii.npz'),5),'fast',['tomoe','noto','yomogi','KleeOne','BIZUDGothic','reject'])
PY
T=6 python src/net.py base 0 1 2 3 4 5
python src/visual.py
python src/second.py base 0 1 2 3 4 5
python src/high_cache.py base 0 1 2 3 4 5
python src/textfit.py
python src/cloze.py
python src/longer.py
python src/cases.py
python src/backcheck.py cache
python src/aux_cache.py cache
python src/extend_windows.py cache
cp cache/long_test.npz data/long_test.npz
python src/experiment.py
python -c "from long_eval import final; final('cv'); final('base')"
python src/balanced.py
python src/lines.py
python src/check.py
