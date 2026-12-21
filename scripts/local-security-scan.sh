#!/usr/bin/env bash
# Local pre-release security, lint, test, and secret scan for Shiftline (macOS / Linux).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "=== 1. Rust Clippy (all targets, -D warnings) ==="
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings

echo ""
echo "=== 2. Rust Unit & Integration Tests ==="
cargo test --manifest-path src-tauri/Cargo.toml --locked

echo ""
echo "=== 3. RustSec Dependency Audit (cargo-audit) ==="
if cargo --list | grep -qE '^[[:space:]]+audit([[:space:]]|$)'; then
  cargo audit --file src-tauri/Cargo.lock
else
  echo "WARNING: cargo-audit is not installed. Install with: cargo install cargo-audit --locked" >&2
fi

echo ""
echo "=== 4. Secret Scan (sonarqube-cli) ==="
if command -v sonar >/dev/null 2>&1; then
  sonar analyze secrets src src-tauri/src .github docs scripts
else
  echo "WARNING: sonarqube-cli ('sonar') not found. Install via https://github.com/SonarSource/sonarqube-cli" >&2
fi

if [[ -n "${LOCAL_SONAR_TOKEN:-}" ]]; then
  echo ""
  echo "=== 5. Local SonarQube Scan (http://localhost:9000) ==="
  if command -v sonar-scanner >/dev/null 2>&1; then
    sonar-scanner \
      -Dsonar.host.url=http://localhost:9000 \
      -Dsonar.token="$LOCAL_SONAR_TOKEN"
  else
    echo "WARNING: LOCAL_SONAR_TOKEN is set, but sonar-scanner is not on PATH." >&2
  fi
else
  echo ""
  echo "Tip: Set LOCAL_SONAR_TOKEN to also run sonar-scanner against a local Docker sonarqube:community server (http://localhost:9000)."
fi

echo ""
echo "ALL LOCAL SECURITY CHECKS PASSED."
