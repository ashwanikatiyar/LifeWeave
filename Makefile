# One command per job. `make data` rebuilds every pack from the pinned sources.
.PHONY: setup data fetch build-data pack test check dev

setup:
	pnpm install
	python3 -m venv .venv && .venv/bin/pip install -r tools/pipeline/requirements.txt

PY := $(shell [ -x .venv/bin/python ] && echo $(CURDIR)/.venv/bin/python || echo python3)

data: fetch build-data pack

fetch:
	cd tools/pipeline && $(PY) -m lifeweave_pipeline fetch
build-data:
	cd tools/pipeline && $(PY) -m lifeweave_pipeline build
pack:
	cd tools/weavepack && go run .

test:
	pnpm test
	cd tools/pipeline && $(PY) -m pytest -q
	cd tools/weavepack && go test ./...
check: test
	pnpm typecheck
	node tools/check-architecture.mjs
dev:
	pnpm dev
