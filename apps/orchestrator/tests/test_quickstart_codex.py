import json
from pathlib import Path

import pytest

from codeflow_orch.gates.tests_gate import run_acceptance_tests


@pytest.mark.parametrize("content,accepted", [
    (b"hello from codex\n", True),
    (b"hello from codex\nextra\n", False),
    (b"prefix hello from codex\n", False),
    (b"hello from codex", False),
    (b"hello from codex\r\n", False),
    (None, False),
])
def test_codex_example_accepts_exact_output(tmp_path: Path, content: bytes | None, accepted: bool) -> None:
    root = Path(__file__).resolve().parents[3]
    task = json.loads((root / "examples/quickstart/codex_task.json").read_text())
    output = task["required_outputs"][0]["name"]
    assert task["allowed_paths"] == [output] == ["docs/demo/hello.txt"]
    for name in ("policies/command_allowlist.json", "examples/quickstart/hello.expected"):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_bytes((root / name).read_bytes())
    if content is not None:
        (tmp_path / output).parent.mkdir(parents=True)
        (tmp_path / output).write_bytes(content)
    result = run_acceptance_tests(tmp_path, task["acceptance_tests"], network_policy="deny")
    assert result["ok"] is accepted, result
