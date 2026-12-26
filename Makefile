MAKEFLAGS += --jobs --output-sync=target

STEPS := file-length manifest unit no-comments instruction-size discovery qml-smoke

.PHONY: test $(STEPS)

test: $(STEPS)

file-length:
	@if command -v jsv-file-length >/dev/null 2>&1; then jsv-file-length run . || true; else printf "%s\n" "warning: jsv-file-length is unavailable"; fi

manifest:
	jq empty manifest.json

unit:
	node --test tests/model.test.js tests/panel.test.js tests/metrics-qml.test.js tests/makefile.test.js

no-comments:
	bash tests/no-comments.test.sh

instruction-size:
	bash tests/instruction-size.test.sh

discovery:
	bash tests/discovery.test.sh

qml-smoke:
	bash tests/qml-smoke.test.sh
