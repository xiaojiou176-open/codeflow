import json
from pathlib import Path

import pytest

from codeflow_orch.runners.execution_adapter import GrokExecutionAdapter
from codeflow_orch.scheduler.scheduler_bridge_runtime import select_runner
from codeflow_orch.store.run_store import RunStore


def test_grok_contract_invokes_cli_and_unknown_runner_is_rejected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    argv_log = tmp_path / "argv.txt"
    script = bin_dir / "grok"
    script.write_text(
        "#!/bin/sh\n"
        "printf '%s\\n' \"$@\" > \"$GROK_ARGV_LOG\"\n"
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
    schema_path = tmp_path / "schema.json"
    instruction = "fix the widget"
    contract = {
        "task_id": "task_grok",
        "run_id": run_id,
        "inputs": {"spec": instruction},
        "runtime_options": {"runner": "grok"},
    }

    runner = select_runner(contract, store)
    assert isinstance(runner, GrokExecutionAdapter)

    result = runner.run_contract(contract, worktree, schema_path, mock_mode=False)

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


def test_grok_mock_mode_skips_the_cli(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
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
