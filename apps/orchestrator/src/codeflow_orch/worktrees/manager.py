from __future__ import annotations

from contextlib import contextmanager
import re
import subprocess
import threading
from pathlib import Path

from codeflow_orch.config import load_config

try:
    import fcntl
except Exception:  # pragma: no cover - non-posix fallback
    fcntl = None


_PROCESS_LOCK_GUARD = threading.Lock()
_PROCESS_LOCKS: dict[str, threading.RLock] = {}


def _run_git(args: list[str], repo_root: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        args,
        cwd=repo_root,
        capture_output=True,
        text=True,
    )


def _ensure_git_ok(result: subprocess.CompletedProcess[str], cmd: list[str]) -> None:
    if result.returncode != 0:
        raise RuntimeError(f"git command failed: {' '.join(cmd)}\n{result.stderr}")


def _repo_root() -> Path:
    result = _run_git(["git", "rev-parse", "--show-toplevel"], Path("."))
    _ensure_git_ok(result, ["git", "rev-parse", "--show-toplevel"])
    return Path(result.stdout.strip())


def _process_lock_for(path: Path) -> threading.RLock:
    key = str(path.resolve(strict=False))
    with _PROCESS_LOCK_GUARD:
        lock = _PROCESS_LOCKS.get(key)
        if lock is None:
            lock = threading.RLock()
            _PROCESS_LOCKS[key] = lock
        return lock


@contextmanager
def _worktree_file_lock(repo_root: Path):
    lock_path = repo_root / ".git" / "codeflow-worktrees.lock"
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    process_lock = _process_lock_for(lock_path)
    with process_lock:
        if fcntl is None:
            yield None
            return
        with lock_path.open("a+", encoding="utf-8") as lock_file:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            try:
                yield lock_file
            finally:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)


def _safe_segment(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", value.strip())
    return cleaned or "task"


def _branch_name(run_id: str, task_id: str) -> str:
    safe_task = _safe_segment(task_id)
    return f"codeflow-run-{run_id}-{safe_task}"


def _is_stale_worktree_metadata_error(stderr: str) -> bool:
    normalized = str(stderr or "").lower()
    return "failed to read" in normalized and "/commondir" in normalized


def create_worktree(run_id: str, task_id: str, baseline_commit: str) -> Path:
    cfg = load_config()
    repo_root = _repo_root()
    with _worktree_file_lock(repo_root):
        prune = _run_git(["git", "worktree", "prune"], repo_root)
        _ensure_git_ok(prune, ["git", "worktree", "prune"])

        check = _run_git(["git", "cat-file", "-e", baseline_commit], repo_root)
        _ensure_git_ok(check, ["git", "cat-file", "-e", baseline_commit])

        safe_task = _safe_segment(task_id)
        worktree_path = cfg.worktree_root / run_id / safe_task
        worktree_path.parent.mkdir(parents=True, exist_ok=True)
        branch = _branch_name(run_id, task_id)

        cmd = [
            "git",
            "worktree",
            "add",
            "-b",
            branch,
            str(worktree_path),
            baseline_commit,
        ]
        result = _run_git(cmd, repo_root)
        _ensure_git_ok(result, cmd)
        return worktree_path


def branch_name(run_id: str, task_id: str) -> str:
    """Name of the branch a run works on (and keeps, when the run succeeds)."""
    return _branch_name(run_id, task_id)


_RUNTIME_ARTIFACT_NAMES = ("patch.diff", "diff_name_only.txt", "mock_output.txt")


def _git_identity_args(worktree_path: Path) -> list[str]:
    args: list[str] = []
    for key, fallback in (("user.name", "CodeFlow"), ("user.email", "codeflow@localhost")):
        current = _run_git(["git", "config", "--get", key], worktree_path)
        if current.returncode != 0 or not current.stdout.strip():
            args.extend(["-c", f"{key}={fallback}"])
    return args


def commit_worktree_changes(worktree_path: Path, message: str) -> str:
    """Commit everything the agent changed in the worktree to its branch.

    Runtime scratch files at the worktree root (the same ones left out of
    patch.diff) are not committed. Returns the branch HEAD after the commit;
    if there was nothing to commit, returns the unchanged HEAD.
    """
    add = ["git", "add", "-A", "--", "."]
    _ensure_git_ok(_run_git(add, worktree_path), add)
    for name in _RUNTIME_ARTIFACT_NAMES:
        if (worktree_path / name).exists():
            unstage = ["git", "reset", "-q", "--", name]
            _ensure_git_ok(_run_git(unstage, worktree_path), unstage)
    staged = _run_git(["git", "diff", "--cached", "--quiet"], worktree_path)
    if staged.returncode == 1:
        commit = ["git", *_git_identity_args(worktree_path), "commit", "--no-verify", "-q", "-m", message]
        _ensure_git_ok(_run_git(commit, worktree_path), commit)
    elif staged.returncode != 0:
        _ensure_git_ok(staged, ["git", "diff", "--cached", "--quiet"])
    head = ["git", "rev-parse", "HEAD"]
    result = _run_git(head, worktree_path)
    _ensure_git_ok(result, head)
    return result.stdout.strip()


def delete_branch(run_id: str, task_id: str) -> None:
    repo_root = _repo_root()
    with _worktree_file_lock(repo_root):
        _delete_branch_locked(repo_root, _branch_name(run_id, task_id))


def _delete_branch_locked(repo_root: Path, branch: str) -> None:
    cmd_branch = ["git", "branch", "-D", branch]
    result = _run_git(cmd_branch, repo_root)
    if result.returncode != 0 and _is_stale_worktree_metadata_error(result.stderr):
        prune = _run_git(["git", "worktree", "prune"], repo_root)
        _ensure_git_ok(prune, ["git", "worktree", "prune"])
        result = _run_git(cmd_branch, repo_root)
    if result.returncode != 0 and "not found" not in result.stderr:
        _ensure_git_ok(result, cmd_branch)


def remove_worktree(run_id: str, task_id: str, *, keep_branch: bool = False) -> None:
    cfg = load_config()
    repo_root = _repo_root()
    with _worktree_file_lock(repo_root):
        safe_task = _safe_segment(task_id)
        worktree_path = cfg.worktree_root / run_id / safe_task
        branch = _branch_name(run_id, task_id)

        if worktree_path.exists():
            cmd_remove = ["git", "worktree", "remove", "--force", str(worktree_path)]
            result = _run_git(cmd_remove, repo_root)
            _ensure_git_ok(result, cmd_remove)

        prune = _run_git(["git", "worktree", "prune"], repo_root)
        _ensure_git_ok(prune, ["git", "worktree", "prune"])

        parent = worktree_path.parent
        if parent.exists() and parent.is_dir():
            try:
                parent.rmdir()
            except OSError:
                # Best-effort cleanup only; parent may still hold other task worktrees.
                pass

        if not keep_branch:
            _delete_branch_locked(repo_root, branch)


def list_worktrees() -> list[str]:
    repo_root = _repo_root()
    with _worktree_file_lock(repo_root):
        result = _run_git(["git", "worktree", "list", "--porcelain"], repo_root)
        _ensure_git_ok(result, ["git", "worktree", "list", "--porcelain"])
        return [line for line in result.stdout.splitlines() if line.startswith("worktree ")]
