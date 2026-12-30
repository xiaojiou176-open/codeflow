# CodeFlow

**Hand it a spec. Come back to a branch, a diff, and proof.**

CodeFlow is an open-source orchestrator for AI coding tasks. You describe a
task as a contract: the spec, the paths the agent may change, the commands
that count as acceptance tests, and the tools it may use. CodeFlow runs the
agent in its own git worktree, checks the result against that contract, and
keeps the diff, test output, review report, and event log so you can check
the work later.

It is built for individual developers and small teams who already use Codex
or Claude and want a task to run to the end without someone watching it.

## What is in the repo

| Path | What it does |
|---|---|
| `apps/orchestrator/` | Python CLI and API. Validates contracts, creates a worktree per run, runs the agent, applies gates, writes run records, replays and verifies them. |
| `apps/dashboard/` | Next.js web UI that reads run records from the orchestrator API: run list, run detail, event timeline, diff, reports. |
| `apps/desktop/` | Tauri desktop shell for the same views. |
| `contracts/`, `schemas/` | JSON schemas and example contracts and reports. |
| `policies/` | Agent registry, command allowlist, MCP tool allowlist. |
| `examples/` | Quickstart contract and starter configs for coding agents. |

Runners in `apps/orchestrator/src/codeflow_orch/runners/`:

- `codex`: runs the Codex CLI (`codex exec`).
- `claude` / `agents`: runs through the OpenAI Agents SDK with your own
  provider key (Anthropic, OpenAI, or Gemini).
- `--mock`: a stub agent that writes a placeholder file. It makes no model
  calls and is meant for trying the pipeline.

The orchestrator also ships a read-only MCP server
(`codeflow_orch.cli mcp-readonly-server`) so a coding agent can list runs and
read their reports, diffs, and events.

## What a run produces

Each run writes a folder under `.runtime-cache/codeflow/runs/<run_id>/`:

- `patch.diff`: the change the agent made, relative to the baseline commit.
- `reports/test_report.json`: each acceptance command, exit code, and logs.
- `reports/review_report.json`, `reports/evidence_report.json`.
- `manifest.json`: status, baseline commit, and a SHA-256 for each listed artifact.
- `events.jsonl` and `events.hashchain.jsonl`: the event log.

Gates that run on every task:

- **Diff gate**: changed files must sit inside `allowed_paths`.
- **Tool gate**: acceptance commands must match `policies/command_allowlist.json`.
- **Permission check**: contract permissions are capped at the role defaults
  in `policies/agent_registry.json`.

A failed gate stops the run and records why.

## Quickstart

Tested on macOS with git, [uv](https://docs.astral.sh/uv/), and Python 3.12.
The pinned dependencies do not build on Python 3.15 yet, so point bootstrap at
3.12. This path uses the mock runner, so it needs no API key.

```bash
git clone https://github.com/xiaojiou176-open/codeflow.git
cd codeflow

# 1. Create the Python environment (under ~/.cache/codeflow by default)
CODEFLOW_BOOTSTRAP_PYTHON=python3.12 bash scripts/bootstrap.sh python

# 2. Create runtime folders and install the repo's git hooks
bash scripts/run_orchestrator_cli.sh init

# 3. Run the sample contract with the mock runner
bash scripts/run_orchestrator_cli.sh run examples/quickstart/mock_contract.json --mock --follow

# 4. Check the run record
RUN_ID=$(ls -t .runtime-cache/codeflow/runs | head -1)
cat .runtime-cache/codeflow/runs/$RUN_ID/patch.diff
bash scripts/run_orchestrator_cli.sh replay $RUN_ID --verify

# 5. Turn the diff into a branch
git switch -c codeflow/$RUN_ID
git apply .runtime-cache/codeflow/runs/$RUN_ID/patch.diff
```

The run deletes its temporary worktree and branch when it finishes. The
diff stays in the run folder, which is why step 5 exists.

To use a real agent, set `runtime_options.runner` in the contract to `codex`
(requires a logged-in Codex CLI) or `claude` (requires `ANTHROPIC_API_KEY`).
See `.env.example` for provider settings.

### Optional: web dashboard

```bash
# Terminal 1: API on 127.0.0.1:10000
CODEFLOW_API_TOKEN=dev-token bash scripts/run_orchestrator_cli.sh serve --host 127.0.0.1 --port 10000

# Terminal 2: dashboard on 127.0.0.1:3100 (first run installs Node packages)
bash scripts/install_dashboard_deps.sh
cd apps/dashboard
CODEFLOW_API_TOKEN=dev-token NEXT_PUBLIC_CODEFLOW_API_BASE=http://127.0.0.1:10000 \
  ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3100
```

Open `http://127.0.0.1:3100/runs`. Known issue: some Run Detail panels load
from the browser without a token and show "unavailable"; the run list, status,
contract, and event timeline load.

## Data and network

Run records stay on your machine under `.runtime-cache/`. CodeFlow has no
hosted service. When you use a real runner, your prompts and code go to the
model provider you configured (OpenAI for Codex, Anthropic, or Google).

## Roadmap

| Item | Status |
|---|---|
| Web view of runs and replay (`apps/dashboard`, local) | Available, with the known issue above |
| One-command install | Planned |
| Shared run records for teams | Planned |

The local version is free and open source under the MIT License. A paid team
version (shared run records, access control, hosted execution) is planned and
does not exist yet.

## More

- [Orchestrator module](apps/orchestrator/README.md)
- [Documentation index](docs/README.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Support](SUPPORT.md)

Maintained by Terry Yu, Seattle. Website: <https://terryyu.cv/>.
Contact: hello@terryyu.cv.

## License

[MIT](LICENSE)
