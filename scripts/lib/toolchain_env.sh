#!/usr/bin/env bash

codeflow_expand_home_path() {
  local raw="${1:-}"
  if [[ "$raw" == "~" ]]; then
    printf '%s\n' "$HOME"
    return 0
  fi
  printf '%s\n' "${raw/#\~\//$HOME/}"
}

codeflow_machine_cache_root() {
  local root_dir="${1:?root_dir required}"
  if [[ -n "${CODEFLOW_MACHINE_CACHE_ROOT:-}" ]]; then
    codeflow_expand_home_path "${CODEFLOW_MACHINE_CACHE_ROOT}"
    return 0
  fi
  if [[ -n "${RUNNER_TEMP:-}" && ( "${CI:-}" == "1" || "${CI:-}" == "true" || "${GITHUB_ACTIONS:-}" == "true" ) ]]; then
    printf '%s\n' "${RUNNER_TEMP}/codeflow-machine-cache"
    return 0
  fi
  local cache_home="${XDG_CACHE_HOME:-$HOME/.cache}"
  printf '%s\n' "${cache_home}/codeflow"
}

codeflow_toolchain_cache_root() {
  local root_dir="${1:?root_dir required}"
  if [[ -n "${CODEFLOW_TOOLCHAIN_CACHE_ROOT:-}" ]]; then
    printf '%s\n' "${CODEFLOW_TOOLCHAIN_CACHE_ROOT}"
    return 0
  fi
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  printf '%s\n' "${machine_root}/toolchains"
}

codeflow_machine_tmp_root() {
  local root_dir="${1:?root_dir required}"
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  printf '%s\n' "${machine_root}/tmp"
}

codeflow_docker_buildx_cache_root() {
  local root_dir="${1:?root_dir required}"
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  printf '%s\n' "${machine_root}/docker-buildx-cache"
}

codeflow_docker_buildx_cache_dir() {
  local root_dir="${1:?root_dir required}"
  local image_name="${2:?image_name required}"
  local cache_root
  cache_root="$(codeflow_docker_buildx_cache_root "$root_dir")"
  local sanitized
  sanitized="${image_name//:/-}"
  sanitized="${sanitized//\//-}"
  sanitized="${sanitized//@/-}"
  sanitized="$(printf '%s' "$sanitized" | LC_ALL=C tr -cd '[:alnum:]._-')"
  if [[ -z "$sanitized" ]]; then
    sanitized="image-cache"
  fi
  printf '%s\n' "${cache_root}/${sanitized}"
}

# Python minor versions the pinned lock (apps/orchestrator/uv.lock) installs on,
# in the order bootstrap tries them. Newer interpreters (for example 3.15) fail
# to build native wheels such as rpds-py.
CODEFLOW_SUPPORTED_PYTHON_MINORS="${CODEFLOW_SUPPORTED_PYTHON_MINORS:-3.12 3.13 3.11}"

codeflow_python_minor_version() {
  local python_bin="${1:?python_bin required}"
  "$python_bin" -c 'import sys; print("%d.%d" % sys.version_info[:2])' 2>/dev/null
}

codeflow_python_is_supported() {
  local python_bin="${1:?python_bin required}"
  local version minor
  version="$(codeflow_python_minor_version "$python_bin")" || return 1
  for minor in $CODEFLOW_SUPPORTED_PYTHON_MINORS; do
    if [[ "$version" == "$minor" ]]; then
      return 0
    fi
  done
  return 1
}

codeflow_bootstrap_python_bin() {
  local candidate minor name
  if [[ -n "${CODEFLOW_BOOTSTRAP_PYTHON:-}" ]]; then
    if candidate="$(command -v "${CODEFLOW_BOOTSTRAP_PYTHON}" 2>/dev/null)"; then
      if ! codeflow_python_is_supported "$candidate"; then
        echo "⚠️  CODEFLOW_BOOTSTRAP_PYTHON=${CODEFLOW_BOOTSTRAP_PYTHON} is Python $(codeflow_python_minor_version "$candidate" || echo '?'); supported: ${CODEFLOW_SUPPORTED_PYTHON_MINORS}. Using it anyway." >&2
      fi
      printf '%s\n' "$candidate"
      return 0
    fi
    echo "❌ CODEFLOW_BOOTSTRAP_PYTHON=${CODEFLOW_BOOTSTRAP_PYTHON} was not found on PATH" >&2
    return 1
  fi
  for minor in $CODEFLOW_SUPPORTED_PYTHON_MINORS; do
    if candidate="$(command -v "python${minor}" 2>/dev/null)" && codeflow_python_is_supported "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  for name in python3 python; do
    if candidate="$(command -v "$name" 2>/dev/null)" && codeflow_python_is_supported "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  if command -v uv >/dev/null 2>&1; then
    for minor in $CODEFLOW_SUPPORTED_PYTHON_MINORS; do
      if candidate="$(uv python find --no-project "$minor" 2>/dev/null)" && [[ -n "$candidate" ]] \
        && codeflow_python_is_supported "$candidate"; then
        printf '%s\n' "$candidate"
        return 0
      fi
    done
  fi
  local found="none"
  if candidate="$(command -v python3 2>/dev/null)"; then
    found="python3 is $(codeflow_python_minor_version "$candidate" || echo 'unknown')"
  fi
  {
    echo "❌ no supported Python found (${found}). CodeFlow's pinned dependencies need Python ${CODEFLOW_SUPPORTED_PYTHON_MINORS// / or }."
    echo "   Install one, for example:  uv python install 3.12   (or: brew install python@3.12)"
    echo "   Then run bootstrap again, or point it at an interpreter:  CODEFLOW_BOOTSTRAP_PYTHON=/path/to/python3.12 bash scripts/bootstrap.sh python"
  } >&2
  return 1
}

codeflow_python_venv_root() {
  local root_dir="${1:?root_dir required}"
  local toolchain_root
  toolchain_root="$(codeflow_toolchain_cache_root "$root_dir")"
  if [[ -n "${CODEFLOW_PYTHON:-}" ]] && [[ -x "${CODEFLOW_PYTHON}" ]]; then
    local parent
    parent="$(cd "$(dirname "${CODEFLOW_PYTHON}")/.." && pwd)"
    if [[ -n "${CODEFLOW_TOOLCHAIN_CACHE_ROOT:-}" || -n "${CODEFLOW_MACHINE_CACHE_ROOT:-}" ]]; then
      if [[ "$parent" == "${toolchain_root}/python/current" ]]; then
        printf '%s\n' "$parent"
        return 0
      fi
    else
      printf '%s\n' "$parent"
      return 0
    fi
  fi
  if [[ -x "${toolchain_root}/python/current/bin/python" ]]; then
    printf '%s\n' "${toolchain_root}/python/current"
    return 0
  fi
  printf '%s\n' "${toolchain_root}/python/current"
}

codeflow_python_bin() {
  local root_dir="${1:?root_dir required}"
  local toolchain_root
  toolchain_root="$(codeflow_toolchain_cache_root "$root_dir")"
  if [[ -n "${CODEFLOW_PYTHON:-}" ]] && [[ -x "${CODEFLOW_PYTHON}" ]]; then
    local parent
    parent="$(cd "$(dirname "${CODEFLOW_PYTHON}")/.." && pwd)"
    if [[ -n "${CODEFLOW_TOOLCHAIN_CACHE_ROOT:-}" || -n "${CODEFLOW_MACHINE_CACHE_ROOT:-}" ]]; then
      if [[ "$parent" == "${toolchain_root}/python/current" ]]; then
        printf '%s\n' "${CODEFLOW_PYTHON}"
        return 0
      fi
    else
      printf '%s\n' "${CODEFLOW_PYTHON}"
      return 0
    fi
  fi
  if [[ -x "${toolchain_root}/python/current/bin/python" ]]; then
    printf '%s\n' "${toolchain_root}/python/current/bin/python"
    return 0
  fi
  return 1
}

codeflow_export_python_env() {
  local root_dir="${1:?root_dir required}"
  local python_bin
  python_bin="$(codeflow_python_bin "$root_dir")" || return 1
  local venv_root
  venv_root="$(codeflow_python_venv_root "$root_dir")"
  export CODEFLOW_PYTHON="${python_bin}"
  export VIRTUAL_ENV="${venv_root}"
}

codeflow_cargo_home() {
  local root_dir="${1:?root_dir required}"
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  printf '%s\n' "${machine_root}/cargo"
}

codeflow_pnpm_store_dir() {
  local root_dir="${1:?root_dir required}"
  if [[ -n "${CODEFLOW_PNPM_STORE_DIR:-}" ]]; then
    printf '%s\n' "${CODEFLOW_PNPM_STORE_DIR}"
    return 0
  fi
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  if [[ -n "${RUNNER_TEMP:-}" ]]; then
    printf '%s\n' "${machine_root}/pnpm-store-${GITHUB_JOB:-local}-${GITHUB_RUN_ID:-0}-${GITHUB_RUN_ATTEMPT:-0}"
    return 0
  fi
  printf '%s\n' "${machine_root}/pnpm-store"
}

codeflow_pnpm_local_retry_prefix() {
  local root_dir="${1:?root_dir required}"
  local lane="${2:?lane required}"
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  printf '%s\n' "${machine_root}/pnpm-store-local-${lane}"
}

codeflow_pnpm_local_retry_dir() {
  local root_dir="${1:?root_dir required}"
  local lane="${2:?lane required}"
  local prefix
  prefix="$(codeflow_pnpm_local_retry_prefix "$root_dir" "$lane")"
  mkdir -p "$(dirname "$prefix")"
  mktemp -d "${prefix}.XXXXXX"
}

codeflow_playwright_browsers_path() {
  local root_dir="${1:?root_dir required}"
  if [[ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ]]; then
    printf '%s\n' "${PLAYWRIGHT_BROWSERS_PATH}"
    return 0
  fi
  local machine_root
  machine_root="$(codeflow_machine_cache_root "$root_dir")"
  printf '%s\n' "${machine_root}/playwright"
}

codeflow_cargo_audit_ignore_config() {
  local root_dir="${1:?root_dir required}"
  printf '%s\n' "${root_dir}/configs/cargo_audit_ignored_advisories.json"
}

codeflow_cargo_audit_ignore_ids() {
  local root_dir="${1:?root_dir required}"
  local config_path
  config_path="$(codeflow_cargo_audit_ignore_config "$root_dir")"
  python3 - "$config_path" <<'PY'
import json
import sys
from pathlib import Path

path = Path(sys.argv[1])
payload = json.loads(path.read_text(encoding="utf-8"))
ids = payload.get("ids")
if not isinstance(ids, list) or not ids:
    raise SystemExit(f"invalid cargo audit ignore config: {path}")
for raw in ids:
    if not isinstance(raw, str) or not raw.strip():
        raise SystemExit(f"invalid advisory id in {path}: {raw!r}")
    print(raw.strip())
PY
}
