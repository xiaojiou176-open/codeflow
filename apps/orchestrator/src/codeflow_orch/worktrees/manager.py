from __future__ import annotations

from contextlib import contextmanager
import os
import re
import subprocess
import tempfile
import threading
from pathlib import Path

from codeflow_orch.config import load_config

try:
    import fcntl
except Exception:  # pragma: no cover - non-posix fallback
    fcntl = None


_PROCESS_LOCK_GUARD = threading.Lock()
_PROCESS_LOCKS: dict[str, threading.RLock] = {}


def _run_git(
    args: list[str],
    repo_root: Path,
    *,
    env: dict[str, str] | None = None,
    stdin: str | None = None,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        args,
        cwd=repo_root,
        capture_output=True,
        text=True,
        env=env,
        input=stdin,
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
    git_dir = repo_root / ".git"
    if git_dir.is_file():
        # Linked worktrees share branch mutations and the same lock.
        git_dir = repo_root / _git_line(["git", "rev-parse", "--git-common-dir"], repo_root)
    lock_path = git_dir / "codeflow-worktrees.lock"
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


def _git_identity_args(worktree_path: Path) -> list[str]:
    args: list[str] = []
    for key, fallback in (("user.name", "CodeFlow"), ("user.email", "codeflow@localhost")):
        current = _run_git(["git", "config", "--get", key], worktree_path)
        if current.returncode != 0 or not current.stdout.strip():
            args.extend(["-c", f"{key}={fallback}"])
    return args


def _git_line(args: list[str], cwd: Path) -> str:
    result = _run_git(args, cwd)
    _ensure_git_ok(result, args)
    return result.stdout.strip()


def snapshot_changes(worktree_path: Path, changed_files: list[str], baseline: str) -> str:
    """Return a git tree of the starting commit plus `changed_files` as they are in the worktree now.

    Taken right after the diff gate, so the result branch holds the reviewed
    changes only and not files that acceptance tests write afterwards. Works in a
    scratch index, so the worktree's own index stays untouched.
    """
    with tempfile.TemporaryDirectory(prefix="codeflow-index-") as scratch:
        env = {**os.environ, "GIT_INDEX_FILE": str(Path(scratch) / "index")}
        paths = "".join(f"{name}\0" for name in changed_files)
        for cmd, stdin in (
            (["git", "read-tree", baseline], None),
            (["git", "update-index", "--add", "--remove", "-z", "--stdin"], paths),
            (["git", "write-tree"], None),
        ):
            result = _run_git(cmd, worktree_path, env=env, stdin=stdin)
            _ensure_git_ok(result, cmd)
        return result.stdout.strip()


def snapshot_patch(worktree_path: Path, baseline: str, tree: str) -> str:
    """Preserve trailing whitespace, CRLF and missing final newlines in the patch."""
    return subprocess.check_output(
        ["git", "diff", "--binary", "--no-ext-diff", "--no-textconv", baseline, tree, "--"],
        cwd=worktree_path,
    ).decode("utf-8", errors="surrogateescape")


def commit_snapshot(worktree_path: Path, branch: str, tree: str, message: str, baseline: str) -> str:
    """Publish only the reviewed tree, even if the runner or tests advanced HEAD."""
    if not tree:
        raise RuntimeError("missing reviewed tree")
    commit = baseline
    if tree != _git_line(["git", "rev-parse", f"{baseline}^{{tree}}"], worktree_path):
        commit = _git_line(
            ["git", *_git_identity_args(worktree_path), "commit-tree", "--no-gpg-sign", tree, "-p", baseline, "-m", message],
            worktree_path,
        )
    ref = f"refs/heads/{branch}"
    _git_line(["git", "update-ref", ref, commit], worktree_path)
    return commit


def verify_result_branch(worktree_path: Path, branch: str, commit: str, tree: str) -> None:
    ref = f"refs/heads/{branch}"
    if not commit or _git_line(["git", "rev-parse", "--verify", ref], worktree_path) != commit:
        raise RuntimeError("result branch does not point to the delivered commit")
    if _git_line(["git", "rev-parse", f"{commit}^{{tree}}"], worktree_path) != tree:
        raise RuntimeError("result branch does not contain the reviewed tree")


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
