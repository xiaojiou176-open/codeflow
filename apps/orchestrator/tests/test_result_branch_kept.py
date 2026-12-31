"""A successful run keeps its branch with the agent's changes committed; a failed run does not."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
from typer.testing import CliRunner

from codeflow_orch.cli import app
from codeflow_orch.runners.agents_runner import AgentsRunner

from codeflow_orch import cli_command_helpers
from codeflow_orch.scheduler import scheduler_bridge_finalize as bridge_finalize
from codeflow_orch.store.run_store import RunStore
from codeflow_orch.worktrees import manager as worktree_manager


def _git(args: list[str], cwd: Path) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def _branch_exists(repo: Path, branch: str) -> bool:
    result = subprocess.run(
        ["git", "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}"],
        cwd=repo,
        capture_output=True,
        text=True,
    )
    return result.returncode == 0


@pytest.fixture()
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    # Isolate from the developer's global git config so the identity fallback is exercised.
    empty_config = tmp_path / "empty.gitconfig"
    empty_config.write_text("", encoding="utf-8")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(empty_config))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    root = tmp_path / "repo"
    root.mkdir()
    _git(["init", "-q"], root)
    (root / "README.md").write_text("hello\n", encoding="utf-8")
    _git(["add", "README.md"], root)
    _git(["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init"], root)
    monkeypatch.setenv("CODEFLOW_WORKTREE_ROOT", str(tmp_path / "worktrees"))
    monkeypatch.chdir(root)
    return root


def _agent_edits(worktree: Path) -> None:
    (worktree / "docs").mkdir()
    (worktree / "docs" / "hello.txt").write_text("from the agent\n", encoding="utf-8")
    (worktree / "README.md").write_text("hello\nedited\n", encoding="utf-8")
    (worktree / "mock_output.txt").write_text("runner scratch\n", encoding="utf-8")


def _snapshot(worktree: Path) -> dict[str, Any]:
    """What the pipeline records after the diff gate passes."""
    changed = ["README.md", "docs/hello.txt"]
    baseline = _git(["rev-parse", "HEAD"], worktree)
    tree = worktree_manager.snapshot_changes(worktree, changed, baseline)
    return {"ok": True, "changed_files": changed, "result_tree": tree}


def test_kept_branch_holds_the_reviewed_changes_only(repo: Path) -> None:
    baseline = _git(["rev-parse", "HEAD"], repo)
    worktree = worktree_manager.create_worktree("run-1", "task-1", baseline)
    _agent_edits(worktree)
    gate = _snapshot(worktree)
    # Written by an acceptance test after the diff was reviewed.
    (worktree / "coverage.log").write_text("test output\n", encoding="utf-8")
    (worktree / "docs" / "hello.txt").write_text("rewritten by a test\n", encoding="utf-8")

    branch = worktree_manager.branch_name("run-1", "task-1")
    head = worktree_manager.commit_snapshot(worktree, branch, gate["result_tree"], "codeflow: task-1 (run run-1)", baseline)
    worktree_manager.remove_worktree("run-1", "task-1", keep_branch=True)

    assert not worktree.exists()
    assert _git(["rev-parse", branch], repo) == head
    assert _git(["rev-parse", f"{branch}~1"], repo) == baseline
    committed = _git(["diff", "--name-only", baseline, branch], repo).splitlines()
    assert sorted(committed) == ["README.md", "docs/hello.txt"]
    assert _git(["show", f"{branch}:docs/hello.txt"], repo) == "from the agent"
    assert _git(["log", "-1", "--format=%an <%ae>", branch], repo) == "CodeFlow <codeflow@localhost>"
    # The user's own checkout is untouched.
    assert _git(["rev-parse", "HEAD"], repo) == baseline
    assert _git(["status", "--porcelain"], repo) == ""


def test_snapshot_keeps_deletions_and_odd_file_names(repo: Path) -> None:
    baseline = _git(["rev-parse", "HEAD"], repo)
    worktree = worktree_manager.create_worktree("run-3", "task-3", baseline)
    (worktree / "README.md").unlink()
    (worktree / "a file*.txt").write_text("x\n", encoding="utf-8")

    tree = worktree_manager.snapshot_changes(worktree, ["README.md", "a file*.txt"], baseline)

    assert _git(["ls-tree", "--name-only", tree], repo).splitlines() == ["a file*.txt"]


def test_commit_with_no_changes_keeps_branch_at_baseline(repo: Path) -> None:
    baseline = _git(["rev-parse", "HEAD"], repo)
    worktree = worktree_manager.create_worktree("run-2", "task-2", baseline)
    tree = worktree_manager.snapshot_changes(worktree, [], baseline)
    branch = worktree_manager.branch_name("run-2", "task-2")

    assert worktree_manager.commit_snapshot(worktree, branch, tree, "noop", baseline) == baseline
    with pytest.raises(RuntimeError, match="missing reviewed tree"):
        worktree_manager.commit_snapshot(worktree, branch, "", "noop", baseline)


def _finalize(
    store: RunStore,
    run_id: str,
    task_id: str,
    worktree: Path,
    status: str,
    diff_gate_result: dict[str, Any] | None = None,
) -> None:
    bridge_finalize.finalize_execute_task_run(
        store=store,
        run_id=run_id,
        task_id=task_id,
        locked=False,
        allowed_paths=[],
        worktree_path=worktree,
        status=status,
        failure_reason="" if status == "SUCCESS" else "gate failed",
        manifest={"run_id": run_id, "task_id": task_id, "status": "RUNNING"},
        attempt=1,
        start_ts="2026-12-30T00:00:00Z",
        tests_result=None,
        test_report=None,
        review_report=None,
        policy_gate_result=None,
        integrated_gate=None,
        network_gate=None,
        mcp_gate=None,
        sampling_gate=None,
        tool_gate=None,
        human_approval_required=False,
        human_approved=None,
        contract={},
        runner_summary="",
        diff_gate_result=diff_gate_result,
        review_gate_result=None,
        baseline_ref=_git(["rev-parse", "HEAD"], worktree),
        head_ref="head",
        search_request=None,
        tamper_request=None,
        task_result=None,
    )


def _events(store: RunStore, run_id: str) -> list[dict[str, Any]]:
    lines = store.events_path(run_id).read_text(encoding="utf-8").splitlines()
    return [json.loads(line) for line in lines if line.strip()]


def _fake_finalize_run(final_status: str):
    def _inner(**kwargs: Any) -> None:
        kwargs["manifest"]["status"] = final_status

    return _inner


@pytest.mark.parametrize(
    ("status", "final_status", "kept"),
    [
        ("SUCCESS", "SUCCESS", True),
        ("SUCCESS", "FAILURE", False),  # a late check failed the run after the commit
        ("FAILURE", "FAILURE", False),
    ],
)
def test_finalize_keeps_branch_only_for_successful_runs(
    repo: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    status: str,
    final_status: str,
    kept: bool,
) -> None:
    store = RunStore(runs_root=tmp_path / "runs")
    task_id = "task-finalize"
    run_id = store.create_run(task_id)
    worktree = worktree_manager.create_worktree(run_id, task_id, _git(["rev-parse", "HEAD"], repo))
    _agent_edits(worktree)
    monkeypatch.setattr(bridge_finalize, "finalize_run", _fake_finalize_run(final_status))

    _finalize(store, run_id, task_id, worktree, status, _snapshot(worktree))

    branch = worktree_manager.branch_name(run_id, task_id)
    assert not worktree.exists()
    assert _branch_exists(repo, branch) is kept
    names = [event.get("event") for event in _events(store, run_id)]
    if kept:
        assert "RESULT_BRANCH_KEPT" in names
        assert "docs/hello.txt" in _git(["show", "--name-only", "--format=", branch], repo)
    elif status == "SUCCESS":
        assert "RESULT_BRANCH_DROPPED" in names
    else:
        assert "RESULT_BRANCH_KEPT" not in names
    assert "SCHEMA_DRIFT_DETECTED" not in names


@pytest.mark.parametrize("scenario", [
    "staged", "agent_commit", "test_commit", "empty", "snapshot_error", "missing_tree", "commit_error", "wrong_ref",
])
def test_cli_delivers_reviewed_tree_or_recoverable_patch(
    repo: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, scenario: str,
) -> None:
    root = Path(__file__).resolve().parents[3]
    runtime = tmp_path / "runtime"
    for key, path in {
        "CODEFLOW_RUNTIME_ROOT": runtime,
        "CODEFLOW_RUNS_ROOT": runtime / "runs",
        "CODEFLOW_SCHEMA_ROOT": root / "schemas",
        "CODEFLOW_AGENT_REGISTRY": root / "policies/agent_registry.json",
        "CODEFLOW_CONTRACT_ROOT": runtime / "contracts",
    }.items():
        monkeypatch.setenv(key, str(path))
    for key, value in [("user.name", "Tester"), ("user.email", "test@example.com")]:
        _git(["config", key, value], repo)
    (repo / "policies").mkdir()
    (repo / "policies/command_allowlist.json").write_bytes((root / "policies/command_allowlist.json").read_bytes())
    _git(["add", "policies"], repo)
    _git(["commit", "-m", "allow test commands"], repo)
    baseline = _git(["rev-parse", "HEAD"], repo)
    _git(["branch", "start-here"], repo)
    _git(["commit", "--allow-empty", "-m", "unrelated checkout"], repo)
    contract = json.loads((root / "examples/quickstart/mock_contract.json").read_text())
    contract["rollback"]["baseline_ref"] = "start-here"
    contract["allowed_paths"].append("README.md")
    if scenario == "empty":
        contract["audit_only"] = True
        contract["tool_permissions"]["filesystem"] = "read-only"
        contract["acceptance_tests"][0]["cmd"] = "git grep -q hello -- README.md"
    if scenario == "test_commit":
        contract["acceptance_tests"][0]["cmd"] = "git commit --allow-empty -m test"
    task = tmp_path / "task.json"
    task.write_text(json.dumps(contract))

    original = AgentsRunner.run_contract

    def run_agent(self, contract, worktree_path, *args, **kwargs):
        outcome = original(self, contract, worktree_path, *args, **kwargs)
        assert _git(["rev-parse", "HEAD"], worktree_path) == baseline
        if scenario != "empty":
            (worktree_path / "README.md").write_bytes(b"staged edit\r\n")
            _git(["add", "README.md"], worktree_path)
            if scenario == "agent_commit":
                _git(["commit", "-m", "agent"], worktree_path)
            if scenario == "test_commit":
                # The acceptance command commits the staged change and a test-only file.
                (worktree_path / "mock_output.txt").write_text("test scratch")
                _git(["add", "mock_output.txt"], worktree_path)
        return outcome

    monkeypatch.setattr(AgentsRunner, "run_contract", run_agent)

    def fail(*args, **kwargs):
        raise RuntimeError(scenario)

    if scenario == "snapshot_error":
        monkeypatch.setattr(worktree_manager, "snapshot_changes", fail)
    elif scenario == "missing_tree":
        monkeypatch.setattr(worktree_manager, "snapshot_changes", lambda *args: "")
    elif scenario == "commit_error":
        monkeypatch.setattr(worktree_manager, "commit_snapshot", fail)
    elif scenario == "wrong_ref":
        monkeypatch.setattr(worktree_manager, "commit_snapshot", lambda *args: "0" * 40)

    args = ["run", str(task), "--mock", "--runner", "agents"]
    if scenario == "commit_error":
        args.append("--follow")
    result = CliRunner().invoke(app, args)
    assert "run_id=" in result.output, (result.output, result.exception)
    run_id = next(line[7:] for line in result.output.splitlines() if line.startswith("run_id="))
    run = runtime / "runs" / run_id
    manifest = json.loads((run / "manifest.json").read_text())
    task_result = json.loads((run / "reports/task_result.json").read_text())
    branch = worktree_manager.branch_name(run_id, contract["task_id"])
    patch = run / "patch.diff"
    assert patch.read_bytes() == (run / "git/patch.diff").read_bytes()
    assert manifest["repo"]["baseline_ref"] == task_result["git"]["baseline_ref"] == baseline
    if scenario in {"snapshot_error", "missing_tree", "commit_error", "wrong_ref"}:
        assert result.exit_code == 1 and "status=FAILURE" in result.output, result.output
        assert manifest["status"] == "FAILURE"
        assert manifest["tasks"][0]["status"] == task_result["status"] == "FAILED"
        assert "result " in manifest["failure_reason"], manifest
        assert "final_ref" not in manifest["repo"]
        assert not _branch_exists(repo, branch)
        assert not (tmp_path / "worktrees" / run_id).exists()
        _git(["apply", "--index", str(patch)], repo)
        assert (repo / "README.md").read_bytes() == b"staged edit\r\n"
        assert (repo / "docs/demo/hello.txt").read_text() == "mock"
        return

    assert result.exit_code == 0 and f"branch={branch}" in result.output, result.output
    assert manifest["status"] == task_result["status"] == "SUCCESS"
    delivered = _git(["rev-parse", branch], repo)
    assert delivered == manifest["repo"]["final_ref"] == task_result["git"]["head_ref"]
    events = [json.loads(line) for line in (run / "events.jsonl").read_text().splitlines()]
    assert [e["meta"]["commit"] for e in events if e["event"] == "RESULT_BRANCH_KEPT"] == [delivered]
    assert patch.read_bytes() == subprocess.check_output(["git", "diff", "--binary", baseline, delivered], cwd=repo)
    if scenario == "empty":
        assert delivered == baseline and not patch.read_bytes()
    else:
        assert _git(["rev-parse", f"{branch}^"], repo) == baseline
        assert _git(["diff", "--name-only", baseline, branch], repo).splitlines() == ["README.md", "docs/demo/hello.txt"]
        assert _git(["show", f"{branch}:README.md"], repo) == "staged edit"
        assert _git(["show", f"{branch}:docs/demo/hello.txt"], repo) == "mock"


def test_describe_run_result_prints_kept_branch(repo: Path, tmp_path: Path) -> None:
    runs_root = tmp_path / "runs"
    run_id = "run_x"
    task_id = "task-x"
    worktree = worktree_manager.create_worktree(run_id, task_id, _git(["rev-parse", "HEAD"], repo))
    worktree_manager.remove_worktree(run_id, task_id, keep_branch=True)
    (runs_root / run_id).mkdir(parents=True)
    manifest_path = runs_root / run_id / "manifest.json"
    delivered = {"task_id": task_id, "status": "SUCCESS", "repo": {"final_ref": _git(["rev-parse", "HEAD"], repo)}}
    manifest_path.write_text(json.dumps(delivered))

    success, lines = cli_command_helpers.describe_run_result(runs_root, run_id, repo)
    assert success
    assert lines == ["status=SUCCESS", f"branch={worktree_manager.branch_name(run_id, task_id)}"]

    failed = {"task_id": task_id, "status": "FAILURE", "failure_reason": "tests failed after retries"}
    manifest_path.write_text(json.dumps(failed), encoding="utf-8")
    assert cli_command_helpers.describe_run_result(runs_root, run_id, repo)[1] == [
        "status=FAILURE",
        "reason=tests failed after retries",
    ]

    blocked = {"task_id": task_id, "status": "FAILURE", "failure_reason": "mcp-only enforced: non-agents runner blocked"}
    manifest_path.write_text(json.dumps(blocked), encoding="utf-8")
    assert "CODEFLOW_ALLOW_CODEX_EXEC=1" in cli_command_helpers.describe_run_result(runs_root, run_id, repo)[1][-1]

    _git(["branch", "-D", worktree_manager.branch_name(run_id, task_id)], repo)
    manifest_path.write_text(json.dumps(delivered))
    success, lines = cli_command_helpers.describe_run_result(runs_root, run_id, repo)
    assert not success and lines[0] == "status=FAILURE"
    assert not worktree.exists()
