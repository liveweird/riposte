.DEFAULT_GOAL := help
.PHONY: help check fmt fmt-check lint test build wasm smoke clean

# Endpoint the smoke test drives; override for a non-default stack.
WS_URL ?= ws://localhost:8000/ws

help: ## Show available tasks.
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

check: fmt-check lint test ## Run the full quality gate (format + lint + tests).

fmt: ## Format all Rust code.
	cargo fmt --all

fmt-check: ## Verify formatting without modifying files.
	cargo fmt --all -- --check

lint: ## Lint with clippy; warnings are errors.
	cargo clippy --all-targets -- -D warnings

test: ## Run the test suite.
	cargo test --all

build: ## Build all crates.
	cargo build --all

wasm: ## Build the WASM facade and generate JS bindings for the web client.
	@command -v wasm-bindgen >/dev/null 2>&1 || { echo "wasm-bindgen CLI not found (brew install wasm-bindgen)"; exit 1; }
	cargo build -p riposte-wasm --target wasm32-unknown-unknown --release
	wasm-bindgen target/wasm32-unknown-unknown/release/riposte_wasm.wasm --target web --out-dir web/src/wasm
	@echo "bindings written to web/src/wasm (gitignored build artifact)"

smoke: ## Run the end-to-end smoke test against a running stack.
	node e2e/smoke.mjs $(WS_URL)

clean: ## Remove build artifacts.
	cargo clean