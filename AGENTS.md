# Codeflow — Agent Instructions

Contract-first multi-agent coding orchestrator. Keep diffs small and auditable, sync affected docs/tests in the same patch, and verify behavior with real commands.

## Architecture Map

- `apps/orchestrator` (`codeflow_orch`, Python): Planning, contract validation, run execution, replay, read-only MCP, guarded queue pilot.
- `apps/dashboard` (Next.js) & `apps/desktop` (Tauri): Operator Command Tower and Workflow Case UIs.
- `packages/`: `frontend-api-contract`, `frontend-api-client`, `frontend-shared`.
- `configs/`, `policies/`, `schemas/`, `contracts/`, `scripts/`: Machine SSOT policies, registries, schemas, governance scripts.
- Local overrides: `apps/{orchestrator,dashboard,desktop}/AGENTS.md`.
- Keep the patch and result branch tied to the same reviewed tree and pinned starting commit. Check the branch against `manifest.repo.final_ref` before reporting success. A failed delivery must keep the patch and exit nonzero.
- Dashboard browser calls go through `apps/dashboard/app/codeflow-api`, which adds the API token server-side. Keep the proxy read-only unless the server sets `CODEFLOW_DASHBOARD_OPERATOR_ROLE`.
- User-facing words: `docs/GLOSSARY.md` (task file, run, logs).

## Canonical Read Order

1. `README.md`
2. `docs/index.html` and `docs/README.md`
3. `configs/repo_positioning.json` and `configs/docs_nav_registry.json`
4. Nearest local override under `apps/*/AGENTS.md`

## Key Commands

- CI & tests: `npm run bootstrap`, `npm run ci`, `npm run ci:strict`, `npm run test:quick`, `npm run test`, `npm run lint`, `npm run typecheck`, `npm run test:policy`
- Hygiene & security: `bash scripts/check_repo_hygiene.sh`, `npm run scan:host-process-risks`, `npm run scan:workflow-security`, `npm run scan:trivy`, `npm run security:scan:closeout`, `npm run truth:triage`, `pre-commit run --all-files`
- Space & Docker: `npm run space:audit`, `npm run docker:runtime:audit`
- Python scripts: keep `scripts/*.py` directly runnable (`python3 scripts/<name>.py` or `bash scripts/run_governance_py.sh`, no `PYTHONPATH`); invoke hooks via the wrapper or `python3 -B` to prevent `__pycache__` residue.

## Pre-Action Runtime & Safety Invariants

1. **Host-Process Safety (Fail-Closed)**: Default to `worker-safe`. Terminate only held child handles or exact repo-owned positive PIDs (no `killall`, `pkill`, `killpg`, zero/negative PID signals, Force Quit APIs, or AppleScript `System Events`). Stop with manual steps on stale state; keep detached launches review-required inside repo-owned roots.
2. **Browser, Docker & Space Scope**: Prefer background/no-focus browser runs with repo-scoped or ephemeral profiles (CDP root `~/.cache/codeflow/browser/chrome-user-data/`; CI/Docker/clean-room fail closed to `ephemeral`); wait if >6 browsers run; stop after 1–2 logged-out attempts. Keep runtime output in `.runtime-cache/` and cleanup inside `~/.cache/codeflow` and Codeflow-owned Docker assets (host totals stay audit-only).
3. **External Writes & Hygiene**: Require explicit Owner approval for external writes (GitHub settings, Render deploy, npm publish, marketplace submissions, browser account mutations). Resolve live credentials from process env, then `~/.codex/config.toml` (dotenv/shell fallbacks off on mainline). Keep tracked files English-first where gated and free of local paths, raw tokens, and PII (generic roots, runtime assembly, `example.com`).
4. **CI, Authority & Docs**: Keep the 5 CI layers (`pre-commit`, `pre-push`, `hosted`, `nightly`, `manual`; SSOT `configs/ci_governance_policy.json`, checks `configs/github_control_plane_policy.json`), low-privilege fork PRs, and manual sensitive lanes. Authoritative current-run reports consume `.runtime-cache/codeflow/reports/ci/current_run/source_manifest.json` (`scripts/check_ci_current_run_sources.py`). Keep `task_contract` as sole execution authority, read models advisory, shipped MCP read-only, and active `docs/` (`configs/docs_nav_registry.json`) public-only; anchor AI docs to public routes, `configs/**`, and `.runtime-cache/**` receipts rather than archive markdown.

## On-Demand References

- Generated CI/evidence/coverage summary: `configs/generated_fragments/governance-context-summary.md` (`npm run docs:render`)
- Reviewer checklist: `REVIEW.md`
