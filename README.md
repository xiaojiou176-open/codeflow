# CodeFlow

CodeFlow runs Codex on a task file, in a separate git worktree, so I can leave it alone and review the result later.

You write the task file (JSON): what to do, which paths the agent may change, and which command has to pass. CodeFlow runs the agent, fails the run if it changed anything else, and then runs your command. When a run succeeds you have a branch with the change, a `patch.diff`, the test output and the logs.

It's for people who already use coding agents and don't want to sit and watch long tasks.

## Try it without an API key

The mock runner calls no model. It writes one small placeholder file, so you can see the whole flow.

You need git, [uv](https://docs.astral.sh/uv/) and Python 3.11, 3.12 or 3.13. Bootstrap picks one of those even if your default `python3` is newer, and tells you what to install if there is none. Tested on macOS.

```bash
git clone https://github.com/xiaojiou176-open/codeflow.git
cd codeflow
bash scripts/bootstrap.sh python
bash scripts/run_orchestrator_cli.sh init
bash scripts/run_orchestrator_cli.sh run examples/quickstart/mock_contract.json --mock --follow
```

It ends with `status=SUCCESS` and the name of the branch. `init` creates the runtime folders and installs this repo's git hooks.

Look at what you got:

```bash
RUN_ID=$(ls -t .runtime-cache/codeflow/runs | head -1)
git log --oneline -2 codeflow-run-$RUN_ID-quickstart_mock_hello
cat .runtime-cache/codeflow/runs/$RUN_ID/patch.diff
bash scripts/run_orchestrator_cli.sh replay $RUN_ID --verify
```

`replay --verify` checks the run's files against the hashes recorded when it finished.

## Run it with Codex

Install the [Codex CLI](https://github.com/openai/codex) and log in. This run uses your Codex quota.

```bash
CODEFLOW_ALLOW_CODEX_EXEC=1 CODEFLOW_CODEX_HOME="${CODEX_HOME:-$HOME/.codex}" \
  bash scripts/run_orchestrator_cli.sh run examples/quickstart/codex_task.json --runner codex --follow
```

CodeFlow calls `codex exec` inside the worktree. I tested it with codex-cli 0.180.0.

- `CODEFLOW_ALLOW_CODEX_EXEC=1` allows CodeFlow to start the Codex CLI.
- `CODEFLOW_CODEX_HOME` picks which Codex login to use.

To write your own task, copy `examples/quickstart/codex_task.json` and change `inputs.spec` (what to do), `allowed_paths` and `acceptance_tests`. A test command has to be on the list in `policies/command_allowlist.json`. It runs in the new worktree, so files git doesn't track, such as `node_modules`, aren't there.

## What CodeFlow checks

- Changed files have to be inside `allowed_paths`, or the run fails.
- The test commands have to be on the allowlist and pass.
- The file permission in the task file becomes Codex's `--sandbox` setting.

It does not check the commands Codex runs inside its sandbox. Web search, MCP servers and network settings come from your own Codex config, even if the task file says `"network": "deny"`.

## What a run leaves behind

A successful run keeps its branch, `codeflow-run-<run id>-<task id>`, with one commit holding the changes that passed the path check. Delete branches you don't want with `git branch -D`. A failed run deletes its branch.

The run folder is `.runtime-cache/codeflow/runs/<run id>/`:

- `patch.diff`: the change
- `reports/test_report.json`: each test command, its exit code and output
- `reports/review_report.json`: the final check
- `manifest.json`: status, starting commit and a SHA-256 for each listed file
- `events.jsonl`: the logs

## Dashboard

A local web page for looking at past runs. It needs Node 20 or newer and pnpm.

```bash
# terminal 1: API on 127.0.0.1:10000
CODEFLOW_API_TOKEN=dev-token bash scripts/run_orchestrator_cli.sh serve --host 127.0.0.1 --port 10000

# terminal 2: dashboard on 127.0.0.1:3100
bash scripts/install_dashboard_deps.sh
cd apps/dashboard
CODEFLOW_API_TOKEN=dev-token NEXT_PUBLIC_CODEFLOW_API_BASE=http://127.0.0.1:10000 \
  ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3100
```

Open `http://127.0.0.1:3100/runs`.

The browser never gets the token; the dashboard server adds it. Keep `--hostname 127.0.0.1`, because anyone who can reach this port can use the token. The Approvals page and the `Compare` button also need `NEXT_PUBLIC_CODEFLOW_OPERATOR_ROLE=OWNER` in terminal 2. `next dev` rewrites `apps/dashboard/AGENTS.md` and `next-env.d.ts`; `git checkout` puts them back.

## Your data

Run records stay on your machine under `.runtime-cache/`. With the Codex runner, your task and code go to OpenAI.

The CLI scripts read `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `GEMINI_API_KEY` from your shell profile when they aren't set. `CODEFLOW_DISABLE_ZSH_ENV_FALLBACK=1` turns that off.

## Code

- `apps/orchestrator/`: the Python CLI and API
- `apps/dashboard/`: the web page
- `apps/desktop/`: a Tauri desktop app
- `policies/`, `schemas/`, `contracts/`: rules, JSON schemas and example task files
- `examples/`: the quickstart task files and configs for coding agents

There are other runners in `apps/orchestrator/src/codeflow_orch/runners/` that call models with your own API key. This page only covers Codex and the mock runner.

The words used here are defined in [docs/GLOSSARY.md](docs/GLOSSARY.md).

## What's next

In the next six months I want to get to:

- installing with one command
- every dashboard page in plain words and loading fully
- run history that a team can share

The local version is free and open source under the MIT License. Later I plan to charge for a team version with shared history, access control and hosted runs. It doesn't exist yet.

## More

[Orchestrator](apps/orchestrator/README.md) · [Docs](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Support](SUPPORT.md)

I'm Terry Yu, in Seattle. <https://terryyu.cv/> · founder@terryyu.cv

[MIT License](LICENSE)
