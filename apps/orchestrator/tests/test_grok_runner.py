import json
from pathlib import Path

import pytest
from codeflow_orch.gates.tool_gate import validate_command
from codeflow_orch.runners.execution_adapter import GrokExecutionAdapter
from codeflow_orch.scheduler.scheduler_bridge_runtime import select_runner
from codeflow_orch.store.run_store import RunStore

ROOT = Path(__file__).resolve().parents[3]
SCHEMA = ROOT / "schemas/task_contract.v1.json"


def grok_task() -> dict:
    return json.loads((ROOT / "examples/quickstart/grok_task.json").read_text())


def test_grok_contract_invokes_cli_and_unknown_runner_is_rejected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    argv_log = tmp_path / "argv.txt"
    script = bin_dir / "grok"
    script.write_text(
        "#!/bin/sh\n"
        'printf \'%s\\n\' "$@" > "$GROK_ARGV_LOG"\n'
        "printf 'grok-saw-the-task\\n'\n",
        encoding="utf-8",
    )
    script.chmod(0o755)
    monkeypatch.setenv("PATH", str(bin_dir))
    monkeypatch.setenv("GROK_ARGV_LOG", str(argv_log))

    store = RunStore(runs_root=tmp_path / "runs")
    run_id = store.create_run("task_grok")
    monkeypatch.setenv("CODEFLOW_RUN_ID", run_id)

    worktree = tmp_path / "worktree"
    worktree.mkdir()
    monkeypatch.setenv("CODEFLOW_ALLOW_GROK_EXEC", "1")
    contract = grok_task()
    instruction = contract["inputs"]["spec"]

    runner = select_runner(contract, store)
    assert isinstance(runner, GrokExecutionAdapter)

    result = runner.run_contract(contract, worktree, SCHEMA, mock_mode=False)

    argv = argv_log.read_text(encoding="utf-8").splitlines()
    assert argv[:2] == ["--cwd", str(worktree)]
    assert argv[2] == "--prompt-file"
    prompt_path = Path(argv[3])
    assert prompt_path.is_relative_to(store.run_dir(run_id))
    assert prompt_path.read_text(encoding="utf-8") == instruction
    assert "grok-saw-the-task" in json.dumps(result)
    assert result["status"] == "SUCCESS"

    with pytest.raises(ValueError, match="unsupported runtime_options.runner"):
        select_runner({"runtime_options": {"runner": "not-a-runner"}}, store)


def test_grok_mock_mode_skips_the_cli(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    empty_bin = tmp_path / "empty-bin"
    empty_bin.mkdir()
    monkeypatch.setenv("PATH", str(empty_bin))

    store = RunStore(runs_root=tmp_path / "runs")
    run_id = store.create_run("task_grok_mock")
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    contract = {
        "task_id": "task_grok_mock",
        "run_id": run_id,
        "inputs": {"spec": "fix the widget"},
        "runtime_options": {"runner": "grok"},
    }

    result = select_runner(contract, store).run_contract(
        contract, worktree, tmp_path / "schema.json", mock_mode=True
    )

    assert result["status"] == "SUCCESS"
    assert not (store.run_dir(run_id) / "grok_prompt.txt").exists()


@pytest.mark.parametrize(
    "denial",
    ["disabled", "shell", "mcp_tools", "missing", "failed", "empty", "permission"],
)
def test_grok_reports_failed_runs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, denial: str
) -> None:
    store = RunStore(runs_root=tmp_path / "runs")
    monkeypatch.setenv("CODEFLOW_RUN_ID", store.create_run("task_grok"))
    monkeypatch.setenv("CODEFLOW_ALLOW_GROK_EXEC", "0" if denial == "disabled" else "1")
    monkeypatch.setenv("CODEFLOW_ALLOW_CODEX_EXEC", "1")
    monkeypatch.setenv("PATH", str(tmp_path))
    contract = grok_task()
    if denial == "shell":
        contract["tool_permissions"]["shell"] = "deny"
    if denial == "mcp_tools":
        contract["tool_permissions"]["mcp_tools"] = ["codex"]
    marker = tmp_path / "launched"
    if denial != "missing":
        script = tmp_path / "grok"
        rc = 7 if denial == "failed" else 0
        message = (
            "echo starting; echo 'permission required: Write' >&2"
            if denial == "permission"
            else ""
        )
        script.write_text(f"#!/bin/sh\n: > launched\n{message}\nexit {rc}\n")
        script.chmod(0o755)
    result = select_runner(contract, store).run_contract(contract, tmp_path, SCHEMA)
    assert result["status"] == "FAILED"
    assert marker.exists() == (denial in {"failed", "empty", "permission"})
    assert {
        "disabled": "CODEFLOW_ALLOW_GROK_EXEC",
        "shell": "denied",
        "mcp_tools": "not allowed",
        "missing": "not found",
        "failed": "7",
        "empty": "empty",
        "permission": "permission required",
    }[denial] in result["summary"]


def test_grok_runner_permission_does_not_authorize_a_test_command() -> None:
    cmd = "grok --cwd ."
    assert not validate_command(cmd, [], repo_root=ROOT, policy_pack="low")["ok"]
    assert validate_command(
        cmd, [], repo_root=ROOT, policy_pack="low", runner_launch=True
    )["ok"]
    assert not validate_command(
        cmd, ["grok"], repo_root=ROOT, policy_pack="low", runner_launch=True
    )["ok"]


def test_grok_timeout_preserves_partial_diagnostics(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = RunStore(runs_root=tmp_path / "runs")
    monkeypatch.setenv("CODEFLOW_RUN_ID", store.create_run("task_grok"))
    monkeypatch.setenv("CODEFLOW_ALLOW_GROK_EXEC", "1")
    monkeypatch.setenv("PATH", str(tmp_path))
    script = tmp_path / "grok"
    script.write_text(
        "#!/bin/sh\necho partial-output\necho diagnostic >&2\nexec /bin/sleep 5\n"
    )
    script.chmod(0o755)
    contract = grok_task()
    contract["timeout_retry"]["timeout_sec"] = 1
    result = select_runner(contract, store).run_contract(contract, tmp_path, SCHEMA)
    assert result["status"] == "FAILED"
    assert "timeout" in result["summary"]
    assert result["evidence_refs"]["stdout"] == "partial-output\n"
    assert result["evidence_refs"]["stderr"] == "diagnostic\n"


def test_grok_rejects_symlinked_write_target(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = RunStore(runs_root=tmp_path / "runs")
    monkeypatch.setenv("CODEFLOW_RUN_ID", store.create_run("task_grok"))
    monkeypatch.setenv("CODEFLOW_ALLOW_GROK_EXEC", "1")
    monkeypatch.setenv("PATH", str(tmp_path))
    script = tmp_path / "grok"
    script.write_text("#!/bin/sh\necho unexpected\n")
    script.chmod(0o755)
    worktree = tmp_path / "worktree"
    worktree.mkdir()
    (worktree / "docs").symlink_to(tmp_path, target_is_directory=True)
    contract = grok_task()
    result = select_runner(contract, store).run_contract(contract, worktree, SCHEMA)
    assert result["status"] == "FAILED"
    assert result["summary"] == "invalid Grok write path"
