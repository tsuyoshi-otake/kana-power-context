.PHONY: test clean
libpower.so: src/seed.s
	$(CC) -shared -fPIC $< -o $@
test: libpower.so
	python src/check.py --asm
clean:
	rm -f libpower.so fit.so

fit.so: src/fit.c
	$(CC) -O3 -ffp-contract=off -fPIC -shared $< -o $@
ZIG ?= zig
.PHONY: web pack
web: web/conv.wasm web/manifest.json web/compact.json pack single

cache/beam.so: src/beam.cpp
	mkdir -p cache
	$(CXX) -std=c++17 -O3 -ffp-contract=off -fPIC -shared -fopenmp $< -o $@

pack: cache/beam.so
	OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=5 python src/slim.py
	node src/pack.mjs
web/conv.wasm: web/conv.c
	$(ZIG) cc -target wasm32-freestanding -O3 -msimd128 -fno-builtin -nostdlib -Wl,--no-entry -Wl,--export-memory -Wl,--export=__heap_base -Wl,--initial-memory=25165824 -Wl,--strip-all -o $@ $<
web/manifest.json web/compact.json &: src/web_manifest.py $(wildcard models/compact/*.npz) models/power_ascii.npz models/fold5.npz models/hi_5.npz models/language.npz models/cloze.npz models/long.npz
	python src/web_manifest.py

.PHONY: single
single: cache/beam.so fit.so
	OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=5 python src/single.py
	node src/pack.mjs --single
