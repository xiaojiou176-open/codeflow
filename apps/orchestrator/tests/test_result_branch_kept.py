"""A successful run keeps its branch with the agent's changes committed; a failed run does not."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest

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
    return {"ok": True, "changed_files": changed, "result_tree": worktree_manager.snapshot_changes(worktree, changed)}


def test_kept_branch_holds_the_reviewed_changes_only(repo: Path) -> None:
    baseline = _git(["rev-parse", "HEAD"], repo)
    worktree = worktree_manager.create_worktree("run-1", "task-1", baseline)
    _agent_edits(worktree)
    gate = _snapshot(worktree)
    # Written by an acceptance test after the diff was reviewed.
    (worktree / "coverage.log").write_text("test output\n", encoding="utf-8")
    (worktree / "docs" / "hello.txt").write_text("rewritten by a test\n", encoding="utf-8")

    branch = worktree_manager.branch_name("run-1", "task-1")
    head = worktree_manager.commit_snapshot(worktree, branch, gate["result_tree"], "codeflow: task-1 (run run-1)")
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

    tree = worktree_manager.snapshot_changes(worktree, ["README.md", "a file*.txt"])

    assert _git(["ls-tree", "--name-only", tree], repo).splitlines() == ["a file*.txt"]


def test_commit_with_no_changes_keeps_branch_at_baseline(repo: Path) -> None:
    baseline = _git(["rev-parse", "HEAD"], repo)
    worktree = worktree_manager.create_worktree("run-2", "task-2", baseline)
    tree = worktree_manager.snapshot_changes(worktree, [])
    branch = worktree_manager.branch_name("run-2", "task-2")

    assert worktree_manager.commit_snapshot(worktree, branch, tree, "noop") == baseline
    assert worktree_manager.commit_snapshot(worktree, branch, "", "noop") == baseline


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
        baseline_ref="base",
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


def test_finalize_falls_back_to_cleanup_when_commit_fails(
    repo: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    store = RunStore(runs_root=tmp_path / "runs")
    task_id = "task-commit-fails"
    run_id = store.create_run(task_id)
    worktree = worktree_manager.create_worktree(run_id, task_id, _git(["rev-parse", "HEAD"], repo))

    def _boom(*_args: Any, **_kwargs: Any) -> str:
        raise RuntimeError("commit failed")

    monkeypatch.setattr(bridge_finalize.worktree_manager, "commit_snapshot", _boom)
    monkeypatch.setattr(bridge_finalize, "finalize_run", _fake_finalize_run("SUCCESS"))

    _finalize(store, run_id, task_id, worktree, "SUCCESS")

    assert not worktree.exists()
    assert not _branch_exists(repo, worktree_manager.branch_name(run_id, task_id))
    assert "RESULT_BRANCH_FAILED" in [event.get("event") for event in _events(store, run_id)]


def test_finalize_does_not_keep_a_branch_without_the_reviewed_changes(
    repo: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    store = RunStore(runs_root=tmp_path / "runs")
    task_id = "task-no-snapshot"
    run_id = store.create_run(task_id)
    worktree = worktree_manager.create_worktree(run_id, task_id, _git(["rev-parse", "HEAD"], repo))
    _agent_edits(worktree)
    monkeypatch.setattr(bridge_finalize, "finalize_run", _fake_finalize_run("SUCCESS"))

    _finalize(store, run_id, task_id, worktree, "SUCCESS", {"ok": True, "changed_files": ["README.md"]})

    assert not _branch_exists(repo, worktree_manager.branch_name(run_id, task_id))
    assert "RESULT_BRANCH_FAILED" in [event.get("event") for event in _events(store, run_id)]


def test_describe_run_result_prints_kept_branch(repo: Path, tmp_path: Path) -> None:
    runs_root = tmp_path / "runs"
    run_id = "run_x"
    task_id = "task-x"
    worktree = worktree_manager.create_worktree(run_id, task_id, _git(["rev-parse", "HEAD"], repo))
    worktree_manager.remove_worktree(run_id, task_id, keep_branch=True)
    (runs_root / run_id).mkdir(parents=True)
    manifest_path = runs_root / run_id / "manifest.json"
    manifest_path.write_text(json.dumps({"task_id": task_id, "status": "SUCCESS"}), encoding="utf-8")

    lines = cli_command_helpers.describe_run_result(runs_root, run_id, repo)
    assert lines == ["status=SUCCESS", f"branch={worktree_manager.branch_name(run_id, task_id)}"]

    failed = {"task_id": task_id, "status": "FAILURE", "failure_reason": "tests failed after retries"}
    manifest_path.write_text(json.dumps(failed), encoding="utf-8")
    assert cli_command_helpers.describe_run_result(runs_root, run_id, repo) == [
        "status=FAILURE",
        "reason=tests failed after retries",
    ]

    blocked = {"task_id": task_id, "status": "FAILURE", "failure_reason": "mcp-only enforced: non-agents runner blocked"}
    manifest_path.write_text(json.dumps(blocked), encoding="utf-8")
    assert "CODEFLOW_ALLOW_CODEX_EXEC=1" in cli_command_helpers.describe_run_result(runs_root, run_id, repo)[-1]

    _git(["branch", "-D", worktree_manager.branch_name(run_id, task_id)], repo)
    manifest_path.write_text(json.dumps({"task_id": task_id, "status": "SUCCESS"}), encoding="utf-8")
    assert cli_command_helpers.describe_run_result(runs_root, run_id, repo)[1].startswith("branch=none")
    assert not worktree.exists()
