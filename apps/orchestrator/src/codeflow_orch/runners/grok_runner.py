from __future__ import annotations

import os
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


def _partial_stream(value: bytes | str | None) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    if isinstance(value, str):
        return value
    return ""


def _success_result(
    contract: dict[str, Any], stdout: str, stderr: str
) -> dict[str, Any]:
    return {
        "task_id": contract.get("task_id", ""),
        "status": "SUCCESS",
        "summary": stdout.strip(),
        "evidence_refs": {"stdout": stdout, "stderr": stderr, "tool": "grok"},
        "failure": None,
    }


def grok_exec_enabled() -> bool:
    return os.getenv("CODEFLOW_ALLOW_GROK_EXEC", "").strip().lower() in {
        "1",
        "true",
        "yes",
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

        if not grok_exec_enabled():
            return runner_common.failure_result(
                contract, "set CODEFLOW_ALLOW_GROK_EXEC=1 to run Grok"
            )
        permissions = _tool_permissions(contract)
        if permissions.get("shell") == "deny":
            return runner_common.failure_result(contract, "shell tool denied")
        if not runner_common.mcp_tool_allowed(contract, "grok"):
            return runner_common.failure_result(contract, "grok mcp tool not allowed")
        _, error = runner_common.validate_contract_schema(
            contract, schema_path, self._store, run_id
        )
        if error:
            return error

        binary = shutil.which(_BINARY_NAME)
        if not binary:
            return runner_common.failure_result(
                contract, "grok binary not found on PATH"
            )
        run_dir = self._store.run_dir(run_id).resolve()
        run_dir.mkdir(parents=True, exist_ok=True)
        prompt_path = run_dir / "grok_prompt.txt"
        prompt_path.write_text(instruction, encoding="utf-8")

        tools = ["Read", "Glob", "Grep", "LS"]
        if permissions.get("filesystem") == "workspace-write":
            tools.extend(["Write", "Edit"])
        cmd = [
            str(Path(binary).absolute()),
            "--cwd",
            str(worktree_path.resolve()),
            "--prompt-file",
            str(prompt_path),
            "--permission-mode",
            "dontAsk",
            "--no-subagents",
            "--disable-web-search",
            "--no-memory",
            "--deny",
            "Bash",
            "--deny",
            "MCPTool",
            "--tools",
            ",".join(tools),
        ]
        if "Write" in tools:
            root = worktree_path.resolve()
            for path in contract["allowed_paths"]:
                relative = Path(path)
                if (
                    relative.is_absolute()
                    or ".." in relative.parts
                    or not relative.parts
                    or any(c in path for c in "(),{}[]*?\\\r\n")
                    or (root / relative).resolve() != root / relative
                ):
                    return runner_common.failure_result(
                        contract, "invalid Grok write path"
                    )
                for tool in ("Write", "Edit"):
                    cmd.extend(["--allow", f"{tool}(./{relative.as_posix()})"])
        timeout = min(_EXEC_TIMEOUT_SEC, contract["timeout_retry"]["timeout_sec"])
        try:
            completed = subprocess.run(
                cmd,
                cwd=worktree_path,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=timeout,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            stdout = _partial_stream(exc.stdout)
            stderr = _partial_stream(exc.stderr)
            return runner_common.failure_result(
                contract,
                f"grok exec timeout after {timeout}s",
                {"stdout": stdout, "stderr": stderr},
            )
        except OSError as exc:
            return runner_common.failure_result(
                contract, "grok exec failed", {"error": str(exc)}
            )

        stdout = completed.stdout or ""
        stderr = completed.stderr or ""
        if completed.returncode != 0:
            return runner_common.failure_result(
                contract,
                f"grok exec failed with {completed.returncode}",
                {"stdout": stdout, "stderr": stderr},
            )
        if any(line.startswith("permission required:") for line in stderr.splitlines()):
            return runner_common.failure_result(
                contract, "grok tool permission required", {"stderr": stderr}
            )
        if not stdout.strip():
            return runner_common.failure_result(
                contract, "empty grok response", {"stderr": stderr}
            )
        return _success_result(contract, stdout, stderr)
