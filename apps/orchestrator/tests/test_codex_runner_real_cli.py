"""Behaviour of the non-mock codex path against a fake `codex` executable that acts like codex-cli 0.180."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
from codeflow_orch.runners import codex_runner as codex_mod
from codeflow_orch.scheduler import policy_pipeline
from codeflow_orch.scheduler import scheduler as sched
from codeflow_orch.store.run_store import RunStore

_REPO_ROOT = Path(__file__).resolve().parents[3]

_FAKE_CODEX = """#!/usr/bin/env python3
import json, os, stat, sys

args = sys.argv[1:]
with open(os.environ["FAKE_CODEX_CALL"], "w", encoding="utf-8") as handle:
    json.dump({"argv": args, "stdin_is_pipe": stat.S_ISFIFO(os.fstat(0).st_mode), "stdin": sys.stdin.read()}, handle)

target = os.environ.get("FAKE_CODEX_WRITE")
if target:
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "w", encoding="utf-8") as handle:
        handle.write("hello from codex\\n")

text = "Done. I wrote the file."  # real codex answers in prose unless a schema is given
if "--output-schema" in args:
    schema = json.load(open(args[args.index("--output-schema") + 1], encoding="utf-8"))
    strict = sorted(schema["required"]) == sorted(schema["properties"]) and schema["additionalProperties"] is False
    if not strict:
        print(json.dumps({"type": "turn.failed", "error": {"message": "invalid_json_schema"}}))
        sys.exit(1)
    text = json.dumps({"status": os.environ.get("FAKE_CODEX_STATUS", "SUCCESS"), "summary": "wrote the file"})

for event in (
    {"type": "thread.started", "thread_id": "thread-fake-1"},
    {"type": "turn.started"},
    {"type": "item.completed", "item": {"id": "item_0", "type": "agent_message", "text": text}},
    {"type": "turn.completed", "usage": {"input_tokens": 1, "output_tokens": 1}},
):
    print(json.dumps(event))
"""


class _NoopValidator:
    def __init__(self, schema_root: Path | None = None) -> None:
        self.schema_root = schema_root

    def validate_contract(self, contract: dict) -> None:
        return None


def _contract(thread_id: str = "", spec: str = "write the file") -> dict:
    return {
        "task_id": "task-real-cli",
        "assigned_agent": {"role": "WORKER", "agent_id": "agent-1", "codex_thread_id": thread_id},
        "inputs": {"spec": spec},
        "tool_permissions": {"filesystem": "workspace-write", "shell": "never", "network": "deny", "mcp_tools": ["codex"]},
    }


def _install_fake_codex(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    fake = tmp_path / "bin" / "codex"
    fake.parent.mkdir()
    fake.write_text(_FAKE_CODEX, encoding="utf-8")
    fake.chmod(0o755)
    monkeypatch.setenv("PATH", f"{fake.parent}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("FAKE_CODEX_CALL", str(tmp_path / "call.json"))
    monkeypatch.setenv("CODEFLOW_ALLOW_CODEX_EXEC", "1")
    for name in ("CODEFLOW_CODEX_USE_OUTPUT_SCHEMA", "CODEFLOW_CODEX_PROFILE", "CODEFLOW_CODEX_PROFILE_POOL", "CODEFLOW_CODEX_MODEL"):
        monkeypatch.delenv(name, raising=False)


def _run(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, contract: dict) -> tuple[dict, dict, Path]:
    _install_fake_codex(monkeypatch, tmp_path)
    monkeypatch.setattr(codex_mod, "ContractValidator", _NoopValidator)

    store = RunStore(runs_root=tmp_path / "runs")
    run_id = store.create_run("task-real-cli")
    monkeypatch.setenv("CODEFLOW_RUN_ID", run_id)
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    schema_path = _REPO_ROOT / "schemas" / "task_result.v1.json"

    result = codex_mod.CodexRunner(store).run_contract(contract, worktree, schema_path, mock_mode=False)
    call = json.loads((tmp_path / "call.json").read_text(encoding="utf-8"))
    return result, call, tmp_path / "runs" / run_id


def test_codex_final_message_becomes_the_task_result(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    result, call, run_dir = _run(monkeypatch, tmp_path, _contract())

    assert result["status"] == "SUCCESS", result
    assert result["summary"] == "wrote the file"
    assert result["evidence_refs"]["codex_thread_id"] == "thread-fake-1"
    assert call["stdin_is_pipe"] is False and call["stdin"] == ""
    assert call["argv"][:4] == ["exec", "--sandbox", "workspace-write", "--json"]
    assert call["argv"][-2:] == ["--", "write the file"]
    assert (run_dir / "artifacts" / "codex_output_schema.json").is_file()


def test_codex_reported_block_is_not_success(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("FAKE_CODEX_STATUS", "BLOCKED")
    result, _call, _run_dir = _run(monkeypatch, tmp_path, _contract())

    assert result["status"] == "BLOCKED"


def test_codex_resume_puts_sandbox_before_the_subcommand(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    result, call, _run_dir = _run(monkeypatch, tmp_path, _contract(thread_id="thread-old"))

    assert result["status"] == "SUCCESS", result
    assert call["argv"][:6] == ["exec", "--sandbox", "workspace-write", "resume", "thread-old", "--json"]


def test_codex_instruction_starting_with_dash_is_passed_as_the_prompt(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    result, call, _run_dir = _run(monkeypatch, tmp_path, _contract(spec="- write the file"))

    assert result["status"] == "SUCCESS", result
    assert call["argv"][-2:] == ["--", "- write the file"]


def test_codex_home_override_beats_registry_role_home(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    role_home = tmp_path / "role-home"
    owner_home = tmp_path / "owner home"
    role_home.mkdir()
    owner_home.mkdir()
    entry = {"codex_home": str(role_home)}

    monkeypatch.delenv("CODEFLOW_CODEX_HOME", raising=False)
    assert policy_pipeline.resolve_codex_home(entry, tmp_path) == (str(role_home), "")

    monkeypatch.setenv("CODEFLOW_CODEX_HOME", str(owner_home))
    assert policy_pipeline.resolve_codex_home(entry, tmp_path) == (str(owner_home), "")

    monkeypatch.setenv("CODEFLOW_CODEX_HOME", str(tmp_path / "missing"))
    home, error = policy_pipeline.resolve_codex_home(entry, tmp_path)
    assert home is None and "codex_home not found" in error


def _run_codex_task_in_new_repo(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, writes: str) -> tuple[Path, str, dict, Path]:
    """Run a whole non-mock task in a fresh repo; the fake codex writes the file `writes`."""
    repo = tmp_path / "repo"
    shutil.copytree(_REPO_ROOT / "policies", repo / "policies")
    for cmd in (
        ["git", "init"],
        ["git", "config", "user.email", "test@example.com"],
        ["git", "config", "user.name", "tester"],
        ["git", "add", "policies"],
        ["git", "commit", "-m", "init"],
    ):
        subprocess.run(cmd, cwd=repo, check=True, capture_output=True)
    owner_home = tmp_path / "owner home"
    owner_home.mkdir()

    _install_fake_codex(monkeypatch, tmp_path)
    monkeypatch.chdir(repo)
    for name in ("CODEFLOW_RUNS_ROOT", "CODEFLOW_DIAGNOSTIC_RUNS_ROOT"):
        monkeypatch.delenv(name, raising=False)
    # Treat the temporary repo as the checkout, with schemas from the real one.
    monkeypatch.setenv("CODEFLOW_REPO_ROOT", str(repo))
    monkeypatch.setenv("CODEFLOW_SCHEMA_ROOT", str(_REPO_ROOT / "schemas"))
    for name in ("CODEFLOW_RUNTIME_ROOT", "CODEFLOW_WORKTREE_ROOT", "CODEFLOW_LOGS_ROOT"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CODEFLOW_RUNNER", "codex")
    monkeypatch.setenv("CODEFLOW_CODEX_HOME", str(owner_home))
    monkeypatch.setenv("FAKE_CODEX_WRITE", writes)
    monkeypatch.setattr(sched, "ensure_tracing", lambda: {"enabled": True})
    monkeypatch.setattr(sched, "check_schema_registry", lambda *_args, **_kwargs: {"status": "ok"})

    contract = {
        **_contract(),
        "owner_agent": {"role": "WORKER", "agent_id": "agent-1", "codex_thread_id": ""},
        "inputs": {"spec": "write the file", "artifacts": []},
        "required_outputs": [{"name": "docs/demo/hello.txt", "type": "file", "acceptance": "ok"}],
        "allowed_paths": ["docs/demo"],
        "forbidden_actions": [],
        "acceptance_tests": [
            {"name": "hello", "cmd": 'git grep --untracked -q "hello from codex" -- docs/demo/hello.txt', "must_pass": True}
        ],
        "mcp_tool_set": ["01-filesystem"],
        "timeout_retry": {"timeout_sec": 60, "max_retries": 0, "retry_backoff_sec": 0},
        "rollback": {"strategy": "worktree_drop", "baseline_ref": "HEAD"},
        "evidence_links": [],
        "log_refs": {"run_id": "", "paths": {}},
    }
    contract_path = tmp_path / "task.json"
    contract_path.write_text(json.dumps(contract), encoding="utf-8")

    run_id = sched.Orchestrator(repo).execute_task(contract_path, mock_mode=False)

    # A real codex run is stored where `run`, `replay` and the dashboard look.
    run_dir = repo / ".runtime-cache" / "codeflow" / "runs" / run_id
    manifest = json.loads((run_dir / "manifest.json").read_text(encoding="utf-8"))
    return repo, run_id, manifest, owner_home


def test_non_mock_codex_run_succeeds_end_to_end_with_default_runs_root(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    repo, run_id, manifest, owner_home = _run_codex_task_in_new_repo(monkeypatch, tmp_path, "docs/demo/hello.txt")

    run_dir = repo / ".runtime-cache" / "codeflow" / "runs" / run_id
    assert manifest["status"] == "SUCCESS", manifest.get("failure_reason")
    events = [json.loads(line) for line in (run_dir / "events.jsonl").read_text(encoding="utf-8").splitlines()]
    bound = [event["meta"]["codex_home"] for event in events if event.get("event") == "CODEX_HOME_BOUND"]
    assert bound == [str(owner_home)]
    branch_file = subprocess.run(
        ["git", "show", f"codeflow-run-{run_id}-task-real-cli:docs/demo/hello.txt"],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
    )
    assert branch_file.stdout == "hello from codex\n"


def test_codex_change_outside_allowed_paths_fails_and_keeps_no_branch(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    repo, run_id, manifest, _owner_home = _run_codex_task_in_new_repo(monkeypatch, tmp_path, "elsewhere/oops.txt")

    assert manifest["status"] == "FAILURE"
    assert manifest["failure_reason"] == "diff gate violation"
    branches = subprocess.run(
        ["git", "branch", "--list", "codeflow-run-*"], cwd=repo, check=True, capture_output=True, text=True
    )
    assert branches.stdout == ""
