from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

from codeflow_orch.runners import common as runner_common
from codeflow_orch.store.run_store import RunStore

_BINARY_NAME = "grok"
_EXEC_TIMEOUT_SEC = 300


def _tool_permissions(contract: dict[str, Any]) -> dict[str, Any]:
    raw = contract.get("tool_permissions")
    return raw if isinstance(raw, dict) else {}


def _success_result(contract: dict[str, Any], stdout: str, stderr: str) -> dict[str, Any]:
    return {
        "task_id": contract.get("task_id", ""),
        "status": "SUCCESS",
        "summary": stdout.strip() or "grok",
        "evidence_refs": {"stdout": stdout, "stderr": stderr, "tool": "grok"},
        "failure": None,
    }


class GrokRunner:
    def __init__(self, run_store: RunStore) -> None:
        self._store = run_store

    def run_contract(
        self,
        contract: dict[str, Any],
        worktree_path: Path,
        schema_path: Path,
        mock_mode: bool = False,
    ) -> dict[str, Any]:
        # schema_path matches the other runners; the grok CLI takes a prompt file, not an output schema.
        del schema_path
        instruction = runner_common.extract_instruction(contract, worktree_path)
        if not instruction:
            return runner_common.failure_result(contract, "missing instruction")

        run_id = runner_common.resolve_run_id(contract)
        if mock_mode:
            return runner_common.execute_mock_contract(
                contract,
                _tool_permissions(contract),
                instruction,
                worktree_path,
                self._store,
                run_id,
                "GROK_MOCK_EVENT",
            )

        run_dir = self._store.run_dir(run_id)
        run_dir.mkdir(parents=True, exist_ok=True)
        prompt_path = run_dir / "grok_prompt.txt"
        prompt_path.write_text(instruction, encoding="utf-8")

        binary = shutil.which(_BINARY_NAME)
        if not binary:
            return runner_common.failure_result(contract, "grok binary not found on PATH")

        cmd = [binary, "--cwd", str(worktree_path), "--prompt-file", str(prompt_path)]
        try:
            completed = subprocess.run(
                cmd,
                cwd=worktree_path,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=_EXEC_TIMEOUT_SEC,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            stdout = exc.stdout if isinstance(exc.stdout, str) else ""
            stderr = exc.stderr if isinstance(exc.stderr, str) else ""
            return runner_common.failure_result(
                contract,
                f"grok exec timeout after {_EXEC_TIMEOUT_SEC}s",
                {"stdout": stdout, "stderr": stderr},
            )
        except OSError as exc:
            return runner_common.failure_result(contract, "grok exec failed", {"error": str(exc)})

        stdout = completed.stdout or ""
        stderr = completed.stderr or ""
        if completed.returncode != 0:
            return runner_common.failure_result(
                contract,
                f"grok exec failed with {completed.returncode}",
                {"stdout": stdout, "stderr": stderr},
            )
        return _success_result(contract, stdout, stderr)
