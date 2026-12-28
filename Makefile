.PHONY: test clean
libpower.so: src/seed.s
	$(CC) -shared -fPIC $< -o $@
test: libpower.so
	python src/check.py --asm
clean:
	rm -f libpower.so fit.so

fit.so: src/fit.c
	$(CC) -O3 -ffp-contract=off -fPIC -shared $< -o $@
