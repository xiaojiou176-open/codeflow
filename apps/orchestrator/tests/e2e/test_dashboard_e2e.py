from __future__ import annotations

import json
from contextlib import ExitStack
from pathlib import Path

import pytest
from playwright.sync_api import expect, sync_playwright

from .e2e_helpers import (
    build_env,
    create_tiny_repo,
    launch_browser,
    run_contract,
    start_api,
    start_ui,
    wait_for_http,
)

pytestmark = pytest.mark.serial


@pytest.mark.e2e
@pytest.mark.parametrize("role,width", [("", 390), ("OWNER", 1440)], ids=["read-only", "compare"])
def test_dashboard_e2e_happy_path(tmp_path: Path, role: str, width: int) -> None:
    root = Path(__file__).resolve().parents[4]
    runtime = tmp_path / "runtime"
    env = build_env(root, runtime, runtime / "runs", runtime / "worktrees")
    env.update(CODEFLOW_API_AUTH_REQUIRED="1", CODEFLOW_API_TOKEN="local-e2e-only")
    repo = create_tiny_repo(tmp_path / "repo")
    task = json.loads((root / "examples/quickstart/mock_contract.json").read_text())
    baseline = run_contract(repo, env, task, tmp_path)
    task["task_id"] = "compare_hello"
    run_id = run_contract(repo, env, task, tmp_path)

    with ExitStack() as stack:
        api, api_port = start_api(root, env, tmp_path / "api.log")
        stack.callback(api.stop)
        wait_for_http(f"http://127.0.0.1:{api_port}/health", 30, api)
        env["CODEFLOW_DASHBOARD_OPERATOR_ROLE"] = role
        ui, ui_port = start_ui(root, env, api_port, tmp_path / "ui.log")
        stack.callback(ui.stop)
        url = f"http://127.0.0.1:{ui_port}/runs"
        wait_for_http(url, 60, ui)
        browser = launch_browser(stack.enter_context(sync_playwright()))
        stack.callback(browser.close)
        page = browser.new_page(viewport={"width": width, "height": 900})
        page.goto(url, wait_until="domcontentloaded")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        expect(page.locator(f'a[href="/runs/{baseline}"]')).to_contain_text("quickstart_mock_hello")
        page.locator(f'a[href="/runs/{run_id}"]').click()
        expect(page.get_by_role("heading", name="compare_hello")).to_be_visible(timeout=30000)
        summary = page.get_by_test_id("run-summary")
        expect(summary).to_contain_text(run_id)
        expect(summary).to_contain_text("Succeeded")
        expect(summary).to_contain_text(f"codeflow-run-{run_id}-compare_hello")
        expect(page.get_by_test_id("run-checks")).to_contain_text("Passed")
        expect(page.get_by_test_id("run-diff")).to_contain_text("+mock")
        expect(page.get_by_test_id("run-logs")).to_contain_text("RESULT_BRANCH_KEPT")
        report = page.get_by_test_id("run-reports").locator("details").filter(
            has=page.get_by_text("test_report.json", exact=True)
        )
        report.locator("summary").click()
        expect(report.locator("pre")).to_contain_text("hello-file-present")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        button = page.get_by_role("button", name="Compare", exact=True)
        if not role:
            expect(button).to_have_count(0)
            status = page.evaluate("""async id => (await fetch('/codeflow-api/api/runs/' + id + '/replay',
                {method: 'POST', headers: {'x-codeflow-role': 'OWNER'}})).status""", run_id)
            assert status == 403
            return
        page.get_by_role("combobox", name="Compare with").select_option(baseline)
        with page.expect_response(lambda r: r.url.endswith(f"/runs/{run_id}/replay") and r.request.method == "POST") as response:
            button.click()
        assert response.value.ok, response.value.text()
        link = page.get_by_role("link", name="View run comparison")
        expect(link).to_be_visible(timeout=20000)
        link.click()
        expect(page.get_by_role("heading", name="Run compare", exact=True)).to_be_visible(timeout=30000)
        expect(page.get_by_text("Observation only", exact=True)).to_have_count(0)
        saved = runtime / "runs" / run_id / "reports" / "run_compare_report.json"
        assert json.loads(saved.read_text())["baseline_run_id"] == baseline
