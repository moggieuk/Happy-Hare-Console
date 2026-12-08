# Happy Hare Console
#
# make setup         install the Node packages (npm ci)
# make dev           serve the Console from source at http://127.0.0.1:8000/, rebuilding as files change
# make build         build the site into dist/
# make serve         serve the built site at http://127.0.0.1:8000/
# make zip           build the release zip Moonraker's update manager installs (VERSION=v1.2.3)
# make test          run the JavaScript tests, the type check and the installer tests
# make test-browser  build, then run the browser tests (needs a Chromium: make test-browser-setup)
# make lint          check the Python files with ruff and the JavaScript, TypeScript and Vue files with ESLint,
#                    that the code is formatted, that every file has the header and that the code and the locales agree
# make format        format the code with Prettier
# make format-check  report the files Prettier would change
# make spellcheck    check US English spelling with CSpell

PYTHON ?= python3
CSPELL_VERSION ?= 9.8.0
VERSION ?= $(shell git describe --tags --always)
ZIP = happy-hare-console.zip

.PHONY: setup dev build serve zip test test-js test-unit typecheck test-browser test-browser-setup test-install lint format format-check spellcheck

node_modules: package-lock.json
	npm ci
	@touch node_modules

setup: node_modules

dev: node_modules
	npm run dev

build: node_modules
	npm run build

serve: build
	npm run preview

# The asset is named after the update manager section, and release_info.json says which release it is
zip: node_modules
	CONSOLE_VERSION="$(VERSION)" npm run build
	printf '{"project_name": "Happy-Hare-Console", "project_owner": "moggieuk", "version": "%s"}\n' "$(VERSION)" > dist/release_info.json
	rm -f $(ZIP)
	cd dist && zip -qr ../$(ZIP) .

test: test-js test-unit typecheck test-install

# Node runs the logic modules with their types stripped: no build
test-js:
	npm run test:js

test-unit: node_modules
	npm run test:unit

typecheck: node_modules
	npm run typecheck

# Not part of `make test`: they need a browser, and run against the built site
test-browser: build
	npm run test:browser

# The headless Chromium Playwright drives, as CI installs it
test-browser-setup: node_modules
	npx playwright install --with-deps --only-shell chromium

test-install:
	$(PYTHON) -m unittest discover -s tests/install

lint: node_modules
	ruff check
	npm run lint
	npm run format:check
	npm run headers
	npm run locale

format: node_modules
	npm run format

format-check: node_modules
	npm run format:check

# Pass additional CSpell options through ARGS, e.g. make spellcheck ARGS='--no-summary'.
spellcheck:
	@command -v npx >/dev/null 2>&1 || { echo "Node.js/npm is required to run CSpell"; exit 1; }
	@git ls-files -- '*.py' '*.md' '*.yml' '*.toml' '*.sh' '*.conf' 'Makefile' 'src/locales/en.json' \
		':(exclude).cspell.config.yml' | \
		npx --yes cspell@$(CSPELL_VERSION) lint --no-progress --file-list stdin $(ARGS)
