.DEFAULT_GOAL := help
.PHONY: help check fmt fmt-check lint test build clean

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

clean: ## Remove build artifacts.
	cargo clean