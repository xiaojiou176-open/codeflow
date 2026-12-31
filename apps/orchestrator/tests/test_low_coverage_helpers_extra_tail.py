from pathlib import Path
import subprocess

from codeflow_orch.scheduler import runtime_utils


def test_runtime_utils_branch_matrix(monkeypatch, tmp_path: Path) -> None:
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com",
                    "commit", "-q", "--allow-empty", "-m", "base"], cwd=tmp_path, check=True)
    assert runtime_utils.collect_diff_text(tmp_path) == ""
    (tmp_path / "file.txt").write_text("PATCH")
    assert "+PATCH" in runtime_utils.collect_diff_text(tmp_path)

    class StoreRaise:
        def write_contract_signature(self, run_id, contract_path):
            raise RuntimeError("boom")

    sig, err = runtime_utils.write_contract_signature(StoreRaise(), "run", tmp_path / "contract.json")
    assert sig is None and "boom" in str(err)

    class StoreNone:
        def write_contract_signature(self, run_id, contract_path):
            return None

    sig2, err2 = runtime_utils.write_contract_signature(StoreNone(), "run", tmp_path / "contract.json")
    assert sig2 is None and err2 is None

    sig_path = tmp_path / "sig.txt"
    sig_path.write_text("abc", encoding="utf-8")

    class StoreReadFail:
        def write_contract_signature(self, run_id, contract_path):
            return sig_path

    monkeypatch.setattr(Path, "read_text", lambda self, _encoding="utf-8": (_ for _ in ()).throw(RuntimeError("read fail")))
    sig3, err3 = runtime_utils.write_contract_signature(StoreReadFail(), "run", tmp_path / "contract.json")
    assert sig3 is None and "read fail" in str(err3)

    snapshot = runtime_utils.llm_params_snapshot({"tool_permissions": "bad"}, "runner", None)
    assert snapshot["runner"] == "runner"
    assert snapshot["mcp_tools"] == []
