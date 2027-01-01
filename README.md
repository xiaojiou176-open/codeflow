# CodeFlow

CodeFlow runs Codex in a separate Git worktree. You can also [run a task with Grok Build](#run-it-with-grok) in its own worktree.

A task file tells the agent what to do and lists the paths it may change and the tests to run. After a successful run, review the branch, patch, test output and logs.

CodeFlow is for individual developers and small teams already using coding agents.

## Quickstart

Try it without an API key. The mock runner calls no model. It writes one small placeholder file, so you can see the whole flow.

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

To check the recorded hashes for the task file, patch, changed-file list, review report and test report, add `--strict` to `replay --verify`.

## Run it with Codex

Install the [Codex CLI](https://github.com/openai/codex) and log in. This run uses your Codex quota.

```bash
CODEFLOW_ALLOW_CODEX_EXEC=1 CODEFLOW_CODEX_HOME="${CODEX_HOME:-$HOME/.codex}" \
  bash scripts/run_orchestrator_cli.sh run examples/quickstart/codex_task.json --runner codex --follow
```

CodeFlow calls `codex exec` inside the worktree. An earlier version of this example ran with codex-cli 0.180.0. The current check compares every byte of `docs/demo/hello.txt` with [the expected line](examples/quickstart/hello.expected), including the final newline.

- `CODEFLOW_ALLOW_CODEX_EXEC=1` allows CodeFlow to start the Codex CLI.
- `CODEFLOW_CODEX_HOME` picks which Codex login to use.

To write your own task, copy `examples/quickstart/codex_task.json` and change `inputs.spec` (what to do), `allowed_paths`, `required_outputs` and `acceptance_tests`. If you change the expected content, update the reference file or replace the comparison command. A test command has to be on the list in `policies/command_allowlist.json`. It runs in the new worktree, so files git doesn't track, such as `node_modules`, aren't there.

## Run it with Grok

Install the Grok Build CLI and sign in. Check that `grok` is on your PATH. This example uses your Grok account and quota.

```bash
CODEFLOW_ALLOW_GROK_EXEC=1 bash scripts/run_orchestrator_cli.sh run examples/quickstart/grok_task.json --follow
```

The [task file](examples/quickstart/grok_task.json) selects `runtime_options.runner = "grok"` and lists `grok` in `tool_permissions.mcp_tools`. Grok writes one file. CodeFlow compares it byte for byte with [the expected output](examples/quickstart/grok.expected).

The runner uses Grok CLI tool permissions. It disables shell commands, web search, MCP tools and subagents. For workspace writes it requests Edit and Write access to the listed files. CodeFlow checks the resulting diff before running the acceptance tests. Use a trusted checkout and review the task file before enabling execution.

## What CodeFlow checks

- Before running tests, CodeFlow checks the paths in the Git diff and the untracked files it collects against `allowed_paths`. Git-ignored untracked files and some internal files are excluded.
- Test commands must be on the allowlist. Required tests must pass.
- The file permission in the task file becomes Codex's `--sandbox` setting.

It does not check the commands Codex runs inside its sandbox. Web search, MCP servers and network settings come from your own Codex config, even if the task file says `"network": "deny"`.

## What a run leaves behind

A successful run keeps `codeflow-run-<run id>-<task id>`. If the reviewed tree differs from the starting commit, the branch has one new commit with those changes. Otherwise it points to the starting commit. The patch describes the same changes. Files written later by test commands are excluded.

A failed run drops its branch. If CodeFlow cannot save the result branch, the CLI exits with an error. Review `patch.diff` before applying it to a clean checkout of the starting commit.

The run folder is `.runtime-cache/codeflow/runs/<run id>/`:

- `patch.diff`: the change
- `reports/test_report.json`: each test command, its exit code and output
- `reports/review_report.json`: the final check
- `manifest.json`: status, starting and delivered commits on success, and hashes for the listed files
- `events.jsonl`: the logs

## Dashboard

A local web page for looking at past runs. It needs Node 20 or newer and pnpm.

```bash
# terminal 1: API on 127.0.0.1:10000
CODEFLOW_API_TOKEN=dev-token bash scripts/run_orchestrator_cli.sh serve --host 127.0.0.1 --port 10000

# terminal 2: dashboard on 127.0.0.1:3100
bash scripts/install_dashboard_deps.sh
cd apps/dashboard
CODEFLOW_API_TOKEN=dev-token CODEFLOW_API_BASE=http://127.0.0.1:10000 \
  ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3100
```

Open `http://127.0.0.1:3100/runs`.

The dashboard server adds the API token. By default the proxy allows only requests to read run records. To compare two saved runs, set `CODEFLOW_DASHBOARD_OPERATOR_ROLE=OWNER` on the dashboard server in terminal 2 and restart it. This enables writes for anyone who can reach that dashboard. Keep it on `127.0.0.1`.

`next dev` may update `apps/dashboard/AGENTS.md`, `next-env.d.ts` and `tsconfig.json`. Check your working tree before committing.

## Your data

By default, CodeFlow stores run records locally under `.runtime-cache/`. With the Codex runner, your task and code go to OpenAI. The Grok runner sends task instructions and code read by the CLI to xAI.

The CLI scripts read `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `GEMINI_API_KEY` from your shell profile when they aren't set. `CODEFLOW_DISABLE_ZSH_ENV_FALLBACK=1` turns that off.

## Code

- `apps/orchestrator/`: the Python CLI and API
- `apps/dashboard/`: the web page
- `apps/desktop/`: a Tauri desktop app
- `policies/`, `schemas/`, `contracts/`: rules, JSON schemas and example task files
- `examples/`: the quickstart task files and configs for coding agents

There are other runners in `apps/orchestrator/src/codeflow_orch/runners/` that call models with your own API key. This page covers Codex, Grok and the mock runner.

The words used here are defined in [docs/GLOSSARY.md](docs/GLOSSARY.md).

## Available today

- Review past runs, changes, test results and logs in the local dashboard.
- Verify saved run files from the CLI.

## Planned for the next six months

- Install CodeFlow with one command.
- Follow a run and replay it from the dashboard.
- Share run history with a team.

The local version is free under the MIT License. A paid team version with shared history, access controls and hosted runs is planned.

## Public Collaboration Files

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Support](SUPPORT.md)

## More

[Orchestrator](apps/orchestrator/README.md) · [Docs](docs/README.md)

Terry Yu · Founder · Seattle · <https://terryyu.cv/>

[MIT License](LICENSE)

This project is tested with BrowserStack.
