# Diff Review Checklist (Codeflow)

For independent Diff Reviewers verifying changes before merge:

1. **Host-Process & Resource Isolation**: Verify worker/test/orchestrator code terminates only recorded child handles or exact repo-owned positive PIDs (no `killall`/`pkill`/`killpg`/negative PIDs/AppleScript), keeps browser/Docker cleanup scoped strictly to Codeflow-owned roots (`~/.cache/codeflow`, `.runtime-cache/`), and keeps CI/Docker/clean-room browser runs `ephemeral`.
2. **Authority & Read-Only Boundaries**: Confirm `task_contract` remains the sole execution authority, read models (`workflow_case_read_model`, `role_binding_read_model`) stay non-authoritative, and shipped MCP surfaces stay read-only without claiming hosted or public write capability.
3. **Public Hygiene & Credential Discipline**: Check that tracked code, fixtures, and docs contain no maintainer-local absolute paths, raw token literals, or direct PII, use `example.com` for placeholder URIs, and resolve live provider credentials strictly from process env then `~/.codex/config.toml` (no dotenv/shell fallback on mainline).
4. **CI Layer & Evidence Integrity**: Confirm no sixth CI layer was added, fork PR lanes stay low-privilege with route-exempt upstream receipts handled cleanly, authoritative current-run builders fail closed without `source_manifest.json`, and `scripts/*.py` entrypoints remain runnable without pre-seeded `PYTHONPATH` or `__pycache__` residue.
5. **Cross-Surface Sync**: Verify lockfile security overrides (e.g., `lodash-es` pin), generated frontend API contracts, shared locale copy, and machine SSOT registries (`configs/*.json`) stay synchronized with changed behavior.
