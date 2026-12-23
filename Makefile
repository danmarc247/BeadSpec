.PHONY: ci ci-rust ci-frontend ci-docs

# Run the CI checks locally. GitHub Actions also runs them on Windows and macOS.
# Runs `rustup update stable` first so clippy/fmt versions match CI.
ci: ci-rust ci-frontend ci-docs

ci-rust:
	rustup update stable
	cargo +stable fmt --manifest-path src-tauri/Cargo.toml -- --check
	cargo +stable clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
	cargo +stable test --manifest-path src-tauri/Cargo.toml

ci-frontend:
	bun install --frozen-lockfile
	bun run typecheck
	bun run lint
	bun run test:unit
	bunx vite build

ci-docs:
	cd docs-site && bun install --frozen-lockfile && bun run docs:build
